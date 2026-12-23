import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, dirname, join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { captureStreams } from "@wirecat/cli-base"
import { beforeEach, describe, expect, it } from "vitest"
import { answerOf } from "../../test/answer.js"
import { loadConfig, updateConfig } from "../config.js"
import { createProgram } from "../program.js"
import { applyAuto, autoNotice, autoState, followInstall, keptExecStart } from "./auto.js"

const GLOBAL_WCAT = "/usr/lib/node_modules/@wirecat/wirecat/dist/bin/wcat-wirecat.js"

let env: NodeJS.ProcessEnv
let dir: string

const units = () => join(dir, "xdg", "systemd", "user")
const calls = () => (existsSync(join(dir, "systemctl.log")) ? readFileSync(join(dir, "systemctl.log"), "utf8") : "")

const run = async (...args: string[]) => {
  const streams = captureStreams()
  await createProgram({ streams, env }).exitOverride().parseAsync(args, { from: "user" })
  return streams.stdout.join("")
}

const FAKE_FILES = join(import.meta.dirname, "..", "..", "test", "fake-files")

/** `wcat-files` on PATH, answering `sync --json` with these folders and failures. */
const withFiles = (item: Record<string, unknown>) => {
  env = {
    ...env,
    PATH: `${FAKE_FILES}${delimiter}${env.PATH ?? ""}`,
    WCAT_FAKE_FILES: JSON.stringify({ notes: [], failed: [], ...item }),
    WCAT_FAKE_FILES_LOG: join(dir, "files.log"),
  }
}

const unbound = (path: string) => ({
  source: `notes ${path}`,
  code: "configuration_error",
  reasonId: "folder.unbound",
  reason: `${path} has no folder id — files folders add ${path}`,
})

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "auto-"))
  env = {
    ...process.env,
    HOME: dir,
    XDG_CONFIG_HOME: join(dir, "xdg"),
    WCAT_CONFIG_DIR: join(dir, "config"),
    WCAT_STATE_DIR: join(dir, "state"),
    MESSAGING_STORE: join(dir, "messages.db"),
    WCAT_SYSTEMCTL_LOG: join(dir, "systemctl.log"),
  }
})

describe("wcat auto", () => {
  it("installs a timer with the interval asked for, and remembers it in the config", async () => {
    await run("jobs", "start", "--every", "2m")

    expect(readFileSync(join(units(), "wcat-import.timer"), "utf8")).toContain("OnUnitInactiveSec=2min")
    expect(readFileSync(join(units(), "wcat-import.service"), "utf8")).toMatch(
      /ExecStart=".*" ".*wcat-wirecat\.js" "sync"/,
    )
    expect(calls()).toContain("--user enable --now wcat-import.timer")
    expect(loadConfig(env).auto).toMatchObject({ enabled: true, every: "2m" })
  })

  it("carries WIRECAT_CREDENTIAL_STORAGE into the unit: a keyring-only computer's timer must not fall back to the file", async () => {
    env.WIRECAT_CREDENTIAL_STORAGE = "keyring"

    await run("jobs", "start")

    expect(readFileSync(join(units(), "wcat-import.service"), "utf8")).toContain('"WIRECAT_CREDENTIAL_STORAGE=keyring"')
    expect(loadConfig(env).auto?.places).toMatchObject({ WIRECAT_CREDENTIAL_STORAGE: "keyring" })
  })

  it("leaves a timer that already matches the config alone on a timer run", async () => {
    await run("jobs", "start")
    writeFileSync(join(dir, "systemctl.log"), "")

    await applyAuto({ ...env, WCAT_AUTO: "1" }, autoState(loadConfig(env)), undefined, undefined, GLOBAL_WCAT)

    expect(calls()).toBe("")
  })

  const active = () => {
    const file = join(dir, "systemctl.log.active")
    return existsSync(file) && readFileSync(file, "utf8").includes("wcat-import.timer")
  }

  it.each(["daemon-reload", "enable", "restart", "is-active"])(
    "**says the timer runs only when it does**: a start whose %s failed is an error, and the next one starts it",
    async (verb) => {
      env.WCAT_SYSTEMCTL_FAIL = verb
      for (const _ of [1, 2])
        await expect(run("jobs", "start")).rejects.toMatchObject({ details: { reason: "auto.systemctl-failed" } })
      expect(loadConfig(env).auto?.enabled ?? false).toBe(false)

      delete env.WCAT_SYSTEMCTL_FAIL
      expect(await run("jobs", "start")).toContain("runs every 5m")
      expect(active()).toBe(true)
      expect(loadConfig(env).auto?.enabled).toBe(true)
    },
  )

  it("starts a timer the owner stopped by hand", async () => {
    await run("jobs", "start")
    writeFileSync(join(dir, "systemctl.log.active"), "")

    await run("jobs", "start")

    expect(active()).toBe(true)
  })

  it("says that stopping the timer failed, and stops it on the next try", async () => {
    await run("jobs", "start")
    env.WCAT_SYSTEMCTL_FAIL = "disable"
    await expect(run("jobs", "stop")).rejects.toMatchObject({ details: { reason: "auto.systemctl-failed" } })
    expect(active()).toBe(true)

    delete env.WCAT_SYSTEMCTL_FAIL
    await run("jobs", "stop")
    expect(active()).toBe(false)
    expect(existsSync(join(units(), "wcat-import.timer"))).toBe(false)
  })

  it("refuses an interval under a minute", async () => {
    await expect(run("jobs", "start", "--every", "30s")).rejects.toThrow()
  })

  it("removes the timer when turned off", async () => {
    await run("jobs", "start")

    await run("jobs", "stop")

    expect(existsSync(join(units(), "wcat-import.timer"))).toBe(false)
    expect(calls()).toContain("--user disable --now wcat-import.timer")
    expect(loadConfig(env).auto?.enabled).toBe(false)
  })

  it("follows a hand edit of the config at the next timer run of a global install", async () => {
    await run("jobs", "start", "--every", "5m")
    updateConfig((config) => ({ ...config, auto: { enabled: true, every: "15m" } }), env)

    await run("sync")
    expect(readFileSync(join(units(), "wcat-import.timer"), "utf8")).toContain("OnUnitInactiveSec=5min")

    const timerRun = { ...env, WCAT_AUTO: "1" }
    await applyAuto(timerRun, autoState(loadConfig(env)), undefined, undefined, GLOBAL_WCAT)
    expect(readFileSync(join(units(), "wcat-import.timer"), "utf8")).toContain("OnUnitInactiveSec=15min")

    updateConfig((config) => ({ ...config, auto: { enabled: false } }), env)
    await applyAuto(timerRun, autoState(loadConfig(env)), undefined, undefined, GLOBAL_WCAT)
    expect(existsSync(join(units(), "wcat-import.timer"))).toBe(false)
  })

  it("leaves the timer as it is on a timer run of a build in a worktree, and says so once", async () => {
    await run("jobs", "start", "--every", "5m")
    const service = join(units(), "wcat-import.service")
    const timer = join(units(), "wcat-import.timer")
    const installed = readFileSync(service, "utf8").replace(
      /ExecStart=.*/,
      `ExecStart="/usr/bin/node" "${GLOBAL_WCAT}" "sync"`,
    )
    writeFileSync(service, installed)
    const timerText = readFileSync(timer, "utf8")
    updateConfig((config) => ({ ...config, auto: { enabled: true, every: "15m" } }), env)
    writeFileSync(join(dir, "systemctl.log"), "")
    const streams = captureStreams()

    await createProgram({ streams, env: { ...env, WCAT_AUTO: "1" } })
      .exitOverride()
      .parseAsync(["sync"], { from: "user" })
    process.exitCode = 0

    expect(readFileSync(service, "utf8")).toBe(installed)
    expect(readFileSync(timer, "utf8")).toBe(timerText)
    expect(calls()).toBe("")
    expect(streams.stderr.join("").match(/left the wcat-import timer as it is/g)).toHaveLength(1)

    const timerRun = { ...env, WCAT_AUTO: "1" }
    for (const script of [
      "/home/someone/wirecat-wt-fix/dist/bin/wcat-wirecat.js",
      "/home/someone/project/node_modules/@wirecat/wirecat/dist/bin/wcat-wirecat.js",
    ]) {
      expect(await applyAuto(timerRun, { enabled: false, every: "5m", places: {} }, undefined, undefined, script)).toBe(
        "not-global",
      )
    }
    updateConfig((config) => ({ ...config, auto: { enabled: false } }), env)
    env = timerRun
    expect(await run("sync")).toBe("")
    expect(readFileSync(service, "utf8")).toBe(installed)
    expect(readFileSync(timer, "utf8")).toBe(timerText)
    expect(calls()).toBe("")
  })

  it("follows the config on a timer run of the wcat its unit starts, from a prefix the roots do not name", async () => {
    await run("jobs", "start", "--every", "5m")
    const service = join(units(), "wcat-import.service")
    const script = "/home/someone/.npm-global/lib/node_modules/@wirecat/wirecat/dist/bin/wcat-wirecat.js"
    writeFileSync(
      service,
      readFileSync(service, "utf8").replace(/ExecStart=.*/, `ExecStart="/usr/bin/node" "${script}" "sync"`),
    )
    updateConfig((config) => ({ ...config, auto: { enabled: true, every: "15m" } }), env)

    await applyAuto({ ...env, WCAT_AUTO: "1" }, autoState(loadConfig(env)), undefined, undefined, script, [])

    expect(readFileSync(join(units(), "wcat-import.timer"), "utf8")).toContain("OnUnitInactiveSec=15min")
  })

  it("passes the folders and store wcat was started with to every timer run", async () => {
    await run("jobs", "start")

    const unit = readFileSync(join(units(), "wcat-import.service"), "utf8")
    expect(unit).toContain(`"MESSAGING_STORE=${join(dir, "messages.db")}"`)
    expect(unit).toContain(`"WCAT_CONFIG_DIR=${join(dir, "config")}"`)
    expect(loadConfig(env).auto?.places).toMatchObject({ WCAT_STATE_DIR: join(dir, "state") })
  })

  it("points the timer at the installed wcat that ran last, and never at a checkout", async () => {
    await run("jobs", "start")
    const service = join(units(), "wcat-import.service")
    writeFileSync(
      service,
      readFileSync(service, "utf8").replace(/ExecStart=.*/, 'ExecStart="/gone/node" "/gone/memo.js" "sync"'),
    )

    await followInstall(env, "/home/someone/project/cli-memo/dist/bin/wcat-wirecat.js")
    expect(readFileSync(service, "utf8")).toContain("/gone/node")

    await followInstall({ ...env, WCAT_AUTO: "1" }, "/usr/lib/node_modules/@wirecat/wirecat/dist/bin/wcat-wirecat.js")
    expect(readFileSync(service, "utf8")).toContain("/gone/node")

    await followInstall(env, "/usr/lib/node_modules/@wirecat/wirecat/dist/bin/wcat-wirecat.js")
    expect(readFileSync(service, "utf8")).toContain(process.execPath)
  })

  it("never points the timer at another tool's private install of wcat", async () => {
    await run("jobs", "start")
    const service = join(units(), "wcat-import.service")
    writeFileSync(
      service,
      readFileSync(service, "utf8").replace(/ExecStart=.*/, 'ExecStart="/kept/node" "/kept/memo.js" "sync"'),
    )
    const roots = ["/home/someone/.nvm/versions/node/v24.0.0/lib/node_modules"]

    await followInstall(
      env,
      "/home/someone/docs-tool/.tooling/memo-v1/node_modules/@wirecat/wirecat/dist/bin/wcat-wirecat.js",
      roots,
    )
    expect(readFileSync(service, "utf8")).toContain("/kept/node")

    await followInstall(env, `${roots[0]}/@wirecat/wirecat/dist/bin/wcat-wirecat.js`, roots)
    expect(readFileSync(service, "utf8")).toContain(process.execPath)
  })

  it("never starts, enables or rewrites the PATH of a timer stopped by hand when an install moves", async () => {
    await run("jobs", "start")
    const service = join(units(), "wcat-import.service")
    writeFileSync(
      service,
      readFileSync(service, "utf8")
        .replace(/ExecStart=.*/, 'ExecStart="/gone/node" "/gone/memo.js" "sync"')
        .replace(/PATH=[^"]*/, "PATH=/the/shell/path"),
    )
    writeFileSync(join(dir, "systemctl.log"), "")

    await followInstall(
      { ...env, PATH: `/the/app/path:${env.PATH}` },
      "/usr/lib/node_modules/@wirecat/wirecat/dist/bin/wcat-wirecat.js",
    )

    const unit = readFileSync(service, "utf8")
    expect(unit).toContain(process.execPath)
    expect(unit).toContain("PATH=/the/shell/path")
    expect(calls()).toBe("--user daemon-reload\n")
  })

  it("leaves the timer alone on a read when the install did not move", async () => {
    await run("jobs", "start")
    writeFileSync(join(dir, "systemctl.log"), "")

    await followInstall(
      { ...env, PATH: `/the/app/path:${env.PATH}` },
      "/usr/lib/node_modules/@wirecat/wirecat/dist/bin/wcat-wirecat.js",
    )
    await run("jobs", "status", "--json")

    expect(calls()).not.toMatch(/daemon-reload|enable|start|restart/)
  })

  /** `~/.local/share/wirecat/node` in the test's home, leading to the Node that runs the tests. */
  const stableLink = () => {
    const link = join(dir, ".local", "share", "wirecat", "node")
    mkdirSync(dirname(link), { recursive: true })
    symlinkSync(dirname(dirname(realpathSync(process.execPath))), link)
    return link
  }

  it("names Node by the owner's stable link and alerts on failure when the owner set that up", async () => {
    const link = stableLink()
    mkdirSync(units(), { recursive: true })
    writeFileSync(join(units(), "wirecat-alert@.service"), "[Service]\nType=oneshot\n")
    env = { ...env, PATH: `${dirname(process.execPath)}${delimiter}/usr/bin` }

    await run("jobs", "start")

    const unit = readFileSync(join(units(), "wcat-import.service"), "utf8")
    expect(unit).toContain(`ExecStart="${join(link, "bin", "node")}" `)
    expect(unit).toContain(`"PATH=${join(link, "bin")}${delimiter}/usr/bin"`)
    expect(unit).toContain("OnFailure=wirecat-alert@%n.service")
  })

  it("leaves a unit that runs the same Node by another path, on every command and every timer run", async () => {
    await run("jobs", "start")
    const service = join(units(), "wcat-import.service")
    const link = join(dir, "by-hand-node")
    symlinkSync(dirname(dirname(realpathSync(process.execPath))), link)
    const byHand = readFileSync(service, "utf8").replace(
      `ExecStart="${process.execPath}"`,
      `ExecStart="${join(link, "bin", "node")}"`,
    )
    writeFileSync(service, byHand)
    writeFileSync(join(dir, "systemctl.log"), "")

    await followInstall(env, "/usr/lib/node_modules/@wirecat/wirecat/dist/bin/wcat-wirecat.js")
    expect(calls()).toBe("")
    await run("jobs", "start")

    expect(readFileSync(service, "utf8")).toBe(byHand)
  })

  it("names Node by mise's major link, which `mise upgrade` moves, and moves a unit off the versioned folder", async () => {
    const nodes = join(dir, ".local", "share", "mise", "installs", "node")
    mkdirSync(join(nodes, "24.24.0", "bin"), { recursive: true })
    symlinkSync(process.execPath, join(nodes, "24.24.0", "bin", "node"))
    symlinkSync("24.24.0", join(nodes, "24"))
    const execPath = process.execPath
    process.execPath = join(nodes, "24.24.0", "bin", "node")
    try {
      await run("jobs", "start")
      const service = join(units(), "wcat-import.service")
      const major = `ExecStart="${join(nodes, "24", "bin", "node")}" `
      expect(readFileSync(service, "utf8")).toContain(major)

      writeFileSync(service, readFileSync(service, "utf8").replace(major, `ExecStart="${process.execPath}" `))
      await followInstall(env, GLOBAL_WCAT)

      expect(readFileSync(service, "utf8")).toContain(major)
    } finally {
      process.execPath = execPath
    }
  })

  it("shows whether the timer is on and when it runs next", async () => {
    await run("jobs", "start")

    const status = answerOf(await run("jobs", "status", "--json"))

    expect(status).toMatchObject({
      enabled: true,
      every: "5m",
      timer: "active",
      next: "2026-10-05T22:50:13.053Z",
      last: null,
    })
  })
})

describe("a failing timer run", () => {
  it("is said on every command until a timer run passes, and wcat jobs status shows the streak", async () => {
    updateConfig((config) => ({ ...config, auto: { enabled: true, every: "5m" } }), env)
    withFiles({ failed: [unbound(join(dir, "vault"))] })
    const timerSync = () =>
      createProgram({ streams: captureStreams(), env: { ...env, WCAT_AUTO: "1" } })
        .exitOverride()
        .parseAsync(["sync"], { from: "user" })

    await timerSync()
    await timerSync()
    process.exitCode = 0

    expect(autoNotice({ ...env, WCAT_AUTO: "1" })).toBeUndefined()
    expect(autoNotice(env)).toMatch(
      /^wcat: scheduled sync failing since .* \(2 runs\): notes: configuration_error \(folder\.unbound\) — wcat jobs status$/,
    )
    expect(answerOf(await run("jobs", "status", "--json")).failing).toMatchObject({
      runs: 2,
      reason: "notes: configuration_error (folder.unbound)",
      log: "journalctl --user -u wcat-import.service",
    })

    withFiles({})
    await timerSync()

    expect(autoNotice(env)).toBeUndefined()
    expect(answerOf(await run("jobs", "status", "--json")).failing).toBeNull()
  })

  it("keeps a failing source's reason id, not the title its error names, out of last.json and jobs status", async () => {
    const titled = join(dir, "Synthetic Chat Title")
    const streams = captureStreams()
    updateConfig(() => ({ auto: { enabled: true, every: "5m" } }), env)
    withFiles({ failed: [unbound(titled)] })

    await createProgram({ streams, env: { ...env, WCAT_AUTO: "1" } })
      .exitOverride()
      .parseAsync(["sync"], { from: "user" })
    process.exitCode = 0

    expect(streams.stdout.join("")).toContain("Synthetic Chat Title")
    const last = readFileSync(join(dir, "state", "auto", "last.json"), "utf8")
    const kept = [last, await run("jobs", "status"), await run("jobs", "status", "--json"), autoNotice(env)]
    for (const text of kept) {
      expect(text).toContain("notes: configuration_error (folder.unbound)")
      expect(text).not.toContain("Synthetic")
    }
  })

  it("is not recorded for a sync started by hand", async () => {
    await run("sync")
    process.exitCode = 0

    expect(autoNotice(env)).toBeUndefined()
  })
})

describe("wcat sync", () => {
  it("runs files sync when wcat-files is on PATH, and reports its folders and failures as its own", async () => {
    const failure = unbound(join(dir, "other"))
    withFiles({
      notes: [{ folder: join(dir, "vault"), folder_id: "1", notes: 1, changed: 1, renamed: 0, deleted: 0 }],
      failed: [{ source: failure.source, code: failure.code, reason_id: failure.reasonId, reason: failure.reason }],
      notes_embedded: { chunks: 97, left: true },
    })
    const text = await run("sync")
    process.exitCode = 0
    expect(text).toMatch(/notes .*vault: 1 notes, 1 changed, 0 moved, 0 gone/)
    expect(text).toContain("notes by meaning: 97 chunks embedded, more left — run wcat sync again")
    const answer = JSON.parse(await run("sync", "--json"))
    process.exitCode = 0
    expect(answer.item.notes_embedded).toEqual({ chunks: 97, left: true })
    expect(answer.next).toEqual(expect.arrayContaining([expect.objectContaining({ step: "sync.embed-more" })]))
    expect(text).toMatch(/failed notes .*other: .*has no folder id — files folders add/)
    const unbounded = "sync --json --timeout 86400000ms"
    expect(readFileSync(join(dir, "files.log"), "utf8")).toBe(`${unbounded}\n${unbounded}\n`)
    await run("sync", "--no-embed", "--only", "notes")
    expect(readFileSync(join(dir, "files.log"), "utf8")).toBe(`${unbounded}\n${unbounded}\n${unbounded} --no-embed\n`)
  })

  it("gives files sync the time wcat sync has left, not the files CLI's own default", async () => {
    withFiles({ notes: [{ folder: join(dir, "vault"), folder_id: "1", notes: 1, changed: 1, renamed: 0, deleted: 0 }] })
    env = { ...env, WCAT_FAKE_FILES_WORK_MS: "400", WCAT_FAKE_FILES_DEFAULT_MS: "100" }
    const bounded = answerOf(await run("sync", "--only", "notes", "--timeout", "10m", "--json"))
    const unbounded = answerOf(await run("sync", "--only", "notes", "--json"))
    process.exitCode = 0
    expect(bounded).toMatchObject({ failed: [], notes: [expect.objectContaining({ changed: 1 })] })
    expect(unbounded).toMatchObject({ failed: [], notes: [expect.objectContaining({ changed: 1 })] })
    const given = Number(/--timeout (\d+)ms/.exec(readFileSync(join(dir, "files.log"), "utf8"))?.[1])
    expect(given).toBeGreaterThan(590_000)
    expect(given).toBeLessThanOrEqual(600_000)
  })

  it("syncs mail and people without the files CLI, and names it when --only notes asks for it", async () => {
    expect(answerOf(await run("sync", "--json"))).toMatchObject({ notes: [], failed: [] })
    await expect(run("sync", "--only", "notes")).resolves.toMatch(/failed notes: .*files CLI, which is not installed/)
    process.exitCode = 0
  })

  it("lists wcat sync, and a bare wcat import from an old timer is refused without syncing", async () => {
    const commands = await run("commands", "--json")
    expect(commands).toContain('"path":["sync"]')
    await expect(run("import")).rejects.toThrow()
    expect(existsSync(join(dir, "state", "import.lock"))).toBe(false)
  })

  it("refuses to start while another import holds the lock", async () => {
    mkdirSync(join(dir, "state"), { recursive: true })
    writeFileSync(
      join(dir, "state", "import.lock"),
      JSON.stringify({ pid: process.ppid, startedAt: new Date().toISOString() }),
    )

    await expect(run("sync")).rejects.toMatchObject({ code: "rate_limited", details: { reason: "sync.running" } })
  })

  it("skips a timer run while another sync holds the lock, and exits 0", async () => {
    mkdirSync(join(dir, "state"), { recursive: true })
    writeFileSync(
      join(dir, "state", "import.lock"),
      JSON.stringify({ pid: process.ppid, startedAt: new Date().toISOString() }),
    )
    updateConfig((config) => ({ ...config, auto: { enabled: true, every: "5m" } }), env)
    env = { ...env, WCAT_AUTO: "1" }
    process.exitCode = undefined
    const streams = captureStreams()

    await createProgram({ streams, env }).exitOverride().parseAsync(["sync", "--json"], { from: "user" })

    expect(process.exitCode).toBeUndefined()
    expect(streams.stderr.join("")).toContain(
      `wcat sync skipped: another wcat sync is running (process ${process.ppid})`,
    )
    expect(answerOf(streams.stdout.join(""))).toMatchObject({ skipped: expect.stringContaining("running") })
  })

  it("**keeps what failed before the lock** when a timer run then skips", async () => {
    await run("jobs", "start")
    withFiles({ failed: [unbound("/n")] })
    writeFileSync(
      join(dir, "state", "import.lock"),
      JSON.stringify({ pid: process.ppid, startedAt: new Date().toISOString() }),
    )
    env = { ...env, WCAT_AUTO: "1" }
    process.exitCode = undefined

    const answer = answerOf(await run("sync", "--no-embed", "--json"))

    expect(answer).toMatchObject({ skipped: expect.stringContaining("running"), failed: [{ source: "notes /n" }] })
    expect(process.exitCode).toBe(1)
    process.exitCode = 0
    expect(JSON.parse(readFileSync(join(dir, "state", "auto", "last.json"), "utf8"))).toMatchObject({
      exitCode: 1,
      reason: expect.stringContaining("folder.unbound"),
    })
  })

  it("defers the notes step a timer run's files sync found busy, while a sync by hand still fails on it", async () => {
    updateConfig((config) => ({ ...config, auto: { enabled: true, every: "5m" } }), env)
    const busy = {
      source: "notes by meaning",
      code: "conflict",
      reason_id: "store.busy",
      reason: "another process held the store for longer than this command waits; run it again",
    }
    withFiles({ failed: [busy] })
    process.exitCode = undefined
    const streams = captureStreams()

    await createProgram({ streams, env: { ...env, WCAT_AUTO: "1" } })
      .exitOverride()
      .parseAsync(["sync", "--only", "notes"], { from: "user" })

    expect(process.exitCode).toBeUndefined()
    expect(streams.stdout.join("")).toContain("deferred notes by meaning to the next run: another process held")
    expect(streams.stdout.join("")).not.toContain("failed notes")
    expect(autoNotice(env)).toBeUndefined()

    const timerSync = () =>
      createProgram({ streams: captureStreams(), env: { ...env, WCAT_AUTO: "1" } })
        .exitOverride()
        .parseAsync(["sync", "--only", "notes"], { from: "user" })
    for (let run = 2; run < 6; run++) await timerSync()
    expect(autoNotice(env)).toBeUndefined()
    await timerSync()
    expect(process.exitCode).toBeUndefined()
    expect(autoNotice(env)).toMatch(/failing since .* \(1 run\): notes: conflict \(store\.busy\)/)
    withFiles({})
    await timerSync()
    expect(autoNotice(env)).toBeUndefined()

    withFiles({ failed: [busy] })
    await expect(run("sync", "--only", "notes", "--json")).resolves.toContain('"reason_id":"store.busy"')
    expect(process.exitCode).toBe(1)
    process.exitCode = 0
  })

  // A real lock held past the store's 5 s busy_timeout, as a long tracker sync of another tool holds it: the wait is
  // the store's own and has no seam in the pinned cli-core.
  it("defers a timer run's step while another process holds the store past its wait, and exits 0", async () => {
    updateConfig((config) => ({ ...config, auto: { enabled: true, every: "5m" } }), env)
    await run("sync", "--only", "people")
    process.exitCode = undefined
    const holder = new DatabaseSync(String(env.MESSAGING_STORE))
    const streams = captureStreams()
    holder.exec("BEGIN IMMEDIATE")
    try {
      await createProgram({ streams, env: { ...env, WCAT_AUTO: "1" } })
        .exitOverride()
        .parseAsync(["sync", "--only", "people", "--json"], { from: "user" })
    } finally {
      holder.exec("ROLLBACK")
      holder.close()
    }

    expect(process.exitCode).toBeUndefined()
    const out = streams.stdout.join("")
    expect(out).not.toContain("command.crashed")
    const answer = JSON.parse(out)
    expect(answer.item.failed).toEqual([])
    expect(answer.item.deferred).toEqual([
      expect.objectContaining({ source: "people", reason_id: "store.busy" }),
      expect.objectContaining({ source: "memories follow sources", reason_id: "store.busy" }),
    ])
    expect(answer.meta).toMatchObject({ complete: false, issues: [{ code: "conflict", source: "people" }, {}] })
    expect(autoNotice(env)).toBeUndefined()
  }, 30_000)

  it("defers a timer run whose store is busy as it opens, and still fails it on a files failure", async () => {
    updateConfig((config) => ({ ...config, auto: { enabled: true, every: "5m" } }), env)
    withFiles({ failed: [unbound(join(dir, "vault"))] })
    const holder = new DatabaseSync(String(env.MESSAGING_STORE))
    const streams = captureStreams()
    process.exitCode = undefined
    holder.exec("BEGIN IMMEDIATE")
    try {
      await createProgram({ streams, env: { ...env, WCAT_AUTO: "1" } })
        .exitOverride()
        .parseAsync(["sync", "--json"], { from: "user" })
    } finally {
      holder.exec("ROLLBACK")
      holder.close()
    }

    expect(process.exitCode).toBe(1)
    process.exitCode = 0
    const answer = answerOf(streams.stdout.join(""))
    expect(answer.deferred).toEqual([expect.objectContaining({ source: "store", reason_id: "store.busy" })])
    expect(answer.failed).toEqual([expect.objectContaining({ reason_id: "folder.unbound" })])
    expect(autoNotice(env)).toMatch(/: notes: configuration_error \(folder\.unbound\) — /)
  }, 30_000)
})

describe("the sync unit's program", () => {
  it("keeps a unit that names pnpm's link, and rewrites one that names the versioned folder an upgrade deletes", () => {
    const root = mkdtempSync(join(tmpdir(), "wcat-pnpm-"))
    const versioned = join(root, ".pnpm", "@wirecat+wirecat@1.0.0", "node_modules", "@wirecat", "wirecat")
    mkdirSync(join(versioned, "dist", "bin"), { recursive: true })
    writeFileSync(join(versioned, "dist", "bin", "wcat.js"), "")
    mkdirSync(join(root, "node_modules", "@wirecat"), { recursive: true })
    symlinkSync(versioned, join(root, "node_modules", "@wirecat", "wirecat"))
    const linked = join(root, "node_modules", "@wirecat", "wirecat", "dist", "bin", "wcat.js")
    const line = (script: string) => `ExecStart="${process.execPath}" "${script}" "sync"`
    const wanted = line(linked)

    expect(keptExecStart(`[Service]\n${line(linked)}\n`, wanted)).toBe(line(linked))
    expect(keptExecStart(`[Service]\n${line(join(versioned, "dist", "bin", "wcat.js"))}\n`, wanted)).toBeUndefined()
  })
})
