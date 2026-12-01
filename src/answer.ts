import { existsSync } from "node:fs"
import { CliError, createRenderer, type Streams } from "@wirecat/cli-base"
import { metaOf } from "@wirecat/cli-base/commands"
import { timezoneOf } from "@wirecat/cli-base/query"
import { COMPACT_FLAG, clockMeta } from "@wirecat/cli-base/standards"
import {
  answerFields,
  type Body,
  compactText,
  currentRun,
  itemOf,
  type JsonFieldsResolver,
  type ListInput,
  listOf,
  type MessageStore,
  openStore,
  renderAnswer,
  resolveOutput,
  rootOf,
  sealed,
  storePath,
} from "@wirecat/cli-core"
import type { Command } from "commander"
import { STORE_CLIENT } from "./app.js"
import { decisionPolicy } from "./config.js"
import { snakeKeys } from "./output.js"
import { rowOf, sectionRowOf } from "./rows.js"
import { crmNotes } from "./store/crm-viewer.js"
import { terminalOf } from "./terminal.js"

export const itemAnswer = <T>(value: T, extra?: Parameters<typeof itemOf>[1]) => itemOf(snakeKeys(value), extra)

/**
 * A list. One that takes neither `--cursor` nor `--page` shows more only by a higher `--limit`, so it names no
 * next page and no `page.next` step: both would point at a flag the command does not have.
 */
export const listAnswer = <T>(command: string, input: ListInput<T>) => {
  const body = listOf(command, { ...input, items: snakeKeys(input.items) as unknown[] })
  if (input.cursor !== undefined || input.page !== undefined) return body
  if (body.page.mode === "page") delete body.page.next_page
  const next = body.next?.filter(({ step }) => step !== "page.next") ?? []
  if (next.length > 0) body.next = next
  else delete body.next
  return body
}

export const wholeList = (command: string, items: unknown[]) =>
  listAnswer(command, { items, limit: Math.max(1, items.length), has_more: false })

// A read-only open reads an older store as it is; a writable one migrates it first, and a v82 index build takes
// seconds inside a read (cli-core #3519). Keyed by the run, since a command server answers several at once.
const reads = new WeakMap<ReturnType<typeof currentRun>, boolean>()

/**
 * `readOnly`: query-only when the file exists; with no file yet it is created. It defaults to whether the running
 * command is annotated as a local read.
 */
export const openMemoStore = (
  env: NodeJS.ProcessEnv,
  { readOnly = reads.get(currentRun()) ?? false }: { readOnly?: boolean } = {},
): Promise<MessageStore> =>
  openStore({
    env,
    ...STORE_CLIENT,
    decisions: decisionPolicy(env),
    ...(readOnly && existsSync(storePath(env)) ? { readOnly } : {}),
  })

export const withStore = async <T>(
  env: NodeJS.ProcessEnv,
  work: (store: MessageStore) => Promise<T>,
  options: { readOnly?: boolean } = {},
): Promise<T> => {
  const store = await openMemoStore(env, options)
  try {
    return await work(store)
  } finally {
    await store.close()
  }
}

const running = new WeakMap<Command, Command>()

const noted = new WeakMap<object, readonly string[]>()

/** An answer a CRM copy's viewer rule left short: `complete: false`, and each note said beside it, as cli-core does. */
export const shortenedBy = <T extends Body>(notes: readonly string[], body: T): T => {
  if (notes.length === 0) return body
  const marked = { ...body, meta: { ...body.meta, complete: false } }
  noted.set(marked, notes)
  return marked
}

export const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone

/** The zone in use: the command's own `--timezone` where it takes one, else the computer's (WC-TIME). */
const zoneOf = (command?: Command) => timezoneOf(command?.opts<{ timezone?: string }>().timezone)

const UTC_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/u

/** The same moment on the zone's wall clock with its offset: `2026-01-15T00:30:00.000+01:00`. */
const localIso = (iso: string, zone: string) => clockMeta(Date.parse(iso), zone).now_local

/**
 * A stored time as a person reads it, `2026-01-15 00:30 +01:00`: an agent that read UTC near midnight named the wrong
 * day. A value that is not a UTC time is cut as before, since reading it as one would move it.
 */
export const shownTime = (at: string, zone = timezoneOf()): string => {
  if (!UTC_TIME.test(at)) return at.slice(0, 16).replace("T", " ")
  const local = localIso(at, zone)
  return `${local.slice(0, 16).replace("T", " ")} ${local.slice(23)}`
}

/** A stored time's day on the zone's calendar. */
export const shownDay = (at: string, zone = timezoneOf()): string =>
  UTC_TIME.test(at) ? localIso(at, zone).slice(0, 10) : at.slice(0, 10)

// The owner's or a provider's own words, left as they came.
const VERBATIM = new Set(["front_matter", "metadata", "headers", "provider_metadata"])

const isFields = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

// Names a time field goes by, so `--json=<name>_local` is a field the answer declares.
const TIME_FIELD = /^(at|since|until|due|timestamp)$|_(at|time|timestamp|since|until|due)$/u

/** An answer's declared fields with `<field>_local` beside each time field, as `--json` prints them. */
export const withLocalFields =
  (resolve: JsonFieldsResolver): JsonFieldsResolver =>
  (command) => {
    const fields = answerFields(command, resolve)
    return fields?.flatMap((field) => (TIME_FIELD.test(field) ? [field, `${field}_local`] : [field]))
  }

/** Each UTC time with `<key>_local` beside it (WC-TIME-2); the UTC key stays as it was for every consumer. */
const besideLocal = (value: unknown, zone: string, added: { count: number }): unknown => {
  if (Array.isArray(value)) return value.map((one) => besideLocal(one, zone, added))
  if (!isFields(value)) return value
  return Object.fromEntries(
    Object.entries(value).flatMap(([key, one]) => {
      if (VERBATIM.has(key)) return [[key, one]]
      if (typeof one === "string" && UTC_TIME.test(one) && !(`${key}_local` in value)) {
        added.count++
        return [
          [key, one],
          [`${key}_local`, localIso(one, zone)],
        ]
      }
      return [[key, besideLocal(one, zone, added)]]
    }),
  )
}

/** Each UTC time as a person reads it, for the lines cli-core draws from the answer. */
const shownLocally = (value: unknown, zone: string): unknown => {
  if (typeof value === "string") return UTC_TIME.test(value) ? shownTime(value, zone) : value
  if (Array.isArray(value)) return value.map((one) => shownLocally(one, zone))
  if (!isFields(value)) return value
  return Object.fromEntries(
    Object.entries(value).map(([key, one]) => [key, VERBATIM.has(key) ? one : shownLocally(one, zone)]),
  )
}

const withRecords = (body: Body, change: (value: unknown) => unknown): Body =>
  ("items" in body ? { ...body, items: change(body.items) } : { ...body, item: change(body.item) }) as Body

/** The answer an agent or a pipe reads: UTC kept, the local time beside it, and the zone named in `meta.timezone`. */
const exchanged = (body: Body, given: string): Body => {
  // A command that read a typed date in a zone already named it, and its local times follow that zone.
  const zone = body.meta?.timezone ?? given
  const added = { count: 0 }
  const local = withRecords(body, (value) => besideLocal(value, zone, added))
  return added.count === 0 ? body : ({ ...local, meta: { ...local.meta, timezone: zone } } as Body)
}

/** A command's answer as lines, drawn by cli-core from the command's row; `next` steps are left to the renderer. */
export const plainText = (body: Body, command?: Command): string => {
  const { next: _, ...rest } = body
  const zone = zoneOf(command)
  return compactText(
    withRecords(rest as Body, (value) => shownLocally(value, zone)),
    rowOf(command),
    { timezone: zone },
    sectionRowOf,
  )
}

/**
 * What a search could not read is mostly the same on every search (chats never fetched, records with no vectors yet),
 * and an agent read those lines as a reason to search again. A compact search keeps them only to explain an empty
 * answer; `--json` keeps them in `missing` and `meta`. `search all`'s coverage lines stay: it gives them only when the
 * query names a period one account does not hold, and then they name the sync that fills it.
 */
const rowsAndPaging = (body: Body, shortened: boolean, all: boolean): Body => {
  if (!("items" in body) || body.items.length === 0) return body
  const { missing, ...rest } = body
  const kept = all ? (missing ?? []).filter(({ field }) => field === "coverage") : []
  const lean = (kept.length ? { ...rest, missing: kept } : rest) as Body
  return (lean.meta === undefined || shortened ? lean : { ...lean, meta: { ...lean.meta, complete: true } }) as Body
}

/** `--compact`: the same lines, with each next step rerunning in the compact form, as cli-core draws them. */
const compactView = (command: Command, full: boolean, shortened: boolean) => (kept: Body) => {
  const zone = zoneOf(command)
  const sealedBody = withRecords(sealed(kept), (value) => shownLocally(value, zone))
  const whole =
    command.parent?.name() === "search" ? rowsAndPaging(sealedBody, shortened, command.name() === "all") : sealedBody
  const next = whole.next?.map((step) =>
    step.kind === "command" && step.line ? { ...step, line: `${step.line} ${COMPACT_FLAG}` } : step,
  )
  return compactText(
    next ? { ...whole, next } : whole,
    rowOf(command),
    {
      timezone: zone,
      ...(full ? { textChars: 0 } : {}),
    },
    sectionRowOf,
  )
}

/**
 * cli-core's rule for every CLI: `--json`, or a pipe, gets JSON; a person at a terminal gets text. wcat's terminal is
 * the one `createProgram` was handed, so a test stands for either.
 */
export const formatOf = (command: Command, json: boolean | undefined, streams: Streams) =>
  resolveOutput({ json: json === true, tty: terminalOf(command).present, streams }).format

/** A person reads this run's answer as text, so notes about the search may go to stderr beside it. */
export const readsText = (command: Command, json: boolean | undefined, streams: Streams) =>
  command.optsWithGlobals<{ compact?: boolean }>().compact !== true && formatOf(command, json, streams) === "pretty"

/** The answer is judged by the command that ran — whether it may be partial — so the root remembers it. */
export const trackAnswers = (program: Command): void => {
  currentRun()
  program
    .option(
      COMPACT_FLAG,
      "one line per item for an agent: reference first, text last, paging and next steps as # lines",
    )
    .hook("preAction", (root, leaf) => {
      const { compact, json, brief } = leaf.optsWithGlobals()
      if (compact && (json || brief))
        throw new CliError(
          "validation_error",
          `${COMPACT_FLAG} and ${json ? "--json" : "--brief"} are two forms — pick one`,
        )
      running.set(root, leaf)
      reads.set(currentRun(), metaOf(leaf).effects?.local === "read")
    })
}

/**
 * Prints answers through cli-core's renderer: the whole envelope for `--json` or a pipe, one line per item for
 * `--compact`, otherwise `text`, or plain lines where a command has no text view.
 */
export const answers = (program: Command, streams: Streams, env: NodeJS.ProcessEnv) => {
  const print = (json: boolean | undefined, body: Body, text?: string, asked?: boolean): void => {
    const root = rootOf(program)
    const leaf = running.get(root) ?? root
    const { compact = asked, full } = leaf.optsWithGlobals<{ compact?: boolean; full?: boolean }>()
    // In compact form the next steps are # lines on stdout; printing them again on stderr would say them twice.
    const drawn = compact === true && !json
    const format = drawn ? "pretty" : formatOf(leaf, json, streams)
    const renderer = createRenderer({ format, color: false, streams })
    for (const note of noted.get(body) ?? []) renderer.note(note)
    renderAnswer(
      leaf,
      { renderer: drawn ? { ...renderer, note: () => undefined } : renderer, format, streams },
      format === "pretty" ? body : exchanged(body, zoneOf(leaf)),
      drawn ? compactView(leaf, full === true, noted.has(body)) : () => `${text ?? plainText(body, leaf)}\n`,
    )
  }
  return {
    print,
    run: async (json: boolean | undefined, work: (store: MessageStore) => Promise<Body>) =>
      print(
        json,
        await withStore(env, async (store) => {
          const body = await work(store)
          return shortenedBy(crmNotes(store), body)
        }),
      ),
  }
}
