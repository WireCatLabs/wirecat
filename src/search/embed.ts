import { existsSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { isCliError, type KeyringStore } from "@wirecat/cli-base"
import {
  chosenTextModel,
  type Deadline,
  embedBusinessRecords,
  embedContent,
  embedCrmActivities,
  embedEvents,
  embedMail as embedMailChunksOf,
  embedMeetingTranscripts,
  embedMemories,
  embedNotes,
  embedStoredMessages,
  embedTracker,
  type MessageStore,
  sharedModelsDirectory,
} from "@wirecat/cli-core"
import { APP } from "../app.js"

/**
 * A sync without --timeout embeds until its backlog is empty or this much time has passed since it started. A chunk
 * cap per step held EmbeddingGemma to 97 chunks a sync, so 1,500 meeting chunks took fifteen syncs. EmbeddingGemma
 * does about 5 chunks a second, so the budget, less cli-core's 15% margin (about 8.5 minutes), embeds some 2,500
 * chunks. Every batch is saved, and the timer counts its interval from the end of a run, so a long run delays the
 * next one and never overlaps it.
 */
export const EMBED_BUDGET_MS = 10 * 60_000

/** The time the embedding steps of one sync share: --timeout's when given, otherwise EMBED_BUDGET_MS from the start. */
export const embedDeadline = (startedAt: number, timeoutMs: number | undefined): Deadline =>
  timeoutMs === undefined
    ? { endsAt: startedAt + EMBED_BUDGET_MS, ms: EMBED_BUDGET_MS }
    : { endsAt: startedAt + timeoutMs, ms: timeoutMs, explicit: true }

export interface EmbedOptions {
  embed?: boolean
  env?: NodeJS.ProcessEnv
  /** When the step stops between batches; without it the step embeds until nothing is left. */
  deadline?: Deadline
  signal?: AbortSignal
}

/**
 * Time is the bound; this only limits what one step reads ahead. Imported messages and records load their whole
 * backlog before the first batch, so without it a 100k-message import would sit in memory at once. e5-small, the
 * fastest model, embeds about 31 chunks a second, about 18,600 in the default budget.
 */
const EMBED_READ_AHEAD = 20_000

const bounds = ({ deadline, signal }: EmbedOptions) => ({
  maxChunks: EMBED_READ_AHEAD,
  ...(deadline === undefined ? {} : { deadline }),
  ...(signal === undefined ? {} : { signal }),
})

/** The model the error names, and the exact command that downloads it. */
const missingModel = (error: unknown, env: NodeJS.ProcessEnv | undefined): string => {
  const named = isCliError(error) ? error.details.model : undefined
  const id = typeof named === "string" ? named : chosenTextModel(env).id
  return `the ${id} model is not downloaded — wcat setup or wcat models download ${id}`
}

/** Whether the chosen text model is downloaded; an unreadable model choice counts as missing, and doctor names it. */
export const searchModelPresent = (env: NodeJS.ProcessEnv): boolean => {
  try {
    const path = join(sharedModelsDirectory("text", env), chosenTextModel(env).id)
    return existsSync(path) && readdirSync(path).length > 0
  } catch {
    return false
  }
}

const isMissingModel = (error: unknown): boolean => isCliError(error) && error.details.reason === "model.not-downloaded"

/** What the owner's enrichment sent before the chunks were embedded; absent when enrichment is off. */
export interface EnrichmentReport {
  status: "done" | "stopped" | "failed"
  provider?: string
  model?: string
  /** Records sent to the provider this run; `enriched` came back, `failed` stay for the next sync. */
  sent: number
  enriched: number
  failed: number
  /** Records still without an enrichment of their current text. */
  left: number
  inputTokens: number
  outputTokens: number
  /** `null` when the model has no known price. */
  costUsd: number | null
  reason?: string
  /** `reason` as an id from cli-core's ENRICHMENT_REASON_IDS, for a window to word it. */
  reasonId?: string
}

export interface NoteChunksEmbedded {
  chunks: number
  /** Chunks left for the next run, when the run's bound stopped it. */
  left: boolean
  /** How many chunks still have no vector, when the step can count them: 0 means all of them are found by meaning. */
  remaining?: number
  /** Why nothing was embedded, when nothing could be. */
  notEmbedded?: string
  /** Records left out because one alone is over the store's text read budget; they stay found by words. */
  tooLong?: number
  enrichment?: EnrichmentReport
}

type Enriched = Awaited<ReturnType<typeof embedMailChunksOf>>["enrichment"]

const reportOf = (run: Enriched): EnrichmentReport | undefined => {
  if (run === undefined) return undefined
  if (!("provider" in run))
    return {
      status: "failed",
      sent: 0,
      enriched: 0,
      failed: 0,
      left: 0,
      inputTokens: 0,
      outputTokens: 0,
      costUsd: 0,
      reason: run.reason,
      reasonId: run.reason_id,
    }
  return {
    status: run.status,
    provider: run.provider,
    model: run.model,
    sent: run.enriched + run.failed,
    enriched: run.enriched,
    failed: run.failed,
    left: run.left,
    inputTokens: run.usage.input,
    outputTokens: run.usage.output,
    costUsd: run.cost_usd,
    ...(run.reason === undefined ? {} : { reason: run.reason }),
    ...(run.reason_id === undefined ? {} : { reasonId: run.reason_id }),
  }
}

/**
 * One sync's enrichment parts (files sync's notes, wcat's mail) as one block: sums, and the reason of the worse part. It is `failed` only when
 * nothing came back enriched, so mail enriched beside failed notes still reads `stopped`.
 */
export const combinedEnrichment = (...parts: (EnrichmentReport | undefined)[]): EnrichmentReport | undefined => {
  const present = parts.filter((part): part is EnrichmentReport => part !== undefined)
  if (present.length === 0) return undefined
  const rank = { done: 0, stopped: 1, failed: 2 } as const
  const worst = present.reduce((a, b) => (rank[b.status] > rank[a.status] ? b : a))
  const enriched = present.reduce((sum, part) => sum + part.enriched, 0)
  const status = worst.status === "failed" && enriched > 0 ? "stopped" : worst.status
  const named = present.find((part) => part.provider !== undefined)
  const costs = present.map((part) => part.costUsd)
  return {
    status,
    ...(named?.provider === undefined ? {} : { provider: named.provider }),
    ...(named?.model === undefined ? {} : { model: named.model }),
    sent: present.reduce((sum, part) => sum + part.sent, 0),
    enriched,
    failed: present.reduce((sum, part) => sum + part.failed, 0),
    left: present.reduce((sum, part) => sum + part.left, 0),
    inputTokens: present.reduce((sum, part) => sum + part.inputTokens, 0),
    outputTokens: present.reduce((sum, part) => sum + part.outputTokens, 0),
    costUsd: costs.includes(null)
      ? null
      : Math.round(costs.reduce<number>((sum, cost) => sum + (cost ?? 0), 0) * 1_000_000) / 1_000_000,
    ...(worst.reason === undefined ? {} : { reason: worst.reason }),
    ...(worst.reasonId === undefined ? {} : { reasonId: worst.reasonId }),
  }
}

/**
 * Embeds mail's chunks that have no vector yet, until the deadline; a missing model is reported, never downloaded.
 * Enrichment, which costs money, keeps its own per-run cap in cli-core.
 */
export const embedMailChunks = (store: MessageStore, options: EmbedOptions & { keyring?: KeyringStore } = {}) =>
  embedEnriched(embedMailChunksOf, store, options)

/**
 * Embeds notes' and documents' chunks (files, drive, ydisk, a tracker's documents) as their CLI's sync does, so one
 * `wcat sync` finds them by meaning even when that CLI's sync ran out of time; a chunk it embedded is skipped.
 */
export const embedDocumentChunks = (store: MessageStore, options: EmbedOptions & { keyring?: KeyringStore } = {}) =>
  embedEnriched(embedNotes, store, options)

const embedEnriched = async (
  embedder: typeof embedMailChunksOf,
  store: MessageStore,
  options: EmbedOptions & { keyring?: KeyringStore } = {},
): Promise<NoteChunksEmbedded> => {
  const { embed = true, env, keyring } = options
  if (!embed) return { chunks: 0, left: true, notEmbedded: "embedding is off" }
  try {
    // wcat's identity lets enrichment read the key wcat's keyring entry holds.
    const done = await embedder(store, {
      ...bounds(options),
      command: APP.command,
      app: APP,
      ...(env === undefined ? {} : { env }),
      ...(keyring ? { keyring } : {}),
    })
    const enrichment = reportOf(done.enrichment)
    return {
      chunks: done.embedded,
      left: done.left,
      ...(done.remaining === undefined ? {} : { remaining: done.remaining }),
      ...(enrichment ? { enrichment } : {}),
    }
  } catch (error) {
    if (!isMissingModel(error)) throw error
    const enrichment = isCliError(error) ? reportOf(error.details.enrichment as Enriched) : undefined
    return {
      chunks: 0,
      left: true,
      notEmbedded: missingModel(error, env),
      ...(enrichment ? { enrichment } : {}),
    }
  }
}

type Embedder = typeof embedMemories

const embedBounded = async (
  embedder: Embedder,
  store: MessageStore,
  options: EmbedOptions,
): Promise<Omit<NoteChunksEmbedded, "enrichment">> => {
  const { embed = true, env } = options
  if (!embed) return { chunks: 0, left: true, notEmbedded: "embedding is off" }
  try {
    const done = await embedder(store, {
      ...bounds(options),
      command: APP.command,
      ...(env === undefined ? {} : { env }),
    })
    return {
      chunks: done.embedded,
      left: done.left,
      ...(done.remaining === undefined ? {} : { remaining: done.remaining }),
      ...(done.tooLong ? { tooLong: done.tooLong } : {}),
    }
  } catch (error) {
    if (!isMissingModel(error)) throw error
    return { chunks: 0, left: true, notEmbedded: missingModel(error, env) }
  }
}

/** Embeds memories' pieces that have no vector yet, as mail's are: until the deadline, a missing model reported, never downloaded. */
export const embedMemoryChunks = (store: MessageStore, options: EmbedOptions = {}) =>
  embedBounded(embedMemories, store, options)

/**
 * Embeds calendar events' pieces as memories' are. Events imported through wcat (an .ics file, a call log) have no
 * calendar CLI to embed them, so without this they stay found by words only.
 */
export const embedEventChunks = (store: MessageStore, options: EmbedOptions = {}) =>
  embedBounded(embedEvents, store, options)

/**
 * Embeds every account's messages, each on its own: those imported through wcat (a WhatsApp chat, SMS), which no
 * messenger CLI syncs, and those tg, max, slk and wa synced, so no messenger's own step has to run first. A message
 * its messenger already embedded has the same passage and hash, and is skipped.
 */
export const embedMessageChunks = (store: MessageStore, options: EmbedOptions = {}) =>
  embedBounded(embedStoredMessages, store, options)

/** Embeds the issues, projects and comments lnr and gthb synced, as their `sync` does until its deadline. */
export const embedTrackerChunks = (store: MessageStore, options: EmbedOptions = {}) =>
  embedBounded(embedTracker, store, options)

/** Embeds the CRM activities and tasks amo, attio, hubspot and b24 copied, as their `sync` does until its deadline. */
export const embedCrmChunks = (store: MessageStore, options: EmbedOptions = {}) =>
  embedBounded(embedCrmActivities, store, options)

/**
 * Embeds the transcripts of every meeting account in the store (a Zoom import, say) as zm's `meetings embeddings`
 * does for one account, one batch at a time, so a sync leaves none found by words only. A phone recorder's calls are
 * stored as documents and embedded with the notes.
 */
export const embedMeetingChunks = (store: MessageStore, options: EmbedOptions = {}) =>
  embedBounded(embedMeetingTranscripts, store, options)

/** Embeds payments, bank transactions, tasks and people, one chunk each, so search finds them by meaning as well. */
export const embedBusinessChunks = (store: MessageStore, options: EmbedOptions = {}) =>
  embedBounded(embedBusinessRecords, store, options)

/**
 * Embeds the posts and pages content CLIs keep (WordPress, LinkedIn) as events are embedded. A channel that publishes
 * on create has no sync of its own, and no content CLI embeds, so without this posts are found by words only.
 */
export const embedPostChunks = (store: MessageStore, options: EmbedOptions = {}) =>
  embedBounded(embedContent, store, options)
