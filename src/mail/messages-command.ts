import { CliError, type Streams } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import { type QueryRegistry, timezoneOf } from "@wirecat/cli-base/query"
import { type StepDefinition, stepOf } from "@wirecat/cli-base/standards"
import {
  contextEvidenceFingerprint,
  formatLocator,
  LOCAL_READ,
  listQuery,
  type MessageStore,
  nativeField,
  nativeTerms,
  parseLocator,
  parseReference,
  senderIsBot,
  typedQuery,
  withQuery,
} from "@wirecat/cli-core"
import { ATTACHMENT_CHARS, attachmentsText, hitText, mailOwnText, showMail } from "@wirecat/cli-core/mail"
import type { Command } from "commander"
import { answers, itemAnswer, listAnswer, wholeList, withStore } from "../answer.js"
import { startsWindow } from "../events/events.js"
import { between, whole } from "../options.js"
import { atDetail } from "../output.js"

/** The fingerprint a finding cites this message by, for an email the one `review mail --holder` gives: a finding
 * cites what the agent read, so both must hash the same record. */
const citedBy = async (store: MessageStore, ref: string): Promise<string | null> => {
  const record = await store.contextRecords?.read(ref)
  return record ? contextEvidenceFingerprint(record) : null
}

const LISTED = 50
const MAX_LISTED = 500

const LIST = "messages list"

const MESSAGES_QUERY = {
  entity: "message",
  backend: "native",
  fields: [nativeField({ name: "date", type: "time", operators: ["term", "range"], example: "date>=2026-10-01" })],
} as const satisfies QueryRegistry

interface ListOptions {
  json?: boolean
  limit: number
  cursor?: string
}

/** Epoch ms, `from` included and `until` excluded. */
type Window = { from?: number; until?: number }

interface ShowOptions {
  json?: boolean
  beforeN?: number
  afterN?: number
  full?: boolean
  trimmed?: boolean
}

/**
 * A messenger message opens with the conversation around it, not a fixed count of neighbours: the answer sat 1 and 7
 * messages past a window of 5 in stage-2 misses 2 and N12. A pause this long ends the conversation.
 */
export const CONVERSATION_GAP_MS = 3 * 60 * 60 * 1000
/** The most messages read on each side before the pause and size limits cut them. */
export const CONVERSATION_SIDE = 40
/** The text the conversation may hold in all, so a busy group with no pause costs about two thousand tokens. */
export const CONVERSATION_CHARS = 6_000

type Stored = Awaited<ReturnType<MessageStore["messages"]["around"]>>[number]

/**
 * The messages around `id` with no pause longer than `CONVERSATION_GAP_MS` between two in a row, taken a side at a
 * time, nearest first, until `CONVERSATION_CHARS` of text; the opened message always.
 */
export const conversation = (messages: readonly Stored[], id: string): Stored[] => {
  const at = messages.findIndex((one) => String(one.id) === id)
  if (at < 0) return [...messages]
  const time = (index: number) => Date.parse((messages[index] as Stored).timestamp)
  const size = (index: number) => (messages[index] as Stored).text?.length ?? 0
  let [first, last] = [at, at]
  let chars = size(at)
  const joins = (index: number, neighbour: number) =>
    index >= 0 &&
    index < messages.length &&
    Math.abs(time(index) - time(neighbour)) <= CONVERSATION_GAP_MS &&
    chars + size(index) <= CONVERSATION_CHARS
  for (let open = true; open; ) {
    open = false
    if (joins(first - 1, first)) {
      first -= 1
      chars += size(first)
      open = true
    }
    if (joins(last + 1, last)) {
      last += 1
      chars += size(last)
      open = true
    }
  }
  return messages.slice(first, last + 1)
}

/** A later record of the same chat may change what the conversation decided (stage-2 miss 11, three weeks on). */
const LATER_IN_CHAT: StepDefinition = {
  id: "chat.later",
  kind: "command",
  command: "messages show",
  args: [{ name: "message", required: true }],
  why: "this chat has later messages, the next on {next_at}, the last on {last_at}",
}

/** In a private chat each message says who wrote to whom; the chat's title is the other side's name. */
const directionOf = (message: Stored, peer: string | null): string | undefined =>
  peer === null ? undefined : message.outgoing ? `me → ${peer}` : `${message.senderName || peer} → me`

/** Who wrote it, beside the message: the direction in a private chat, and whether a bot did. */
const whose = (message: Stored, peer: string | null, account: string) => {
  const direction = directionOf(message, peer)
  return {
    ...(direction === undefined ? {} : { direction }),
    ...(senderIsBot(message, account) ? { senderIsBot: true } : {}),
  }
}

/**
 * A private chat's messages all the owner's: an agent read his asks as the other side's latest word (benchmark U9).
 */
const noneFromPeer = (messages: readonly Stored[], peer: string | null) =>
  peer !== null && messages.length > 0 && messages.every((message) => message.outgoing)
    ? [
        {
          field: "items",
          why: `${peer} wrote none of the ${messages.length} message${messages.length === 1 ? "" : "s"} shown: all are the owner's`,
        },
      ]
    : []

type ChatRef = { provider: string; account: string; chat: string }

/**
 * A messenger chat pages back by message id; an email thread, kept apart in the mail tables, by the reference of its
 * oldest email shown: several emails may share a second. Either way the newest page comes first, oldest first within it.
 */
const storedPage = async (
  store: MessageStore,
  chat: ChatRef,
  { from, until }: Window,
  { limit, cursor }: ListOptions,
): Promise<{ items: unknown[]; cursor?: string; missing?: { field: string; why: string }[] }> => {
  if (chat.provider === "email") {
    const account = await store.accounts.storedAccount({ provider: "email", account: chat.account })
    if (!account) throw new CliError("not_found", `no mail account ${chat.account} in the local store`)
    const thread = await store.mail.threadHits(account.id, chat.chat, {
      ...(from === undefined ? {} : { after: from - 1 }),
      ...(until === undefined ? {} : { until: until - 1 }),
    })
    const end = cursor === undefined ? thread.length : thread.findIndex((hit) => hit.locator === cursor)
    if (end < 0)
      throw new CliError(
        "validation_error",
        "--cursor names no email of this thread; read it again from its first page",
      )
    const hits = thread.slice(0, end)
    const shown = hits.slice(-limit)
    const oldest = shown[0]
    return {
      items: atDetail(shown.map((hit) => ({ ...hit, ref: hit.locator }))),
      ...(hits.length > shown.length && oldest ? { cursor: oldest.locator } : {}),
    }
  }
  const page = await store.messages.messages({ provider: chat.provider, account: chat.account }, chat.chat, {
    limit,
    ...(from === undefined ? {} : { since: new Date(from).toISOString() }),
    ...(until === undefined ? {} : { until: until - 1 }),
    ...(cursor === undefined ? {} : { before: cursor }),
  })
  const oldest = page.items[0]?.id
  const key = { provider: chat.provider, account: chat.account }
  const peer =
    (await store.chats.chatKind(key, chat.chat)) === "dialog" ? await store.chats.chatTitle(key, chat.chat) : null
  return {
    items: page.items.map((message) => ({
      ...message,
      ref: formatLocator({ ...chat, message: message.id }),
      ...whose(message, peer, chat.account),
    })),
    missing: noneFromPeer(page.items, peer),
    ...(page.hasMore && oldest !== undefined ? { cursor: oldest } : {}),
  }
}

export const messagesCommand = (program: Command, streams: Streams, env: NodeJS.ProcessEnv): void => {
  const { print } = answers(program, streams, env)
  const messages = program.command("messages").description("stored messenger messages and emails")
  annotate(messages.command("show"), { effects: LOCAL_READ })
    .description("one stored message or email whole, with optional stored neighbours")
    .argument("<message>", "the msg:provider/account/chat/message reference a search gives")
    .option(
      "--before-n <n>",
      "this many earlier stored messages of its chat or emails of its thread, instead of the conversation around it",
      whole,
    )
    .option(
      "--after-n <n>",
      "this many later stored messages of its chat or emails of its thread, instead of the conversation around it",
      whole,
    )
    .option(
      "--full",
      `whole attachment text, not the first ${ATTACHMENT_CHARS} characters of each, and the HTML and AMP versions of the body`,
    )
    .option("--trimmed", "each email's own text, without quoted earlier mail or the signature — for an agent's reads")
    .option("--json", "print JSON; --json=id,title keeps only those fields")
    .action(async (reference: string, options: ShowOptions, command: Command) => {
      if (options.trimmed && options.full)
        throw new CliError("validation_error", "--trimmed shows less of an email and --full more — give one", {
          param: "trimmed",
        })
      const locator = parseLocator(reference)
      const before = options.beforeN ?? 0
      const after = options.afterN ?? 0
      if (locator.provider !== "email") {
        const key = { provider: locator.provider, account: locator.account }
        const talk = options.beforeN === undefined && options.afterN === undefined
        const shown = await withStore(env, async (store) => {
          const message = await store.messages.message(key, locator.message, { chatId: locator.chat })
          if (!message) throw new CliError("not_found", `${reference} is not in the local store`)
          const peer =
            (await store.chats.chatKind(key, locator.chat)) === "dialog"
              ? await store.chats.chatTitle(key, locator.chat)
              : null
          if (!talk)
            return {
              peer,
              messages:
                before || after
                  ? await store.messages.around(key, locator.chat, locator.message, { before, after })
                  : [message],
            }
          const read = await store.messages.around(key, locator.chat, locator.message, {
            before: CONVERSATION_SIDE,
            after: CONVERSATION_SIDE + 1,
          })
          // The one past the side's end stays out, so a conversation that takes the whole side still points on.
          const at = read.findIndex((one) => String(one.id) === locator.message)
          const messages = conversation(at < 0 ? read : read.slice(0, at + CONVERSATION_SIDE + 1), locator.message)
          const next = read[read.indexOf(messages.at(-1) as Stored) + 1]
          const newest = next
            ? (await store.messages.messages(key, locator.chat, { limit: 1 })).items.at(-1)
            : undefined
          return { peer, messages, next, newest }
        })
        const fingerprint = await withStore(env, (store) => citedBy(store, reference))
        const refOf = (id: string) => formatLocator({ ...locator, message: id })
        const items = shown.messages.map((message) => ({
          ...message,
          ref: refOf(message.id),
          ...(talk && String(message.id) === locator.message ? { opened: true } : {}),
          ...(String(message.id) === locator.message ? { fingerprint } : {}),
          ...whose(message, shown.peer, locator.account),
        }))
        const mine = noneFromPeer(shown.messages, shown.peer)
        const listed = () => {
          const body = wholeList("messages show", items)
          if (mine.length) body.missing = [...(body.missing ?? []), ...mine]
          return body
        }
        if (!talk) {
          print(options.json, before || after ? listed() : itemAnswer(items[0]))
          return
        }
        // The conversation is already cut to CONVERSATION_CHARS; a compact line cut again hid the opened message's
        // value past its first 400 characters, and an agent tried `--page 2` to read on (real-data round 1). An opened
        // message longer than that budget keeps the compact cut and its next page.
        const opened = shown.messages.find((message) => String(message.id) === locator.message)
        if ((opened?.text?.length ?? 0) <= CONVERSATION_CHARS) command.setOptionValue("full", true)
        const body = listed()
        if ("next" in shown && shown.next) {
          const later = refOf(shown.next.id)
          const last = shown.newest?.timestamp ?? shown.next.timestamp
          body.next = [
            stepOf(LATER_IN_CHAT, {
              args: { message: later },
              values: { next_at: shown.next.timestamp.slice(0, 10), last_at: last.slice(0, 10) },
            }),
            ...(body.next ?? []),
          ]
        }
        print(options.json, body)
        return
      }
      const emails = await withStore(env, async (store) => {
        const shown = await showMail(store, reference, {
          before,
          after,
          full: options.full === true,
        })
        return Promise.all(
          shown.map(async (email) => ({
            ...email,
            ...(options.trimmed ? { text: mailOwnText(email.text) } : {}),
            ref: email.locator,
            fingerprint: await citedBy(store, email.locator),
          })),
        )
      })
      print(
        options.json,
        before || after ? wholeList("messages show", atDetail(emails)) : itemAnswer(atDetail(emails[0])),
        emails
          .map((email) =>
            [
              hitText(email, "full"),
              attachmentsText(email),
              email.fingerprint ? `fingerprint ${email.fingerprint}` : "",
            ]
              .filter(Boolean)
              .join("\n"),
          )
          .join("\n\n"),
      )
    })
  withQuery(
    annotate(messages.command("list"), { effects: LOCAL_READ })
      .description("one chat's or email thread's stored messages, the newest page, oldest first")
      .argument("<chat>", "the chat:provider/account/chat reference a search, show or projects status gives"),
    MESSAGES_QUERY,
  )
    .option("--limit <n>", `most messages, 1–${MAX_LISTED}`, between(1, MAX_LISTED), LISTED)
    .option("--cursor <cursor>", "the next_cursor of the last page: reads the messages before it")
    .option("--json", "print JSON; --json=ref,text keeps only those fields")
    .action(async (reference: string, words: string[], options: ListOptions) => {
      const chat = parseReference(reference)
      if (chat.type !== "chat")
        throw new CliError("validation_error", `${reference} is not a chat: give chat:<provider>/<account>/<chat>`, {
          param: "chat",
        })
      const date = nativeTerms(listQuery(typedQuery(words), MESSAGES_QUERY, LIST), LIST).get("date")
      const { lower, upper } = date ? startsWindow(date, timezoneOf(), Date.now()) : {}
      const window: Window = {
        ...(lower === undefined ? {} : { from: lower }),
        ...(upper === undefined ? {} : { until: upper }),
      }
      const page = await withStore(env, (store) => storedPage(store, chat, window, options))
      const query = typedQuery(words)
      print(
        options.json,
        listAnswer(LIST, {
          items: page.items,
          limit: options.limit,
          has_more: page.cursor !== undefined,
          paging: "cursor",
          ...(page.cursor === undefined ? {} : { cursor: page.cursor }),
          ...(page.missing?.length ? { missing: page.missing } : {}),
          args: { chat: reference, ...(query ? { query } : {}) },
        }),
      )
    })
}
