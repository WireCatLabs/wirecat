import { mkdtempSync, readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { afterEach, beforeEach, expect, it } from "vitest"
import { createProgram } from "./program.js"

let env: NodeJS.ProcessEnv
let shared: string

const wcat = async (args: string[], { terminal = true, extra = {} } = {}) => {
  const streams = captureStreams()
  await createProgram({ streams, env: { ...env, ...extra }, terminal: { present: terminal } })
    .exitOverride()
    .parseAsync(args, { from: "user" })
  return { stdout: streams.stdout.join(""), stderr: streams.stderr.join("") }
}

const json = async (args: string[], options?: Parameters<typeof wcat>[1]) =>
  JSON.parse((await wcat([...args, "--json"], options)).stdout)

const refusal = (args: string[], options?: Parameters<typeof wcat>[1]) =>
  wcat(args, options).then(
    () => undefined,
    (error: unknown) => error,
  )

const switches = () => JSON.parse(readFileSync(join(shared, "config.json"), "utf8")).setup

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), "wcat-writes-"))
  shared = join(dir, "wirecat")
  env = {
    ...process.env,
    HOME: dir,
    WCAT_CONFIG_DIR: join(dir, "config"),
    WCAT_STATE_DIR: join(dir, "state"),
    MESSAGING_STORE: join(dir, "messages.db"),
    WIRECAT_CONFIG_DIR: shared,
    WIRECAT_STATE_DIR: join(dir, "wirecat-state"),
  }
  for (const name of ["WCAT_READ_ONLY", "WIRECAT_CALLER", "AI_AGENT", "CLAUDECODE"]) delete env[name]
})

afterEach(() => {
  process.exitCode = 0
})

it("**wcat config set writes off** stops wcat's changes, names the switch that turns them on, and reads still run", async () => {
  expect((await json(["config", "set", "writes", "off"])).item).toMatchObject({ setting: "writes", value: "off" })
  expect(switches()).toMatchObject({ writes_off: ["wcat"] })

  expect(await refusal(["tags", "add", "follow-up", "--note", "note:12"])).toMatchObject({
    code: "permission_error",
    message: expect.stringContaining("WireCat writes are off for wcat"),
    details: { reason: "permission.ceiling", setting: "writes" },
  })
  expect(((await refusal(["tags", "add", "follow-up", "--note", "note:12"])) as Error).message).toContain(
    "`wcat config set writes on`",
  )
  await expect(wcat(["tags", "list", "--json"])).resolves.toBeDefined()

  expect((await json(["config", "show"])).item.store_settings).toEqual([
    expect.objectContaining({ setting: "writes", value: "off", scope: "shared" }),
    expect.objectContaining({ setting: "writes.all", value: "on", from: "default" }),
  ])
})

it("the owner at a terminal turns **writes.all** back on from wcat, though wcat's own changes were off", async () => {
  await json(["config", "set", "writes.all", "off"])
  expect(await refusal(["tags", "add", "follow-up", "--note", "note:12"])).toMatchObject({
    message: expect.stringContaining("WireCat writes are off for every tool"),
    details: { reason: "permission.ceiling", setting: "writes.all" },
  })

  expect((await json(["config", "set", "writes.all", "on"])).item).toMatchObject({ value: "on" })
  await json(["config", "set", "writes", "off"])
  expect((await json(["config", "unset", "writes"])).item).toMatchObject({ setting: "writes", value: "on" })
  expect(switches()).toMatchObject({ permissions: "allow", writes_off: [] })
})

it("only the owner turns writes on: an agent or a script without a terminal is refused, Desktop is not", async () => {
  await json(["config", "set", "writes", "off"])

  for (const options of [{ extra: { AI_AGENT: "claude-code" } }, { terminal: false }])
    expect(await refusal(["config", "set", "writes", "on", "--json"], options)).toMatchObject({
      code: "permission_error",
      details: { reason: "permission.owner-only" },
    })
  expect(switches()).toMatchObject({ writes_off: ["wcat"] })

  const desktop = { terminal: false, extra: { WIRECAT_CALLER: "desktop" } }
  expect((await json(["config", "set", "writes", "on"], desktop)).item).toMatchObject({ value: "on" })
})

it("refuses a setting other than the two switches, and names the file to edit instead", async () => {
  expect(await refusal(["config", "set", "update_check", "false"])).toMatchObject({
    code: "validation_error",
    message: expect.stringContaining("wcat config set takes writes or writes.all"),
  })
})

it("**wcat doctor** shows both switches, in JSON and in the text a person reads", async () => {
  await json(["config", "set", "writes", "off"])
  expect((await json(["doctor"])).item.writes).toEqual({
    on: false,
    all: "on",
    tool: "off",
    fix: "wcat config set writes on",
  })

  const was = process.stdout.isTTY
  process.stdout.isTTY = true
  try {
    const { stdout, stderr } = await wcat(["doctor"])
    expect(stdout).toContain("writes     off for wcat, on for every tool")
    expect(stderr).toContain("to turn them on: wcat config set writes on")
  } finally {
    process.stdout.isTTY = was
  }
})
