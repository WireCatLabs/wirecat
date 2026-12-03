import { CliError, isCliError, type Streams } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import { type NextStep, type StepDefinition, stepOf } from "@wirecat/cli-base/standards"
import {
  LOCAL_READ,
  type MessageStore,
  openOf,
  type ProfilesFor,
  parseReference,
  type RefOpen,
  type RefSummary,
} from "@wirecat/cli-core"
import { showMail } from "@wirecat/cli-core/mail"
import type { Command } from "commander"
import { answers, shortenedBy, shownTime, wholeList, withStore } from "../answer.js"
import { profileFor } from "../knowledge/messenger-sync.js"
import { grantedLevel } from "../mcp/granted.js"
import { between, positive } from "../options.js"
import { imported, readSourced, recordsHidden, type SourcesOf, sourcesOf, sourcesText } from "../records/sources.js"
import { refuseBareNumber } from "../refs.js"
import { crmNotes } from "../store/crm-viewer.js"

const MAX_REFS = 100

/**
 * A note's text comes with it, so an agent cites it without opening it again (199 second opens in 150 agent runs).
 * The texts of one answer share this many characters: a 2,000 cut sent agents back for a 9,000-character document
 * (benchmark of 2026-12-03). 10,000 of text with its header lines stays under 12,000, the most one call should print
 * by that benchmark's own rule. A longer text comes in pages of this size.
 */
export const SHOWN_CHARS = 10_000
/** What each text keeps however many share the answer, so 100 references print at most 50,000 characters of text. */
const LEAST_CHARS = 500
const MAX_CHARS = 200_000

/** Each text's share of `budget`: a short one takes what it has, and what it leaves goes to the longer ones. */
export const sharesOf = (lengths: readonly number[], budget = SHOWN_CHARS): number[] => {
  const shares = lengths.map(() => 0)
  let left = budget
  const shortestFirst = lengths.map((length, at) => ({ length, at })).sort((a, b) => a.length - b.length)
  for (const [index, { length, at }] of shortestFirst.entries()) {
    const share = Math.min(length, Math.max(LEAST_CHARS, Math.floor(left / (shortestFirst.length - index))))
    shares[at] = share
    left = Math.max(0, left - share)
  }
  return shares
}

const SHOW_PAGE: StepDefinition = {
  id: "show.page",
  kind: "command",
  command: "show",
  args: [
    { name: "ref", required: true },
    { name: "page", required: true },
    { name: "max_chars", required: false },
  ],
  why: "page {page} of the text of {ref}",
}

/** The page after this one, as a command; a page size other than the default goes with it, or the pages would shift. */
const nextPageLine = (ref: string, page: number, size: number) =>
  `wcat show ${ref} --page ${page}${size === SHOWN_CHARS ? "" : ` --max-chars ${size}`}`

/** The wcat command that reads each kind's text: an MCP client denied it gets the title without the text. */
const TEXT_KEYS: Record<string, string> = {
  note: "search.notes",
  document: "documents.show",
  message: "messages.show",
  email: "messages.show",
  tracker: "tracker.list",
}

const textDenied = (command: Command | undefined, kind: string): string | undefined => {
  const key = TEXT_KEYS[kind]
  return key !== undefined && command !== undefined && grantedLevel(command, key) === "deny" ? key : undefined
}

/** The kinds a bare number could name: every kind whose store id is a number. */
const NUMBERED = ["note", "document", "person", "organization", "project", "task", "fact", "memory"] as const

/**
 * wcat's own read for each kind its store holds, so a reference opens here even where the CLI that brought it is
 * missing or signed out (29 benchmark sessions got a tg sign-in error instead of a stored message). A kind with none
 * opens in the CLI the provider registry names.
 */
export const LOCAL_OPENS: Partial<Record<RefSummary["kind"], string[]>> = {
  note: ["wcat", "show"],
  document: ["wcat", "documents", "show"],
  tracker: ["wcat", "show"],
  person: ["wcat", "context"],
  organization: ["wcat", "organizations", "context"],
  project: ["wcat", "projects", "context"],
  task: ["wcat", "tasks", "show"],
  fact: ["wcat", "facts", "show"],
  memory: ["wcat", "memories", "show"],
  message: ["wcat", "messages", "show"],
  email: ["wcat", "messages", "show"],
  chat: ["wcat", "messages", "list"],
  email_thread: ["wcat", "messages", "list"],
  contact: ["wcat", "people", "show"],
  meeting: ["wcat", "meetings", "show"],
  bot: ["wcat", "bots", "show"],
  invoice: ["wcat", "invoices", "show"],
  payment: ["wcat", "payments", "show"],
  order: ["wcat", "orders", "show"],
  deal: ["wcat", "deals", "show"],
  lead: ["wcat", "leads", "show"],
  pipeline: ["wcat", "pipelines", "show"],
  product: ["wcat", "products", "show"],
  contract: ["wcat", "contracts", "show"],
  subscription: ["wcat", "subscriptions", "show"],
  wallet: ["wcat", "wallets", "show"],
  transaction: ["wcat", "transactions", "show"],
  event: ["wcat", "events", "show"],
}

/** The permission key of the wcat command that opens a kind, such as `invoices.show`. */
export const openKeyOf = (kind: string) => LOCAL_OPENS[kind as RefSummary["kind"]]?.slice(1).join(".")

/**
 * `wcat show` tells what the command that opens a reference would, so an MCP client denied that command is refused
 * here too, rather than read the title past it.
 */
const refuseDenied = (command: Command, summaries: readonly Pick<RefSummary, "ref" | "kind">[]) => {
  for (const { ref, kind } of summaries) {
    const key = openKeyOf(kind)
    if (key !== undefined && grantedLevel(command, key) === "deny")
      throw new CliError("permission_error", `${ref}: wcat's MCP server denies ${key}`, {
        reason: "access.denied",
        permission: key,
      })
  }
}

/** Titles of these kinds are written by other people: a chat's title, a sender's name, a shared file's name. */
const OTHERS = new Set([
  "message",
  "chat",
  "contact",
  "email",
  "email_thread",
  "document",
  "event",
  "meeting",
  "agent",
  "bot",
  "tracker",
])

const ACCOUNT_KEY = /^[a-z][a-z-]*:\S+$/

/**
 * cli-core's `tasks show` takes a task's id, not its `task:` ref, and a task from a message lives in that message's
 * account, which it asks for: wcat never picks one.
 */
const taskOpen = (summary: RefSummary, open: RefOpen): RefOpen => {
  if (summary.kind !== "task" || open.argv === null) return open
  const argv = [...open.argv.slice(0, -1), summary.ref.slice("task:".length)]
  return {
    ...open,
    argv: summary.in !== null && ACCOUNT_KEY.test(summary.in) ? [...argv, "--source", summary.in] : argv,
  }
}

/** `people show` takes a contact as the identity `telegram:9`; every other kind opens by its reference. */
const localOpen = (summary: RefSummary): RefOpen | undefined => {
  const words = LOCAL_OPENS[summary.kind]
  if (words === undefined || summary.state !== "available") return undefined
  const reference = parseReference(summary.ref)
  const target = reference.type === "contact" ? `${reference.provider}:${reference.id}` : summary.ref
  return { argv: [...words, target], profiles: [], why: null }
}

const shellWord = (word: string) => (/^[\w@%+=:,./<>~-]+$/.test(word) ? word : `'${word.replaceAll("'", "'\\''")}'`)

export interface Shown {
  ref: string
  kind: RefSummary["kind"]
  title: string | null
  in: string | null
  at: string | null
  provider: string | null
  tool: string | null
  state: RefSummary["state"]
  open: RefOpen & { line: string | null }
  untrusted?: string[]
  /** Business data only: the source records it came from and those that name it. */
  sources?: SourcesOf
  /** A note's or document's text: one page of it, `page_chars` long at most; `text_length` is the whole text's. */
  text?: string
  text_length?: number
  page?: number
  pages?: number
  page_chars?: number
  has_more?: boolean
  /** The command that reads the next page, while there is one. */
  next_page?: string
}

const profilesFor =
  (env: NodeJS.ProcessEnv): ProfilesFor =>
  (provider, account) => {
    if (account === null) return { why: `${provider} names no account here`, profiles: [] }
    return (
      profileFor(provider, account, env) ?? { why: `wcat cannot read which profiles ${provider} has`, profiles: [] }
    )
  }

/** A deal or lead the viewer rule hides reads as `null`, so that reference alone is unavailable. */
const hidden = (error: unknown): null => {
  if (isCliError(error) && error.details.reason === "deal.not-readable") return null
  throw error
}

/** What each reference names, in the order given, and the command that opens it; never runs that command. */
export const showReferences = async (
  store: MessageStore,
  env: NodeJS.ProcessEnv,
  texts: readonly string[],
  command?: Command,
  /** Each text's own page size; without it the texts share `SHOWN_CHARS`. */
  maxChars?: number,
  page = 1,
): Promise<Shown[]> => {
  if (texts.length > MAX_REFS) throw new CliError("validation_error", `at most ${MAX_REFS} references at once`)
  for (const text of texts) await refuseBareNumber(store, text, NUMBERED)
  for (const text of texts) parseReference(text)
  const summaries = await store.refs.summaries(texts)
  if (command !== undefined) refuseDenied(command, [...summaries.values()])
  const ports = { profilesFor: profilesFor(env), local: LOCAL_OPENS }
  const shown = texts.map((text): Shown => {
    const summary = summaries.get(text) ?? {
      ref: text,
      kind: "unknown",
      title: null,
      in: null,
      at: null,
      provider: null,
      account: null,
      tool: null,
      state: "unavailable",
    }
    const open = taskOpen(summary, localOpen(summary) ?? openOf(summary, ports))
    return {
      ref: summary.ref,
      kind: summary.kind,
      title: summary.title,
      in: summary.in,
      at: summary.at,
      provider: summary.provider,
      tool: open.argv?.[0] ?? summary.tool,
      state: summary.state,
      open: { ...open, line: open.argv?.map(shellWord).join(" ") ?? null },
      ...(OTHERS.has(summary.kind) ? { untrusted: ["title", "in"] } : {}),
    }
  })
  const withRecords = command === undefined || !recordsHidden(command)
  const stored = new Map<Shown, string[]>()
  for (const one of shown) {
    if (one.state !== "available" || TEXT_KEYS[one.kind] === undefined || textDenied(command, one.kind)) continue
    const text = await storedText(store, one)
    if (text === undefined) one.state = "unavailable"
    else stored.set(one, Array.from(text))
  }
  const shares = sharesOf([...stored.values()].map((whole) => whole.length))
  for (const [index, [one, whole]] of [...stored].entries())
    Object.assign(one, textOf(one, whole, maxChars ?? (shares[index] as number), page))
  for (const one of shown) {
    const entity = one.state === "available" ? await readSourced(store, one.kind, one.ref)?.catch(hidden) : undefined
    if (entity === null) {
      Object.assign(one, { title: null, in: null, at: null, state: "unavailable" })
      delete one.untrusted
      continue
    }
    if (entity === undefined) continue
    if (withRecords) one.sources = await sourcesOf(store, entity)
    // An imported entry's title is the source system's words, as a chat title is its members'.
    if (imported(entity)) one.untrusted = ["title"]
  }
  return shown
}

const notFound = (error: unknown): undefined => {
  if (isCliError(error) && error.code === "not_found") return undefined
  throw error
}

/** A comment's body, or an issue's, project's or sprint's description, under its title. */
const trackerText = (summary: Pick<Shown, "title">, record: object | undefined): string | undefined => {
  if (record === undefined) return undefined
  const body = "body" in record ? record.body : "description" in record ? record.description : null
  return [summary.title, typeof body === "string" ? body : null].filter((part) => part).join("\n\n")
}

/** The stored text of a reference: wcat reads it here, never through the CLI that brought it. */
const storedText = async (store: MessageStore, one: Shown): Promise<string | undefined> => {
  if (one.kind === "note" || one.kind === "document") return (await store.notes.note(one.ref).catch(notFound))?.text
  if (one.kind === "email")
    return (await showMail(store, one.ref, { before: 0, after: 0, full: false }).catch(notFound))?.[0]?.text
  const reference = parseReference(one.ref)
  if (reference.type === "message") {
    const key = { provider: reference.provider, account: reference.account }
    const message = await store.messages.message(key, reference.message, { chatId: reference.chat })
    return message === undefined ? undefined : (message.text ?? "")
  }
  if (reference.type === "tracker") {
    const key = { provider: reference.provider, account: reference.account }
    return trackerText(one, (await store.tracker.get(key, reference.kind, reference.id))?.record)
  }
  return undefined
}

/** Counted in code points, as `documents show` counts them, so a cut never splits a character. */
const textOf = (one: Shown, whole: readonly string[], size: number, page: number): Partial<Shown> => {
  const pages = Math.max(1, Math.ceil(whole.length / size))
  const hasMore = page < pages
  return {
    text: whole.slice((page - 1) * size, page * size).join(""),
    text_length: whole.length,
    page,
    pages,
    page_chars: size,
    has_more: hasMore,
    ...(hasMore ? { next_page: nextPageLine(one.ref, page + 1, size) } : {}),
    // Whoever wrote a document's text, or the system it came from, is not the owner.
    ...(one.untrusted ? { untrusted: [...one.untrusted, "text"] } : {}),
  }
}

const pageSteps = (items: readonly Shown[]): NextStep[] =>
  items.flatMap((one) => {
    if (!one.has_more || one.page === undefined || one.page_chars === undefined) return []
    const sized = one.page_chars === SHOWN_CHARS ? {} : { max_chars: one.page_chars }
    return [stepOf(SHOW_PAGE, { args: { ref: one.ref, page: one.page + 1, ...sized } })]
  })

/** Which page of how many, and the command for the next one: said on every text longer than one page. */
const pageLine = (one: Shown): string[] => {
  if (one.pages === undefined || one.pages <= 1) return []
  const where = `  page ${one.page} of ${one.pages}, ${one.text_length} characters in all`
  return [one.next_page === undefined ? `${where}; this is the last page` : `${where}; next: ${one.next_page}`]
}

const minute = (at: string | null) => (at === null ? null : shownTime(at))

const blockOf = (one: Shown): string =>
  [
    `${one.ref}  ${one.title ?? ""}`.trimEnd(),
    `  ${[one.kind, one.in, one.state, minute(one.at)].filter((part) => part !== null).join(" · ")}`,
    `  open: ${one.open.line ?? "none"}`,
    ...(one.open.why === null ? [] : [`        ${one.open.why}`]),
    ...(one.sources === undefined ? [] : sourcesText(one.ref, one.sources)),
    ...(one.text === undefined ? [] : ["", one.text, ...pageLine(one)]),
  ].join("\n")

export const showCommand = (program: Command, streams: Streams, env: NodeJS.ProcessEnv): void => {
  const { print } = answers(program, streams, env)
  annotate(program.command("show"), { effects: LOCAL_READ, partial: true })
    .description(
      "what any reference names and the wcat command that opens it, read from the store; a note, document, message, " +
        "email or tracker item comes with its text",
    )
    .summary("what a reference names, with its stored text and the wcat command that opens it")
    .argument("<ref...>", "1 to 100 references any WireCat CLI printed: chat:, msg:, note:, document:, person:, task:…")
    .option(
      "--max-chars <n>",
      `characters of each text's page, 1–${MAX_CHARS}; without it the texts share ${SHOWN_CHARS}`,
      between(1, MAX_CHARS),
    )
    .option("--page <n>", "which page of each text, from 1", positive, 1)
    .option("--json", "print JSON; --json=ref,title keeps only those fields")
    .action(async (refs: string[], options: { json?: boolean; maxChars?: number; page: number }, command: Command) => {
      const { items, notes } = await withStore(env, async (store) => ({
        items: await showReferences(store, env, refs, command, options.maxChars, options.page),
        notes: crmNotes(store),
      }))
      const gone = items.filter((one) => one.state !== "available")
      const withheld = items.flatMap((one) => {
        const key = one.state === "available" ? textDenied(command, one.kind) : undefined
        return key === undefined ? [] : [{ field: "text", why: `${one.ref}: wcat's MCP server denies ${key}` }]
      })
      const body = shortenedBy(notes, wholeList("show", items))
      const next = pageSteps(items)
      if (next.length > 0) body.next = [...next, ...(body.next ?? [])]
      if (gone.length > 0 || withheld.length > 0) {
        body.missing = [...gone.map((one) => ({ field: "state", why: `${one.ref} is ${one.state}` })), ...withheld]
        body.meta = { ...body.meta, complete: false }
      }
      print(options.json, body, items.map(blockOf).join("\n"))
    })
}
