import type { ErrorCode } from "@wirecat/cli-base"
import { MAX_NEXT_STEPS, type Missing, type StepDefinition, stepOf } from "@wirecat/cli-base/standards"
import {
  type AccountKey,
  allHitItems,
  coverageGaps,
  harderRanking,
  messageHitItem,
  type NotesFound,
  noteHitItem,
  notIndexedGap,
  periodGaps,
  type SearchAllFound,
  type SearchFound,
} from "@wirecat/cli-core"
import { listAnswer } from "../answer.js"
import { SHOWN_CHARS } from "../show/command.js"
import { briefHit } from "./hits.js"

interface Account {
  provider: string
  account: string
}

const named = (accounts: readonly Account[]) => [
  ...new Set(accounts.map(({ provider, account }) => `${provider}:${account}`)),
]

/** A source the search could not read is an issue, as in cli-core's searches; the sentence goes to a person. */
type Skip = { code: ErrorCode; source?: string; resource?: string; why?: string }

const issuesOf = (skipped: readonly Skip[]) =>
  skipped.map((one) => ({
    code: one.code,
    // The output standard takes a dotted reason only, as cli-core's search all does.
    ...(one.why && /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/u.test(one.why) ? { reason: one.why } : {}),
    source: one.source ?? one.resource ?? "",
  }))

const metaOf = (accounts: readonly Account[], skipped: readonly Skip[] = [], heldInPart = false) => {
  const issues = issuesOf(skipped)
  return {
    accounts: named(accounts),
    ...(heldInPart ? { complete: false } : {}),
    ...(issues.length ? { issues } : {}),
  }
}

/**
 * What a person reads as `<source> not searched: <reason>`: an issue keeps only a dotted reason, so the words go here.
 * A kind `--source` named no account of was left out on purpose: `meta.issues` lists it, `missing` does not.
 */
const notSearched = (
  skipped: readonly { code: ErrorCode; reason: string; source?: string; resource?: string }[],
  narrowed = false,
): Missing[] => {
  const byReason = new Map<string, string[]>()
  for (const one of skipped.filter(
    ({ resource, code }) => !(narrowed && resource !== undefined && code === "not_found"),
  ))
    byReason.set(one.reason, [...(byReason.get(one.reason) ?? []), one.resource ?? one.source ?? ""])
  return [...byReason].map(([reason, kinds]) => ({
    field: "items",
    why: `${kinds.join(", ")} not searched: ${reason}`,
  }))
}

const PERIOD_WINDOW: StepDefinition = {
  id: "search.period",
  kind: "command",
  command: "search all",
  args: [
    { name: "query", required: true },
    { name: "source", required: false },
  ],
  why: "{named} was read as {from}…{to} and only moved hits inside it up; for that period alone",
}

/** The `date:` window of the period the question's words name, which ranks only (owners misremember months). */
const periodStep = (found: SearchAllFound, args: Record<string, unknown> | undefined) => {
  const { period } = found
  if (!period || !Array.isArray(args?.query)) return []
  return [
    stepOf(PERIOD_WINDOW, {
      args: {
        query: [...(args.query as string[]), `date:[${period.from} TO ${period.to}]`],
        ...(typeof args.source === "string" ? { source: args.source } : {}),
      },
      values: { named: period.named.map((words) => `"${words}"`).join(", "), from: period.from, to: period.to },
    }),
  ]
}

const THREAD: StepDefinition = {
  id: "search.thread",
  kind: "command",
  command: "messages show",
  args: [
    { name: "message", required: true },
    { name: "before_n", required: true },
    { name: "after_n", required: true },
  ],
  why: "{count} hits from {title} on {day} lie within {hours} h: read them as one conversation",
}

const THREAD_HITS = 3
const THREAD_HOURS = 6
const HOUR = 3_600_000

/**
 * The first chat on the page, by its best hit, with THREAD_HITS hits within THREAD_HOURS of each other: shown as lines
 * apart, an agent never opened the conversation they come from. It opens around that best hit.
 */
const threadStep = (items: SearchAllFound["items"]) => {
  const messages = items.filter((item) => item.kind === "message" && item.timestamp !== null)
  const chatOf = (ref: string) => ref.slice(0, ref.lastIndexOf("/"))
  for (const best of messages) {
    const at = Date.parse(best.timestamp as string)
    const near = messages.filter(
      (one) =>
        chatOf(one.ref) === chatOf(best.ref) &&
        Math.abs(Date.parse(one.timestamp as string) - at) <= THREAD_HOURS * HOUR,
    )
    if (near.length < THREAD_HITS) continue
    const times = near.map((one) => Date.parse(one.timestamp as string)).sort((a, b) => a - b)
    return [
      stepOf(THREAD, {
        args: { message: best.ref, before_n: 10, after_n: 10 },
        values: {
          count: near.length,
          title: best.title ?? "one chat",
          day: (best.timestamp as string).slice(0, 10),
          hours: Math.max(1, Math.ceil(((times.at(-1) ?? at) - (times[0] ?? at)) / HOUR)),
        },
      }),
    ]
  }
  return []
}

type Hit = ReturnType<typeof allHitItems>[number]

const grouped = (count: number) => count.toLocaleString("en-US")

const READ_LINES = 5

/**
 * A note or document hit whose excerpt is a part of its text says how to read the rest, on its own line under it. A
 * Drive pilot page showed 6 of a Sheet's 46 rows and never offered a read (2026-12-17). Under the hit, not as a
 * `# next:` step: a page keeps two of those, and the period and thread steps often take both. The first
 * `READ_LINES` such hits only: past them the agent has seen that `wcat show <ref>` reads one.
 */
export const withRead = (items: readonly Hit[]): Hit[] => {
  let left = READ_LINES
  return items.map((item) => {
    if ((item.kind !== "document" && item.kind !== "note") || item.text_length === undefined || left === 0) return item
    left--
    const pages = Math.ceil(item.text_length / SHOWN_CHARS)
    const dated = item.dated_inside === undefined ? "" : `; ${grouped(item.dated_inside)} lines dated in the period`
    return {
      ...item,
      read: {
        command: `wcat show ${item.ref}`,
        why: `the excerpt is a part of ${grouped(item.text_length)} characters${pages > 1 ? `, ${pages} pages` : ""}${dated}`,
      },
    }
  })
}

/** Meaning not searched because the model is missing is a gap; `--exact` leaving it out is not. */
const meaningMissed = (why: string | undefined, exact = false): Missing[] =>
  why === undefined || exact ? [] : [{ field: "found_by", why }]

type MessagesMeaning = NonNullable<NonNullable<SearchAllFound["messages"]>["meaningSkipped"]>

/** `wcat sync` embeds the messages of every account, a messenger's synced ones too. */
export const messagesMeaningNote = ({ reason, step, model }: MessagesMeaning) =>
  `Messages by words only: ${reason}${
    step === "models.download"
      ? ` — \`wcat setup\` or \`wcat models download ${model}\`, then \`wcat sync\` gives messages their vectors`
      : step === "conversations.rebuild" || step === "wcat.sync"
        ? " — `wcat sync` gives messages their vectors"
        : ""
  }`

/** `wcat sync` embeds every calendar's events, as gcal's own sync does. */
export const eventsMeaningNote = (reason: string) =>
  `Events by words only: ${reason}${reason.startsWith("no event has vectors") ? " — `wcat sync` gives events their vectors" : ""}`

const messagesMeaningMissed = (meaning: MessagesMeaning | undefined): Missing[] =>
  meaning === undefined ? [] : [{ field: "found_by", why: messagesMeaningNote(meaning) }]

const TASKS_OF_HIT: StepDefinition = {
  id: "hit.tasks",
  kind: "command",
  command: "tasks list",
  args: [
    { name: "query", required: true },
    { name: "source", required: true },
  ],
  why: "{count} open tasks point at this result",
}

const TASKS_HOLDING: StepDefinition = {
  id: "search.tasks",
  kind: "command",
  command: "tasks list",
  args: [{ name: "query", required: true }],
  why: "{count} open tasks hold these words in their title or description",
}

const MEETING_PASSAGE: StepDefinition = {
  id: "hit.passage",
  kind: "command",
  command: "meetings passage",
  args: [
    { name: "reference", required: true },
    { name: "source", required: true },
  ],
  why: "read the lines around this meeting hit before citing it",
}

const MEETINGS_INDEX: StepDefinition = {
  id: "store.migrate",
  kind: "command",
  command: "store migrate",
  args: [],
  why: "builds the search indexes, so the meetings saved since are found",
}

const pendingMeetings = (found: SearchAllFound) =>
  (found.meetings ?? []).filter(({ indexing }) => indexing === "pending")

/** Meeting accounts whose index is behind: `store migrate` builds it, as no search does. */
const meetingsMissed = (found: SearchAllFound): Missing[] => [
  ...pendingMeetings(found).map(({ provider, account }) => ({
    field: "items",
    why: `${provider}:${account}: meetings saved since its search index was last built are not found yet`,
    step: MEETINGS_INDEX.id,
  })),
]

/** What `--harder` did, for a person: reordered and at what cost, or the plain order and why. */
export const harderNote = (found: Pick<SearchAllFound, "harder"> & { harderSkipped?: string }): string | undefined =>
  found.harderSkipped !== undefined
    ? `not reordered by the model: ${found.harderSkipped}`
    : found.harder === undefined
      ? undefined
      : found.harder.applied
        ? `reordered by ${found.harder.provider} ${found.harder.model} (${found.harder.sent} hits sent, ` +
          `${found.harder.cost_usd === null ? "cost unknown" : `$${found.harder.cost_usd}`}, ${found.harder.ms} ms)`
        : `not reordered by the model: ${found.harder.reason}`

/**
 * `search all`, CLI and MCP alike. A hit that open tasks point at gets a step listing them, and a meeting transcript
 * hit one opening its passage; the answer keeps the first two.
 */
export const allAnswer = (
  found: SearchAllFound & {
    tasks: { source: string; heldBy: AccountKey }[]
    tasksIncomplete: boolean
    tasksHolding?: { count: number; query: string }
    harderSkipped?: string
  },
  limit: number,
  exact = false,
  /** Kinds the permissions kept out of the search, each with why. */
  leftOut: readonly { why: string }[] = [],
  /** `--source` chose the accounts. */
  narrowed = false,
  /** The page shown and the options `page.next` repeats, so the next page is the same ranked list. */
  { page = 1, args }: { page?: number; args?: Record<string, unknown> } = {},
) => {
  const archive = periodGaps(found)
  const next = found.items.flatMap((item) => {
    // `meetings passage` opens a transcript cue only; a chat or summary hit's excerpt is all there is to open.
    const passage =
      item.kind === "meeting" && item.cueRef !== undefined
        ? [stepOf(MEETING_PASSAGE, { args: { reference: item.cueRef, source: `${item.provider}:${item.account}` } })]
        : []
    const tasks = found.tasks.filter((task) => task.source === item.ref)
    const held = tasks[0]?.heldBy
    if (held === undefined) return passage
    return [
      stepOf(TASKS_OF_HIT, {
        args: { query: `source:"${item.ref}"`, source: `${held.provider}:${held.account}` },
        values: { count: tasks.length },
      }),
      ...passage,
    ]
  })
  const waiting = notIndexedGap(found.notIndexed)
  const indexing =
    pendingMeetings(found).length && !waiting.next.some(({ step }) => step === MEETINGS_INDEX.id)
      ? [stepOf(MEETINGS_INDEX, {})]
      : []
  // What fills a gap in the answer goes before what reads one hit further.
  const holding = found.tasksHolding
    ? [
        stepOf(TASKS_HOLDING, {
          args: { query: found.tasksHolding.query },
          values: { count: found.tasksHolding.count },
        }),
      ]
    : []
  const reading = [...periodStep(found, args), ...threadStep(found.items)]
  const steps = [...waiting.next, ...archive.next, ...indexing, ...next, ...reading, ...holding].slice(
    0,
    MAX_NEXT_STEPS,
  )
  return listAnswer("search all", {
    items: withRead(allHitItems(found)),
    limit,
    has_more: found.hasMore === true && found.nextOffset !== undefined,
    page,
    ...(args ? { args } : {}),
    ...(steps.length ? { next: steps } : {}),
    missing: [
      ...waiting.missing,
      ...meetingsMissed(found),
      ...leftOut.map(({ why }) => ({ field: "items", why })),
      ...notSearched(found.skipped, narrowed),
      ...archive.missing,
      ...meaningMissed(found.notes?.meaningSkipped, exact),
      ...messagesMeaningMissed(found.messages?.meaningSkipped),
      ...(found.events?.meaningSkipped === undefined || exact
        ? []
        : [{ field: "found_by", why: eventsMeaningNote(found.events.meaningSkipped) }]),
      ...(found.memories?.meaningSkipped === undefined || exact
        ? []
        : [{ field: "found_by", why: `Memories by words only: ${found.memories.meaningSkipped}` }]),
      ...(found.unmatched && !found.items.length
        ? [
            {
              field: "items",
              why: `every word must be in one record, and nothing in ${found.searched.join(", ")} holds ${found.unmatched.map((word) => `"${word}"`).join(", ")}`,
            },
          ]
        : []),
      ...((found.harder && !found.harder.applied) || found.harderSkipped !== undefined
        ? [{ field: "order", why: harderNote(found) as string }]
        : []),
    ],
    meta: {
      ...metaOf(found.accounts, found.skipped, archive.heldInPart),
      ...(found.harder ? { ranking: harderRanking(found.harder) } : {}),
    },
  })
}

/** `search messages` and `search mail`, CLI and MCP alike: each hit the `message.hit` view, `brief` cut shorter. */
export const kindAnswer = (
  kind: "messages" | "mail",
  found: SearchFound,
  limit: number,
  level?: "brief" | "default" | "full",
  query = "",
) => {
  const archive = coverageGaps(found, found.items.length)
  return listAnswer(`search ${kind}`, {
    items: found.items.map((item) =>
      level === "brief" ? briefHit(messageHitItem(item, query)) : messageHitItem(item, query),
    ),
    limit,
    has_more: found.hasMore,
    ...(found.total ? { total: found.total } : {}),
    ...(archive.next.length ? { next: archive.next } : {}),
    missing: [
      ...archive.missing,
      ...(found.wordsReady ? [] : [{ field: "text", why: "the word index is still being built" }]),
    ],
    meta: metaOf(found.coverage?.accounts ?? found.accounts ?? [], found.skipped, archive.missing.length > 0),
  })
}

/** `search notes`, CLI and MCP alike; `args` reruns the same search for the next page. */
export const notesAnswer = (
  { skipped = [], ...found }: NotesFound & { skipped?: readonly { code: ErrorCode; source: string; reason: string }[] },
  limit: number,
  page: number,
  args: Record<string, unknown> = {},
) =>
  listAnswer("search notes", {
    items: found.items.map(noteHitItem),
    limit,
    has_more: found.hasMore && found.nextOffset !== undefined,
    page,
    ...(found.total ? { total: found.total } : {}),
    args,
    missing: [...notSearched(skipped), ...meaningMissed(found.meaning_skipped, args.exact === true)],
    ...(skipped.length ? { meta: { issues: issuesOf(skipped) } } : {}),
  })
