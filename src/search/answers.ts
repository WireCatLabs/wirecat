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
): Missing[] =>
  skipped
    .filter(({ resource, code }) => !(narrowed && resource !== undefined && code === "not_found"))
    .map((one) => ({ field: "items", why: `${one.resource ?? one.source ?? ""} not searched: ${one.reason}` }))

/** Meaning not searched because the model is missing is a gap; `--exact` leaving it out is not. */
const meaningMissed = (why: string | undefined, exact = false): Missing[] =>
  why === undefined || exact ? [] : [{ field: "found_by", why }]

type MessagesMeaning = NonNullable<NonNullable<SearchAllFound["messages"]>["meaningSkipped"]>

/** `wcat sync` embeds the messages of every account, a messenger's synced ones too. */
export const messagesMeaningNote = ({ reason, step, model }: MessagesMeaning) =>
  `Messages by words only: ${reason}${
    step === "models.download"
      ? ` — \`wcat models download ${model}\`, then \`wcat sync\` gives messages their vectors`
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
  const steps = [...waiting.next, ...archive.next, ...indexing, ...next, ...holding].slice(0, MAX_NEXT_STEPS)
  return listAnswer("search all", {
    items: allHitItems(found),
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
