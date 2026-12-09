import { CliError, errorObjectOf, exitCodeOfError, isCliError, processStreams, renderError } from "@wirecat/cli-base"
import type { CliEntry, EntryContext } from "@wirecat/cli-core/start"
import type { Command } from "commander"
import { APP } from "../app.js"
import { SEARCH_TIMEOUT_ENV, searchTimeoutMs } from "../search/timeout.js"
import { interactiveOf } from "../terminal.js"

// A search reads the local store and answers in seconds even on a store ten times the benchmark's; one that looped
// ran for 11 hours. Past a minute it is stuck, not slow, unless the computer is slow: --timeout and the variable say
// how slow.
const SEARCH_DEADLINE_MS = 60_000

// Read before commander parses, so the last one wins as it does there.
const timeoutFlag = (args: readonly string[]): string | undefined => {
  let value: string | undefined
  for (const [at, arg] of args.entries()) {
    if (arg === "--timeout") value = args[at + 1]
    else if (arg.startsWith("--timeout=")) value = arg.slice("--timeout=".length)
  }
  return value
}

/** The first two words, so `wcat work search all` (an account group first) is bounded too. */
export const deadlineOf = (args: readonly string[], env: NodeJS.ProcessEnv = process.env): number | undefined => {
  if (!isSearch(args)) return undefined
  const flag = timeoutFlag(args)
  if (flag !== undefined) return searchTimeoutMs(flag, "--timeout")
  const variable = env[SEARCH_TIMEOUT_ENV]?.trim()
  return variable ? searchTimeoutMs(variable, SEARCH_TIMEOUT_ENV) : SEARCH_DEADLINE_MS
}

const isSearch = (args: readonly string[]): boolean =>
  args
    .filter((arg) => !arg.startsWith("-"))
    .slice(0, 2)
    .includes("search")

/** The deadline's own message names no way out; on a slow computer the owner needs one. */
const withTimeoutHint = (error: unknown, args: readonly string[]): unknown =>
  isCliError(error) && error.details.reason === "command.timed-out" && isSearch(args)
    ? new CliError(
        error.code,
        `${error.message}; a slow computer may need longer: --timeout 2m for this search, ` +
          `${SEARCH_TIMEOUT_ENV}=2m for every search, 0 for no limit`,
        error.details,
      )
    : error

/**
 * wcat as `startCli` runs it. Under `commands --serve` several requests run at once, so each keeps its own program:
 * commander holds parsed options on the command, and a shared one answered every request with the last one's options.
 */
export const memoEntry = (io?: CliEntry["io"]): CliEntry => {
  const programs = new WeakMap<EntryContext, Command>()
  let failure: typeof import("../failure.js") | undefined
  return {
    app: APP,
    sqlite: true,
    deadlineMs: (args) => deadlineOf(args, io?.env ?? process.env),
    interactive: interactiveOf,
    reasons: APP.errors.reasons,
    ...(io === undefined ? {} : { io }),
    run: async (entry) => {
      // failure.js loads cli-core's whole command tree, which a bare --version never needs.
      failure = await import("../failure.js")
      // A static import would load the store's SQLite before startCli could swap it.
      const { createProgram, liftGroup, refuseJoinedPath } = await import("../program.js")
      const { autoNotice, followInstall } = await import("./auto.js")
      // startCli's own timer cancels the run; the search needs the same moment to share it among its lanes.
      const ms = deadlineOf(entry.args, entry.env)
      const deadline = ms === undefined ? {} : { deadline: { endsAt: Date.now() + ms, ms } }
      const lifting = createProgram({ signal: entry.signal, ...deadline })
      programs.set(entry, lifting)
      const { group, rest: args } = await liftGroup(lifting, entry.args, entry.env)
      const program = group === undefined ? lifting : createProgram({ signal: entry.signal, group, ...deadline })
      programs.set(entry, program)
      // `wcat jobs status` says it in full; everywhere else one line, until a timer run passes again.
      if (args[0] !== "jobs") {
        const notice = autoNotice(entry.env)
        if (notice) processStreams.diagnostic(notice)
      }
      const { updateNotice } = await import("../update.js")
      const notice = updateNotice(args)
      program.hook("preAction", (_root, command) => entry.atStart(command))
      failure.throwParseFailures(program)
      refuseJoinedPath(program, args)
      await program.parseAsync(args, { from: "user" })
      // After the command, so a broken systemctl never stands between the owner and the answer.
      await followInstall(entry.env).catch(() => undefined)
      const line = await notice
      if (line && !process.exitCode) processStreams.diagnostic(line)
      return undefined
    },
    fail: (thrown, entry) => {
      const error = withTimeoutHint(thrown, entry.args)
      if (failure)
        return failure.reportFailure(error, {
          args: entry.args,
          program: programs.get(entry),
          streams: processStreams,
          tty: entry.tty,
        })
      // Before run loaded failure.js: the SQLite swap, or the import itself.
      const object = errorObjectOf(error)
      processStreams.diagnostic(
        renderError(object, { cli: APP.command, interactive: interactiveOf(entry.args, entry.tty) }),
      )
      return exitCodeOfError(object)
    },
  }
}
