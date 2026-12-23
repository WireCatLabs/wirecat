import {
  createDeadline,
  type ErrorCode,
  errorCodes,
  isCliError,
  type KeyringStore,
  type Streams,
} from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import { type StepDefinition, stepOf } from "@wirecat/cli-base/standards"
import {
  FETCH,
  markStoreDamaged,
  openStore,
  parseDuration,
  type SourceCheck,
  setExitCode,
  storePath,
} from "@wirecat/cli-core"
import { attachmentMaxBytes, sizeText } from "@wirecat/cli-core/documents"
import { type Command, InvalidArgumentError } from "commander"
import { answers, itemAnswer } from "../answer.js"
import { APP, STORE_CLIENT } from "../app.js"
import { decisionPolicy, loadConfig } from "../config.js"
import { errorObject } from "../failure.js"
import {
  combinedEnrichment,
  EMBED_BUDGET_MS,
  type EnrichmentReport,
  embedBusinessChunks,
  embedCrmChunks,
  embedDeadline,
  embedDocumentChunks,
  embedEventChunks,
  embedMailChunks,
  embedMeetingChunks,
  embedMemoryChunks,
  embedMessageChunks,
  embedPostChunks,
  embedTrackerChunks,
  type NoteChunksEmbedded,
} from "../search/embed.js"
import { applyAuto, autoState, countDeferral, DEFERRALS_BEFORE_FAILING, recordAutoRun, UNIT } from "./auto.js"
import { type FilesSync, filesSync, type NotesImport } from "./files.js"
import { withImportLock } from "./lock.js"

// An unexpected crash has no standard code to name it by; it still leaves the answer incomplete.
const issuesOf = (failed: ImportRun["failed"]) =>
  failed.flatMap(({ code, source }) =>
    (errorCodes as readonly string[]).includes(code) ? [{ code: code as ErrorCode, source }] : [],
  )

export interface ImportRun {
  /** What `wcat-files sync` brought in from the notes folders; empty when files is not installed. */
  notes: NotesImport[]
  /** The notes' chunks embedded for search by meaning this run, as `wcat-files sync` reported them. */
  notesEmbedded?: Omit<NoteChunksEmbedded, "enrichment">
  /** The chunks of mail already in the store, which the `mail` CLI syncs, embedded for search by meaning this run. */
  mailEmbedded?: Omit<NoteChunksEmbedded, "enrichment">
  /** The memories' chunks embedded for search by meaning this run; absent when there was nothing to embed. */
  memoriesEmbedded?: Omit<NoteChunksEmbedded, "enrichment">
  /** Calendar events' chunks embedded for search by meaning this run; absent when there was nothing to embed. */
  eventsEmbedded?: Omit<NoteChunksEmbedded, "enrichment">
  /**
   * Messages of every account embedded for search by meaning: imported through wcat (WhatsApp, SMS) or synced by a
   * messenger CLI (tg, max, slk, wa); absent when there was nothing.
   */
  messagesEmbedded?: Omit<NoteChunksEmbedded, "enrichment">
  /** Notes' and documents' chunks the files, drive or ydisk sync left without a vector, embedded this run. */
  documentsEmbedded?: Omit<NoteChunksEmbedded, "enrichment">
  /** Tracker issues, projects and comments (lnr, gthb) embedded this run; absent when there was nothing. */
  trackerEmbedded?: Omit<NoteChunksEmbedded, "enrichment">
  /** CRM activities and tasks (amo, attio, hubspot, b24) embedded this run; absent when there was nothing. */
  crmEmbedded?: Omit<NoteChunksEmbedded, "enrichment">
  /** Payments, bank transactions, tasks and people embedded for search by meaning; absent when there was nothing. */
  recordsEmbedded?: Omit<NoteChunksEmbedded, "enrichment">
  /** Meeting transcripts of every meeting account embedded for search by meaning; absent when there was nothing. */
  meetingsEmbedded?: Omit<NoteChunksEmbedded, "enrichment">
  /** Content posts' and pages' chunks embedded for search by meaning this run; absent when there was nothing. */
  postsEmbedded?: Omit<NoteChunksEmbedded, "enrichment">
  /**
   * Chunks of every kind still without a vector after this run, summed over the steps; 0 means every record is found
   * by meaning. Absent when a step could not count what it left.
   */
  remaining?: number
  /** What enrichment sent to the owner's chosen provider this run, notes and mail together; absent when it is off. */
  enrichment?: EnrichmentReport
  /** A source that failed; the others still ran. `reasonId` names the failure from a fixed list, `reason` says it. */
  failed: { source: string; code: ErrorCode | "internal_error"; reasonId: string; reason: string }[]
  /**
   * A source a timer run left for the next one: another process held the store longer than a write waits
   * (`store.busy`). Named in `meta.issues`, but the run does not fail for it.
   */
  deferred?: ImportRun["failed"]
  /**
   * What a step left out and every run will leave out, such as a transcript too long to embed. Named in
   * `meta.issues`, but neither fails the run nor counts as a deferral: retrying cannot clear it.
   */
  leftOut?: ImportRun["failed"]
  /** Why a timer run did nothing: another sync held the lock. */
  skipped?: string
  /** The last step, "memories follow sources": what `memories check` answers. */
  sourceCheck?: SourceCheck
  /** Why that step failed; it is reported here and never fails the sync. */
  sourceCheckFailed?: { code: ErrorCode | "internal_error"; reasonId: string; reason: string }
  /** The people matcher's pass: people joined, matches opened for the owner, pairs left apart. */
  people?: { merged: number; proposed: number; skipped: number }
}

type MeaningField =
  | "notesEmbedded"
  | "mailEmbedded"
  | "memoriesEmbedded"
  | "eventsEmbedded"
  | "documentsEmbedded"
  | "trackerEmbedded"
  | "crmEmbedded"
  | "recordsEmbedded"
  | "meetingsEmbedded"
  | "postsEmbedded"
  | "messagesEmbedded"

/** Each embedding step's answer field and what its text line names, in the order a sync runs them. */
const MEANING_STEPS: readonly (readonly [MeaningField, string])[] = [
  ["notesEmbedded", "notes"],
  ["mailEmbedded", "mail"],
  ["memoriesEmbedded", "memories"],
  ["eventsEmbedded", "calendar events"],
  ["documentsEmbedded", "notes and documents"],
  ["trackerEmbedded", "issues, projects and comments"],
  ["crmEmbedded", "CRM activities and tasks"],
  ["recordsEmbedded", "payments, transactions, tasks and people"],
  ["meetingsEmbedded", "meetings"],
  ["postsEmbedded", "posts"],
  ["messagesEmbedded", "messages"],
]

const text = (run: ImportRun): string =>
  [
    ...run.notes.flatMap((n) => [
      `notes ${n.folder}: ${n.notes} notes, ${n.changed} changed, ${n.renamed} moved, ${n.deleted} gone` +
        (n.notRead ? `, ${n.notRead.length} not read` : "") +
        (n.deletionsSkipped === undefined ? "" : ` — deletions skipped: ${n.deletionsSkipped}`),
      ...(n.notRead ?? [])
        .slice(0, NOT_READ_SHOWN)
        .map(({ path, status, engine }) => `  not read: ${path} — ${notReadReason(status, engine)}`),
      ...((n.notRead?.length ?? 0) > NOT_READ_SHOWN
        ? [`  and ${(n.notRead?.length ?? 0) - NOT_READ_SHOWN} more not read — --json lists them all`]
        : []),
    ]),
    ...MEANING_STEPS.flatMap(([field, what]) => {
      const step = run[field]
      if (step === undefined) return []
      const rest =
        step.notEmbedded !== undefined
          ? ` — ${step.notEmbedded}`
          : step.left
            ? `, ${step.remaining || "more"} left — run wcat sync again`
            : ""
      return [`${what} by meaning: ${step.chunks} chunks embedded${rest}`]
    }),
    ...(run.enrichment === undefined ? [] : [enrichmentLine(run.enrichment)]),
    ...(run.people === undefined || run.people.merged + run.people.proposed === 0
      ? []
      : [`people: ${run.people.merged} joined, ${run.people.proposed} new matches — wcat people review`]),
    ...run.failed.map(({ source, reason }) => `failed ${source}: ${reason}`),
    ...(run.deferred ?? []).map(({ source, reason }) => `deferred ${source} to the next run: ${reason}`),
    ...(run.leftOut ?? []).map(({ source, reason }) => `left out by ${source}: ${reason}`),
    ...(run.sourceCheck?.raised
      ? [
          `memories follow sources: ${run.sourceCheck.raised} raised for review — wcat review list kind:memory_source_review`,
        ]
      : []),
    ...(run.sourceCheckFailed ? [`memories follow sources not checked: ${run.sourceCheckFailed.reason}`] : []),
  ].join("\n") || "Nothing to sync: the mail CLI brings mail in, and files folders add brings in notes."

const PEOPLE_REVIEW: StepDefinition = {
  id: "people.review",
  kind: "command",
  command: "people review",
  args: [],
  why: "{count} new matches of people wait for the owner",
}

const SOURCE_REVIEW: StepDefinition = {
  id: "review.memory-sources",
  kind: "command",
  command: "review list",
  args: [{ name: "query", required: true }],
  why: "{count} memories whose sources changed wait for review",
}

/** A run embeds until its time budget is spent, so a store larger than one run's worth needs more runs. */
const EMBED_MORE: StepDefinition = {
  id: "sync.embed-more",
  kind: "command",
  command: "sync",
  args: [],
  why: "{what} still lack vectors and are found by words only until they have them; run wcat sync again",
}

const leftToEmbed = (run: ImportRun) =>
  MEANING_STEPS.flatMap(([field, what]) => (run[field]?.left && run[field]?.notEmbedded === undefined ? [what] : []))

/** Chunks of every kind still without a vector, as the steps counted them: 0 means everything is found by meaning. */
const remainingOf = (run: ImportRun): number | undefined => {
  const counted = MEANING_STEPS.map(([field]) => run[field]).filter((step) => step !== undefined)
  const uncounted = [...run.failed, ...(run.deferred ?? [])].some(({ source }) => source.endsWith("by meaning"))
  if (uncounted || counted.some((step) => step.left && step.remaining === undefined)) return undefined
  return counted.reduce((sum, step) => sum + (step.remaining ?? 0), 0)
}

/** The text's pointers, as steps: an answer read as JSON has no text. */
const syncSteps = (run: ImportRun) => [
  ...(leftToEmbed(run).length ? [stepOf(EMBED_MORE, { values: { what: leftToEmbed(run).join(" and ") } })] : []),
  ...(run.people?.proposed ? [stepOf(PEOPLE_REVIEW, { values: { count: run.people.proposed } })] : []),
  ...(run.sourceCheck?.raised
    ? [
        stepOf(SOURCE_REVIEW, {
          args: { query: "kind:memory_source_review" },
          values: { count: run.sourceCheck.raised },
        }),
      ]
    : []),
]

const enrichmentLine = (run: EnrichmentReport): string =>
  `enrichment: ${run.enriched} of ${run.sent} records sent${run.provider ? ` to ${run.provider} ${run.model}` : ""}` +
  (run.costUsd === null ? "" : `, $${run.costUsd}`) +
  (run.left > 0 ? `, ${run.left} left` : "") +
  (run.status === "done" ? "" : ` — ${run.status}: ${run.reason ?? "no reason given"}`)

const NOT_READ_SHOWN = 10

const NOT_READ: Record<string, string> = {
  unsupported: "this file type cannot be read",
  "needs-agent": "no text in it, such as a scanned PDF",
  unreadable: "the file is damaged or locked",
}

const notReadReason = (status: string, engine?: string): string =>
  status === "engine-missing"
    ? `needs the ${engine ?? "missing"} reader`
    : status === "too-large"
      ? `larger than ${sizeText(attachmentMaxBytes())}; configure MESSAGING_ATTACHMENT_MAX_MIB`
      : (NOT_READ[status] ?? status)

type Synced = "notes" | "mail" | "people"

interface SyncOptions {
  only?: Synced[]
  embed: boolean
  json?: boolean
  timeout?: number
}

const SYNCED: readonly Synced[] = ["notes", "mail", "people"]

const onlyOf = (value: string): Synced[] => {
  const selected = value.split(",").map((part) => part.trim())
  if (!selected.length || selected.some((part) => !SYNCED.includes(part as Synced)))
    throw new InvalidArgumentError("choose notes,mail,people, separated by commas")
  return [...new Set(selected)] as Synced[]
}

/** What a run syncs: --only, or all. */
const syncedOf = (options: SyncOptions): Set<Synced> => (options.only ? new Set(options.only) : new Set(SYNCED))

/**
 * What the timer's `last.json` keeps of a failed run. A failure's message can name a folder, a sender or a subject,
 * and that file outlives the run, so it keeps the code and the kind of source; the message stays in the journal.
 */
const failedReason = ([first, ...rest]: ImportRun["failed"]): string | undefined =>
  first === undefined
    ? undefined
    : `${first.source.split(" ")[0]}: ${first.code} (${first.reasonId})${rest.length ? ` (and ${rest.length} more)` : ""}`

const crashReason = (error: unknown): string => {
  const { error: failure } = errorObject(error)
  return `${failure.code} (${failure.reason})`
}

/**
 * What a failed part of a sync reports. An unexpected error says only "this is a bug", so its first line is kept too:
 * the timer's log has to tell a dropped network from a real fault.
 */
export const failureReason = (error: unknown, failure: { reason: string; message: string }, debug: boolean): string => {
  if (debug) return String(error instanceof Error ? error.message : error)
  if (failure.reason !== "command.crashed" || !(error instanceof Error)) return failure.message
  return `${failure.message} (${error.name}: ${error.message.split("\n")[0]?.slice(0, 160)})`
}

export const syncCommand = (
  program: Command,
  streams: Streams,
  env: NodeJS.ProcessEnv,
  signal?: AbortSignal,
  keyring?: KeyringStore,
): void => {
  const { print } = answers(program, streams, env)
  // `partial`: a step left for the next run still answers what the others did, and exits 0 (WC-OUT-8). A failed step
  // sets its own exit code below.
  annotate(program.command("sync"), { effects: FETCH, partial: true })
    .summary("embed stored mail for search by meaning, match people, and sync notes through files")
    .description(
      "embed what every WireCat CLI stored that has no vector yet (mail, memories, calendar events, notes, " +
        "documents, issues, CRM activities, payments, transactions, tasks, people, meeting transcripts, posts and " +
        "the messages of every account) for search by meaning, until its time budget; match people across sources " +
        "(wcat people scan), and " +
        "run files sync when the files CLI is installed, which brings notes folders up to date; the mail CLI syncs " +
        "the mail itself (mail <profile> sync)",
    )
    .option(
      "--only <resources>",
      "notes,mail,people, separated by commas; notes runs files sync, mail embeds stored mail only, people links who is who",
      onlyOf,
    )
    .option("--no-embed", "skip embedding for search by meaning this run")
    .option(
      "--timeout <duration>",
      `stop after this long, e.g. 10m; progress so far is kept (default: no limit, and embedding for search by meaning stops after ${EMBED_BUDGET_MS / 60_000}m)`,
      (raw) => parseDuration(raw, "--timeout"),
    )
    .option("--json", "print JSON; --json=id,title keeps only those fields")
    .action(async (options: SyncOptions, command: Command) => {
      const endsAt = options.timeout === undefined ? undefined : Date.now() + options.timeout
      const deadline = createDeadline({
        ...(options.timeout === undefined ? {} : { timeoutMs: options.timeout }),
        ...(signal ? { signal } : {}),
      })
      try {
        await sync(options, command, deadline.signal, endsAt)
      } finally {
        deadline.dispose()
      }
    })
  const sync = async (options: SyncOptions, command: Command, stop: AbortSignal, endsAt: number | undefined) => {
    const halt = () => {
      if (stop.aborted) throw stop.reason
    }
    const debug = command.optsWithGlobals().debug === true
    const synced = syncedOf(options)
    const config = loadConfig(env)
    if (config.mail !== undefined)
      streams.diagnostic(
        "wcat sync does not import mail: the mail CLI does (mail <profile> sync); wcat config unset mail removes " +
          "the old settings, and wcat doctor names the mailboxes\n",
      )
    if (env.WCAT_AUTO === "1") {
      if ((await applyAuto(env, autoState(config))) === "not-global")
        streams.diagnostic(
          `wcat sync left the ${UNIT} timer as it is: this wcat is not a global install, so the timer is not ` +
            "pointed at it\n",
        )
      if (!autoState(config).enabled) return
    }
    const run: ImportRun = { notes: [], failed: [] }
    // A timer run comes again in minutes; a busy store until then is another tool's long write, not a failure that
    // should raise the unit's OnFailure alert. A sync started by hand still fails, so the owner sees it at once.
    const failed = (one: ImportRun["failed"][number]) => {
      if (env.WCAT_AUTO === "1" && one.reasonId === "store.busy") run.deferred = [...(run.deferred ?? []), one]
      else run.failed.push(one)
    }
    let filesEnrichment: EnrichmentReport | undefined
    const startedAt = Date.now()
    const answer = () => {
      const next = syncSteps(run)
      const unfinished = [...run.failed, ...(run.deferred ?? []), ...(run.leftOut ?? [])]
      return itemAnswer(run, {
        ...(next.length ? { next } : {}),
        meta: {
          // A meaning step cut short by the time limit is not a failure, but the sync did not finish: never complete.
          complete: unfinished.length === 0 && leftToEmbed(run).length === 0,
          ...(unfinished.length ? { issues: issuesOf(unfinished) } : {}),
        },
      })
    }
    if (synced.has("notes")) {
      halt()
      const files: FilesSync = await filesSync(env, {
        embed: options.embed,
        signal: stop,
        ...(endsAt === undefined ? {} : { endsAt }),
      })
      if (files.ran) {
        run.notes = files.notes
        if (files.notesEmbedded) run.notesEmbedded = files.notesEmbedded
        if (files.enrichment) filesEnrichment = files.enrichment
        for (const one of files.failed) failed(one)
      } else if (options.only?.includes("notes"))
        run.failed.push({
          source: "notes",
          code: "not_found",
          reasonId: "files.not-installed",
          reason: "notes are synced by the files CLI, which is not installed: npm install -g @wirecat/files-cli",
        })
    }
    // One time budget for every step: a step stops between batches, each batch is saved, and the next sync goes on.
    const embedding = { embed: options.embed, env, deadline: embedDeadline(startedAt, options.timeout), signal: stop }
    const work = withImportLock(env, async () => {
      const store = await openStore({ env, ...STORE_CLIENT, decisions: decisionPolicy(env) })
      const enriched: (EnrichmentReport | undefined)[] = [filesEnrichment]
      const attempt = async (source: string, work: () => Promise<void>) => {
        halt()
        try {
          await work()
        } catch (error) {
          halt()
          markStoreDamaged(error, { store: storePath(env), command: "wcat sync", version: APP.version })
          const { error: failure } = await errorObject(error)
          const reason = failureReason(error, failure, debug)
          failed({ source, code: failure.code, reasonId: failure.reason, reason })
        }
      }
      // A step that could not embed (no model, embedding off) could not count what is left either.
      let unmeasured = false
      const keep = (field: MeaningField, embedded: Omit<NoteChunksEmbedded, "enrichment">, always = false) => {
        if (embedded.notEmbedded !== undefined) unmeasured = true
        if (always || embedded.chunks > 0 || (embedded.left && embedded.notEmbedded === undefined))
          run[field] = embedded
      }
      try {
        if (synced.has("mail"))
          await attempt("mail by meaning", async () => {
            const { enrichment, ...embedded } = await embedMailChunks(store, {
              ...embedding,
              ...(keyring ? { keyring } : {}),
            })
            keep("mailEmbedded", embedded, true)
            enriched.push(enrichment)
          })
        // Memories are the store's own, so every sync embeds them; a missing model is mail's line already.
        await attempt("memories by meaning", async () => {
          keep("memoriesEmbedded", await embedMemoryChunks(store, embedding))
        })
        // Events imported through wcat (records import of an .ics file or a call log) have no other embedder.
        await attempt("events by meaning", async () => {
          keep("eventsEmbedded", await embedEventChunks(store, embedding))
        })
        // Each CLI's sync embeds its own kind until its deadline; these finish what an earlier sync left, so one
        // wcat sync makes every kind found by meaning. A chunk a CLI already embedded has a vector and is skipped.
        await attempt("notes and documents by meaning", async () => {
          const { enrichment, ...embedded } = await embedDocumentChunks(store, {
            ...embedding,
            ...(keyring ? { keyring } : {}),
          })
          keep("documentsEmbedded", embedded)
          // This step counts the same backlog after the files CLI's run, so what files said was left is stale now.
          if (embedded.notEmbedded === undefined && run.notesEmbedded)
            run.notesEmbedded = { ...run.notesEmbedded, left: false, remaining: 0 }
          enriched.push(enrichment)
        })
        await attempt("issues, projects and comments by meaning", async () => {
          keep("trackerEmbedded", await embedTrackerChunks(store, embedding))
        })
        await attempt("CRM activities by meaning", async () => {
          keep("crmEmbedded", await embedCrmChunks(store, embedding))
        })
        await attempt("payments, transactions, tasks and people by meaning", async () => {
          keep("recordsEmbedded", await embedBusinessChunks(store, embedding))
        })
        // zm imports meetings without embedding them; only its own command embedded them, one account at a time.
        await attempt("meetings by meaning", async () => {
          const { tooLong, ...embedded } = await embedMeetingChunks(store, embedding)
          keep("meetingsEmbedded", embedded)
          if (tooLong)
            run.leftOut = [
              ...(run.leftOut ?? []),
              {
                source: "meetings by meaning",
                code: "validation_error",
                reasonId: "meeting.transcript-too-long",
                reason:
                  `${tooLong} ${tooLong === 1 ? "transcript is" : "transcripts are"} too long to embed, ` +
                  "so search finds them by words only",
              },
            ]
        })
        await attempt("posts by meaning", async () => {
          keep("postsEmbedded", await embedPostChunks(store, embedding))
        })
        // Last: a messenger's archive is the largest backlog, and it must not hold the other kinds back a whole run.
        await attempt("messages by meaning", async () => {
          keep("messagesEmbedded", await embedMessageChunks(store, embedding))
        })
        const remaining = unmeasured ? undefined : remainingOf(run)
        if (remaining !== undefined) run.remaining = remaining
        if (synced.has("people"))
          await attempt("people", async () => {
            const scan = await store.people.scanMatches()
            run.people = {
              merged: scan.merged.length,
              proposed: scan.proposed.filter(({ opened }) => opened).length,
              skipped: scan.skipped.length,
            }
          })
        // Reported once, as item.enrichment, notes and mail together.
        const enrichment = combinedEnrichment(...enriched)
        if (enrichment) run.enrichment = enrichment
        halt()
        try {
          run.sourceCheck = await store.knowledge.checkSources()
        } catch (error) {
          halt()
          markStoreDamaged(error, { store: storePath(env), command: "wcat sync", version: APP.version })
          const { error: failure } = await errorObject(error)
          if (env.WCAT_AUTO === "1" && failure.reason === "store.busy")
            failed({
              source: "memories follow sources",
              code: failure.code,
              reasonId: failure.reason,
              reason: failure.message,
            })
          else
            run.sourceCheckFailed = {
              code: failure.code,
              reasonId: failure.reason,
              reason: failureReason(error, failure, debug),
            }
        }
      } finally {
        await store.close()
      }
    })
    // The timer fires on schedule whatever the last run is doing; an overlap is not a failure of the unit.
    const skipped = await work.then(
      () => undefined,
      (error: unknown) => {
        if (env.WCAT_AUTO === "1" && isCliError(error) && error.details.reason === "sync.running")
          return `another wcat sync is running (process ${String(error.details.pid)})`
        const { error: failure } = errorObject(error)
        if (env.WCAT_AUTO === "1" && failure.reason === "store.busy") {
          failed({ source: "store", code: failure.code, reasonId: failure.reason, reason: failure.message })
          return undefined
        }
        recordAutoRun(env, startedAt, crashReason(error))
        throw error
      },
    )
    if (skipped !== undefined) {
      run.skipped = skipped
      streams.diagnostic(`wcat sync skipped: ${skipped}`)
      // What failed before the store was asked for is still this run's failure.
      const reason = failedReason(run.failed)
      if (reason !== undefined) {
        recordAutoRun(env, startedAt, reason)
        streams.diagnostic(`wcat sync: ${reason}`)
        setExitCode(program, 1)
      }
      if (options.json) print(true, answer())
      return
    }
    // Deferrals stay out of the timer's record until they go on for half an hour: then `wcat jobs status` and the
    // notice after each command name the store that stays busy, while the unit still exits 0 and raises no alert.
    const deferrals = countDeferral(env, (run.deferred?.length ?? 0) > 0)
    const unfinished = deferrals >= DEFERRALS_BEFORE_FAILING ? [...run.failed, ...(run.deferred ?? [])] : run.failed
    recordAutoRun(env, startedAt, failedReason(unfinished))
    print(options.json, answer(), text(run))
    if (run.failed.length > 0) setExitCode(program, 1)
  }
}
