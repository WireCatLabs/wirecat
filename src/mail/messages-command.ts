import { CliError, type Streams } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import { type QueryRegistry, timezoneOf } from "@wirecat/cli-base/query"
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
  typedQuery,
  withQuery,
} from "@wirecat/cli-core"
import { ATTACHMENT_CHARS, attachmentsText, hitText, mailOwnText, showMail } from "@wirecat/cli-core/mail"
import type { Command } from "commander"
import { answers, itemAnswer, listAnswer, wholeList, withStore } from "../answer.js"
import { startsWindow } from "../events/events.js"
import { between, whole } from "../options.js"
import { atDetail } from "../output.js"

/** The fingerprint a finding cites this email by, the one `review mail --holder` gives: a finding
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
  beforeN: number
  afterN: number
  full?: boolean
  trimmed?: boolean
}

type ChatRef = { provider: string; account: string; chat: string }

/**
 * A messenger chat pages back by message id; an email thread, kept apart in the mail tables, by the time of its oldest
 * email shown. Either way the newest page comes first, oldest first within it.
 */
const storedPage = async (
  store: MessageStore,
  chat: ChatRef,
  { from, until }: Window,
  { limit, cursor }: ListOptions,
): Promise<{ items: unknown[]; cursor?: string }> => {
  if (chat.provider === "email") {
    const account = await store.accounts.storedAccount({ provider: "email", account: chat.account })
    if (!account) throw new CliError("not_found", `no mail account ${chat.account} in the local store`)
    const hits = await store.mail.threadHits(account.id, chat.chat, {
      ...(from === undefined ? {} : { after: from - 1 }),
      ...(cursor === undefined && until === undefined
        ? {}
        : { until: Math.min(cursor === undefined ? Infinity : Number(cursor), until ?? Infinity) - 1 }),
    })
    const shown = hits.slice(-limit)
    const oldest = shown[0]
    return {
      items: atDetail(shown.map((hit) => ({ ...hit, ref: hit.locator }))),
      ...(hits.length > shown.length && oldest ? { cursor: String(Date.parse(oldest.timestamp)) } : {}),
    }
  }
  const page = await store.messages.messages({ provider: chat.provider, account: chat.account }, chat.chat, {
    limit,
    ...(from === undefined ? {} : { since: new Date(from).toISOString() }),
    ...(until === undefined ? {} : { until: until - 1 }),
    ...(cursor === undefined ? {} : { before: cursor }),
  })
  const oldest = page.items[0]?.id
  return {
    items: page.items.map((message) => ({ ...message, ref: formatLocator({ ...chat, message: message.id }) })),
    ...(page.hasMore && oldest !== undefined ? { cursor: oldest } : {}),
  }
}

export const messagesCommand = (program: Command, streams: Streams, env: NodeJS.ProcessEnv): void => {
  const { print } = answers(program, streams, env)
  const messages = program.command("messages").description("stored messenger messages and emails")
  annotate(messages.command("show"), { effects: LOCAL_READ })
    .description("one stored message or email whole, with optional stored neighbours")
    .argument("<message>", "the msg:provider/account/chat/message reference a search gives")
    .option("--before-n <n>", "also this many earlier stored messages of its chat or emails of its thread", whole, 0)
    .option("--after-n <n>", "also this many later stored messages of its chat or emails of its thread", whole, 0)
    .option(
      "--full",
      `whole attachment text, not the first ${ATTACHMENT_CHARS} characters of each, and the HTML and AMP versions of the body`,
    )
    .option("--trimmed", "each email's own text, without quoted earlier mail or the signature — for an agent's reads")
    .option("--json", "print JSON; --json=id,title keeps only those fields")
    .action(async (reference: string, options: ShowOptions) => {
      if (options.trimmed && options.full)
        throw new CliError("validation_error", "--trimmed shows less of an email and --full more — give one", {
          param: "trimmed",
        })
      const locator = parseLocator(reference)
      if (locator.provider !== "email") {
        const key = { provider: locator.provider, account: locator.account }
        const messages = await withStore(env, async (store) => {
          const message = await store.messages.message(key, locator.message, { chatId: locator.chat })
          if (!message) throw new CliError("not_found", `${reference} is not in the local store`)
          return options.beforeN || options.afterN
            ? store.messages.around(key, locator.chat, locator.message, {
                before: options.beforeN,
                after: options.afterN,
              })
            : [message]
        })
        const items = messages.map((message) => ({
          ...message,
          ref: formatLocator({ ...locator, message: message.id }),
        }))
        print(
          options.json,
          options.beforeN || options.afterN ? wholeList("messages show", items) : itemAnswer(items[0]),
        )
        return
      }
      const emails = await withStore(env, async (store) => {
        const shown = await showMail(store, reference, {
          before: options.beforeN,
          after: options.afterN,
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
        options.beforeN || options.afterN
          ? wholeList("messages show", atDetail(emails))
          : itemAnswer(atDetail(emails[0])),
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
          args: { chat: reference, ...(query ? { query } : {}) },
        }),
      )
    })
}
