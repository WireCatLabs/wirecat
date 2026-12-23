import { execFile } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { CliError, resolvePaths, type Streams } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import {
  alertOnFailure,
  failingNotice,
  globalRoots,
  isGlobalInstall,
  type LastRun,
  LOCAL_READ,
  LOCAL_WRITE,
  programEntry,
  recordRun,
  stablePackagePath,
  stablePaths,
  stableSearchPath,
  startsScript,
  unitCredentialStorage,
} from "@wirecat/cli-core"
import { type Command, InvalidArgumentError } from "commander"
import { answers, itemAnswer, shownTime } from "../answer.js"
import { type Config, loadConfig, updateConfig } from "../config.js"

export const DEFAULT_EVERY = "5m"
export const UNIT = "wcat-import"

const lastRunPath = (env: NodeJS.ProcessEnv): string =>
  join(resolvePaths({ appName: "wcat", prefix: "WCAT", env }).state, "auto", "last.json")

export const lastAutoRun = (env: NodeJS.ProcessEnv): LastRun | undefined => {
  try {
    return JSON.parse(readFileSync(lastRunPath(env), "utf8")) as LastRun
  } catch {
    return undefined
  }
}

/**
 * Timer runs in a row that left a step for later on a busy store; 6 runs is 30 minutes at the default interval. One
 * long write of another tool spans a few runs and is a normal state, so those pass; a holder stuck for longer fails.
 */
export const DEFERRALS_BEFORE_FAILING = 6

const deferredPath = (env: NodeJS.ProcessEnv): string => join(dirname(lastRunPath(env)), "deferred.json")

/** Counts this timer run's deferral, or ends the count when it deferred nothing; answers the runs in a row. */
export const countDeferral = (env: NodeJS.ProcessEnv, deferred: boolean): number => {
  if (env.WCAT_AUTO !== "1") return 0
  const path = deferredPath(env)
  if (!deferred) {
    rmSync(path, { force: true })
    return 0
  }
  let runs = 0
  try {
    runs = Number((JSON.parse(readFileSync(path, "utf8")) as { runs?: unknown }).runs) || 0
  } catch {}
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${JSON.stringify({ runs: runs + 1 })}\n`)
  return runs + 1
}

/** Only the timer's own runs count: a sync started by hand is watched by whoever started it. */
export const recordAutoRun = (env: NodeJS.ProcessEnv, at: number, reason: string | undefined): void => {
  if (env.WCAT_AUTO !== "1") return
  recordRun(lastRunPath(env), {
    at: new Date(at).toISOString(),
    exitCode: reason === undefined ? 0 : 1,
    output: `journalctl --user -u ${UNIT}.service`,
    ...(reason === undefined ? {} : { reason }),
  })
}

export const autoNotice = (env: NodeJS.ProcessEnv): string | undefined =>
  env.WCAT_AUTO === "1"
    ? undefined
    : failingNotice("wcat", [{ job: "sync", last: lastAutoRun(env) }], "wcat jobs status")

/** `5m`, `90s`, `1h` → systemd's `5min`, `90s`, `1h`; under a minute is refused. */
export const interval = (value: string): string => {
  const match = /^(\d+)(s|m|h)$/.exec(value.trim())
  const seconds = match === null ? 0 : Number(match[1]) * { s: 1, m: 60, h: 3600 }[match[2] as "s" | "m" | "h"]
  if (seconds < 60) throw new InvalidArgumentError("an interval of a minute or more, like 5m, 90s or 1h")
  return value.trim()
}

const systemdSpan = (every: string): string => every.replace(/m$/, "min")

export const unitDir = (env: NodeJS.ProcessEnv): string =>
  join(env.XDG_CONFIG_HOME ?? join(env.HOME ?? homedir(), ".config"), "systemd", "user")

const quote = (arg: string): string => `"${arg.replace(/(["\\])/g, "\\$1")}"`

const wcatBin = (): string => resolve(dirname(fileURLToPath(import.meta.url)), "../bin/wcat-wirecat.js")

/**
 * The variables that move wcat's folders and the store, and where sign-ins are kept; the timer runs with the ones set
 * at `wcat jobs start`. A keyring-only computer's timer would otherwise fall back to the file.
 */
export const PLACE_VARIABLES = [
  "WCAT_CONFIG_DIR",
  "WCAT_STATE_DIR",
  "WCAT_CACHE_DIR",
  "MESSAGING_STORE",
  "WIRECAT_STATE_DIR",
  "WIRECAT_CREDENTIAL_STORAGE",
] as const

export const placesOf = (env: NodeJS.ProcessEnv): Record<string, string> => ({
  ...Object.fromEntries(PLACE_VARIABLES.flatMap((name) => (env[name] ? [[name, env[name]]] : []))),
  ...unitCredentialStorage(env),
})

// The installer's link survives a Node or package upgrade; Node and the script are the fallback.
const execStart = (env: NodeJS.ProcessEnv): string =>
  `ExecStart=${[...programEntry(wcatBin(), env), "sync"].map(quote).join(" ")}`

const programOf = (line: string): string[] =>
  [...line.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(([, word]) => word?.replace(/\\(["\\])/g, "$1") ?? "")

const sameFile = (one: string, other: string): boolean => {
  if (one === other) return true
  try {
    return realpathSync(one) === realpathSync(other)
  } catch {
    return false
  }
}

/**
 * The unit's ExecStart line when it already runs the same files as `wanted`: a stable link and the versioned folder
 * it leads to are one program, and rewriting one into the other on every command undid the owner's own unit. So are an
 * installer's link and the Node and script it starts: callers with and without that link on PATH would otherwise
 * rewrite the unit back and forth. A line that names a versioned folder is not kept: the next upgrade deletes it.
 */
export const keptExecStart = (unit: string, wanted: string, home?: string): string | undefined => {
  const line = /^ExecStart=.*$/m.exec(unit)?.[0]
  if (line === undefined) return undefined
  const [current, next] = [programOf(line), programOf(wanted)]
  const stable = stablePaths(home)
  if (current.some((word) => stablePackagePath(word) !== word || stable(word) !== word)) return undefined
  if (current.length === next.length && current.every((word, at) => sameFile(word, next[at] ?? ""))) return line
  const [script, wantedProgram, currentProgram] = [wcatBin(), next.slice(0, -1), current.slice(0, -1)]
  return current.at(-1) === next.at(-1) && startsScript(currentProgram, script) && startsScript(wantedProgram, script)
    ? line
    : undefined
}

const unitStarts = (servicePath: string, script: string): boolean => {
  if (script === "" || !existsSync(servicePath)) return false
  const line = /^ExecStart=.*$/m.exec(readFileSync(servicePath, "utf8"))?.[0]
  if (line === undefined) return false
  const words = programOf(line)
  return words.includes(script) || startsScript(words, script)
}

const withKeptExecStart = (current: string, wanted: string, home?: string): string => {
  const line = /^ExecStart=.*$/m.exec(wanted)?.[0] ?? ""
  const kept = keptExecStart(current, line, home)
  return kept === undefined ? wanted : wanted.replace(line, () => kept)
}

export const serviceUnit = (env: NodeJS.ProcessEnv, places: Record<string, string> = {}): string =>
  [
    "[Unit]",
    "Description=wcat: sync notes into the shared store and embed stored mail",
    ...alertOnFailure(unitDir(env)),
    "",
    "[Service]",
    "Type=oneshot",
    execStart(env),
    // The programs wcat calls are found on the PATH wcat was set up with.
    `Environment=${[
      `PATH=${stableSearchPath(env.PATH ?? "", env.HOME)}`,
      ...Object.entries(places).map(([name, value]) => `${name}=${value}`),
    ]
      .map(quote)
      .join(" ")} WCAT_AUTO=1`,
    "Nice=10",
    "",
  ].join("\n")

export const timerUnit = (every: string): string =>
  [
    "[Unit]",
    `Description=wcat: sync notes and embed stored mail every ${every}`,
    "",
    "[Timer]",
    "OnActiveSec=1min",
    // From when a sync ends: counted from its start, a sync longer than the interval left no next run.
    `OnUnitInactiveSec=${systemdSpan(every)}`,
    "AccuracySec=30s",
    "",
    "[Install]",
    "WantedBy=timers.target",
    "",
  ].join("\n")

const systemctl =
  (env: NodeJS.ProcessEnv) =>
  (...args: string[]): Promise<string> =>
    new Promise((done, fail) =>
      execFile(
        env.WCAT_SYSTEMCTL ?? "systemctl",
        ["--user", ...args],
        { env, windowsHide: true },
        (error, stdout, stderr) =>
          error === null
            ? done(stdout)
            : fail(
                new CliError("provider_error", `systemctl ${args.join(" ")}: ${stderr.trim() || error.message}`, {
                  reason: "auto.systemctl-failed",
                }),
              ),
      ),
    )

export interface AutoState {
  enabled: boolean
  every: string
  places: Record<string, string>
}

export const autoState = (config: Config): AutoState => ({
  enabled: config.auto?.enabled ?? false,
  every: config.auto?.every ?? DEFAULT_EVERY,
  places: config.auto?.places ?? {},
})

/** Writes the units that differ from the state; answers the paths it wrote. */
const writeUnits = (env: NodeJS.ProcessEnv, state: AutoState, unit: string, path: string | undefined): string[] => {
  const dir = unitDir(env)
  const servicePath = join(dir, `${unit}.service`)
  const service = serviceUnit({ ...env, PATH: path }, state.places)
  const wanted = {
    [servicePath]: existsSync(servicePath)
      ? withKeptExecStart(readFileSync(servicePath, "utf8"), service, env.HOME)
      : service,
    [join(dir, `${unit}.timer`)]: timerUnit(state.every),
  }
  const stale = Object.entries(wanted).filter(
    ([path, text]) => !existsSync(path) || readFileSync(path, "utf8") !== text,
  )
  if (stale.length > 0) mkdirSync(dir, { recursive: true })
  for (const [path, text] of stale) writeFileSync(path, text)
  return stale.map(([path]) => path)
}

/**
 * Starts the timer whatever the unit files say: they may match while the timer never started or was stopped by hand.
 * The restart loads a new interval into a timer that already runs. Throws unless systemd says the timer is active.
 */
export const startAuto = async (env: NodeJS.ProcessEnv, state: AutoState): Promise<void> => {
  const run = systemctl(env)
  writeUnits(env, state, UNIT, env.PATH)
  await run("daemon-reload")
  await run("enable", "--now", `${UNIT}.timer`)
  await run("restart", `${UNIT}.timer`)
  await run("is-active", `${UNIT}.timer`)
}

/**
 * Makes the timer match the config: on with its interval, or gone. The config is the one source, so a
 * hand edit of `auto` takes effect at the next timer run, which calls this first.
 *
 * A timer run from a checkout, worktree or project install must not repoint or remove the owner's units, so it
 * answers `"not-global"` and leaves them. The program the unit already starts passes too: a global prefix set only in
 * `.npmrc` is not among the roots the timer's environment shows.
 */
export const applyAuto = async (
  env: NodeJS.ProcessEnv,
  state: AutoState,
  unit = UNIT,
  path = env.PATH,
  scriptPath?: string,
  roots = globalRoots(env),
): Promise<"not-global" | undefined> => {
  const dir = unitDir(env)
  const timerPath = join(dir, `${unit}.timer`)
  const servicePath = join(dir, `${unit}.service`)
  if (env.WCAT_AUTO === "1") {
    const script = scriptPath ?? runningScript()
    if (!isGlobalInstall(script, roots) && !unitStarts(servicePath, script)) return "not-global"
  }
  const run = systemctl(env)
  if (!state.enabled) {
    if (!existsSync(timerPath) && !existsSync(servicePath)) return
    // The files stay when this fails, so the next stop or timer run tries again.
    if (existsSync(timerPath)) await run("disable", "--now", `${unit}.timer`)
    rmSync(timerPath, { force: true })
    rmSync(servicePath, { force: true })
    await run("daemon-reload")
    return
  }
  const written = writeUnits(env, state, unit, path)
  if (written.length === 0) return
  await run("daemon-reload")
  await run("enable", "--now", `${unit}.timer`)
  // A timer already running keeps its old interval until restarted.
  if (written.includes(timerPath)) await run("restart", `${unit}.timer`)
}

// From source the file is `.ts` and has no `.js` beside it; an empty path is no global install.
const runningScript = (): string => {
  try {
    return realpathSync(wcatBin())
  } catch {
    return ""
  }
}

/**
 * The timer runs the wcat that last ran here: after `nvm use` and an install under the new Node, the
 * first wcat command points the unit at it, so removing the old Node does not leave the timer broken.
 * Only a global install moves it: a checkout, `npx` or another tool's private install would point it at a
 * folder that goes away.
 *
 * Any command runs this, a read too, from any caller's environment. So it changes the program line only, keeps the
 * PATH the timer was set up with, and never enables, starts or restarts the timer: one stopped by hand stays stopped.
 */
export const followInstall = async (
  env: NodeJS.ProcessEnv,
  scriptPath?: string,
  roots = globalRoots(env),
): Promise<void> => {
  if (env.WCAT_AUTO === "1") return
  if (!isGlobalInstall(scriptPath ?? runningScript(), roots)) return
  if (!autoState(loadConfig(env)).enabled) return
  const servicePath = join(unitDir(env), `${UNIT}.service`)
  if (!existsSync(servicePath)) return
  const current = readFileSync(servicePath, "utf8")
  const wanted = execStart(env)
  if (keptExecStart(current, wanted, env.HOME) !== undefined) return
  const moved = current.replace(/^ExecStart=.*$/m, () => wanted)
  if (moved === current) return
  writeFileSync(servicePath, moved)
  await systemctl(env)("daemon-reload")
}

const failingOf = (last: LastRun | undefined) =>
  last && last.exitCode !== 0
    ? { since: last.failingSince ?? last.at, runs: last.failures ?? 1, reason: last.reason ?? null, log: last.output }
    : null

export const autoCommand = (program: Command, streams: Streams, env: NodeJS.ProcessEnv): void => {
  const run = systemctl(env)
  const { print } = answers(program, streams, env)
  const auto = program.command("jobs").description("run wcat sync on a systemd user timer, set in the config")

  annotate(auto.command("start"), { effects: LOCAL_WRITE })
    .description("sync every --every (default auto.every, else 5m), starting a minute from now")
    .option("--every <duration>", "how often: 5m, 90s, 1h — a minute or more", interval)
    .action(async (options: { every?: string }) => {
      const state = {
        enabled: true,
        every: options.every ?? autoState(loadConfig(env)).every,
        places: placesOf(env),
      }
      await startAuto(env, state)
      updateConfig((current) => ({ ...current, auto: state }), env)
      streams.data(`wcat sync runs every ${state.every}.\n`)
    })

  annotate(auto.command("stop"), { effects: LOCAL_WRITE })
    .description("stop syncing on a timer and remove the timer")
    .action(async () => {
      const config = updateConfig((current) => ({ ...current, auto: { ...current.auto, enabled: false } }), env)
      await applyAuto(env, autoState(config))
      streams.data("wcat sync no longer runs on a timer.\n")
    })

  annotate(auto.command("status"), { effects: LOCAL_READ })
    .description("whether the timer is on, its interval, its next run and how the last one ended")
    .option("--json", "print JSON; --json=id,title keeps only those fields")
    .action(async (options: { json?: boolean }) => {
      const state = autoState(loadConfig(env))
      const show = async (unit: string, properties: string) =>
        Object.fromEntries(
          (await run("show", unit, "--property", properties).catch(() => ""))
            .split("\n")
            .filter(Boolean)
            .map((line) => [line.slice(0, line.indexOf("=")), line.slice(line.indexOf("=") + 1)]),
        )
      const timer = await show(`${UNIT}.timer`, "ActiveState")
      const service = await show(`${UNIT}.service`, "Result")
      // list-timers gives wall-clock times for every kind of timer; `show` leaves them empty for these.
      const listed = JSON.parse(
        (await run("list-timers", `${UNIT}.timer`, "--output=json").catch(() => "[]")) || "[]",
      )[0]
      const when = (micros: unknown) =>
        typeof micros === "number" && micros > 0 ? new Date(micros / 1000).toISOString() : null
      const status = {
        ...state,
        timer: timer.ActiveState ?? "unknown",
        next: when(listed?.next),
        last: when(listed?.last),
        lastResult: service.Result || null,
        failing: failingOf(lastAutoRun(env)),
      }
      print(
        options.json,
        itemAnswer(status),
        `${status.enabled ? `on, every ${status.every}` : "off"} — timer ${status.timer}` +
          (status.next ? `, next ${shownTime(status.next)}` : "") +
          (status.last ? `, last ${shownTime(status.last)} (${status.lastResult ?? "?"})` : "") +
          (status.failing
            ? `\nfailing since ${shownTime(status.failing.since)} (${status.failing.runs} runs)` +
              (status.failing.reason ? `: ${status.failing.reason}` : "") +
              `\nthe full message: ${status.failing.log}`
            : ""),
      )
    })
}
