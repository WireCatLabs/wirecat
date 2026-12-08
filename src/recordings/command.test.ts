import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { openStore, type Ran, RECORDING_RULE_LIMITS, raiseLimitCommand, type ServerSystem } from "@wirecat/cli-core"
import { expect, it } from "vitest"
import { createProgram } from "../program.js"

const RULE = {
  sources: [{ tool: "beeline", profile: "work" }],
  steps: [{ id: "summary", prompt: "call-summary", output: "note" }],
  deliver: [{ to: "wirecat" }],
}

const fixture = async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-recordings-"))
  const streams = captureStreams()
  const env = {
    ...process.env,
    AI_AGENT: "",
    CLAUDECODE: "",
    MESSAGING_STORE: join(root, "store.db"),
    WCAT_STATE_DIR: join(root, "state"),
    XDG_CONFIG_HOME: join(root, "xdg-config"),
  }
  const store = await openStore({ env })
  await store.accounts.saveProfile("beeline", "work", { provider: "beeline", account: "acme-test-pbx" })
  await store.close()
  // recordings start puts a timer on the machine: never this one's.
  const ran: string[][] = []
  const system: ServerSystem = {
    platform: "linux",
    uid: 501,
    entry: [process.execPath, "/opt/wcat.js"],
    spawn: () => 0,
    pause: async () => {},
    run: async (argv): Promise<Ran> => {
      ran.push(argv)
      return { code: 0, stdout: "", stderr: "" }
    },
  }
  const run = (...args: string[]) =>
    createProgram({ streams, env, system }).exitOverride().parseAsync(args, { from: "user" })
  const last = () => JSON.parse(streams.stdout.at(-1) ?? "{}")
  const file = join(root, "rule.json")
  writeFileSync(file, JSON.stringify(RULE))
  return { root, run, last, file, ran }
}

/** Splits a command line as a shell would for these hints: words, and double-quoted words with spaces. */
const words = (line: string) => [...line.matchAll(/"([^"]*)"|(\S+)/g)].map((match) => match[1] ?? match[2] ?? "")

it("saves a recording rule with the daily limit of 1,000,000 tokens and lists it, as JSON", async () => {
  const { run, last, file } = await fixture()

  await run("recordings", "rules", "create", "sales calls", "--file", file, "--json")
  expect(last().item).toMatchObject({ name: "sales calls", limits: { tokens_per_day: 1_000_000 } })
  await run("recordings", "rules", "list", "--json")
  expect(last().items.map((rule: { name: string }) => rule.name)).toEqual(["sales calls"])
})

it("runs the command a limit error tells the owner to run, exactly as printed", async () => {
  const { run, last, file } = await fixture()
  await run("recordings", "rules", "create", "sales calls", "--file", file)

  for (const field of Object.keys(RECORDING_RULE_LIMITS) as (keyof typeof RECORDING_RULE_LIMITS)[]) {
    const raised = RECORDING_RULE_LIMITS[field] * 2
    const [program, ...args] = words(raiseLimitCommand("wcat", "sales calls", field, raised))
    expect(program).toBe("wcat")
    await run(...args, "--json")
    expect(last().item.limits[field]).toBe(raised)
  }
})

it("renames, switches off, exports and imports a rule with its own prompt, then deletes both", async () => {
  const { root, run, last, file } = await fixture()
  const prompt = join(root, "prompt.liquid")
  writeFileSync(prompt, "Summarise the call with {{ client.name }} in three lines.\n{{ transcript }}")
  await run("templates", "create", "prompt/acme-review", "--file", prompt, "--locale", "en", "--json")
  writeFileSync(file, JSON.stringify({ ...RULE, steps: [{ id: "review", prompt: "acme-review", output: "note" }] }))

  await run("recordings", "rules", "create", "sales calls", "--file", file, "--status", "disabled", "--json")
  expect(last().item).toMatchObject({ name: "sales calls", enabled: false })
  await run("recordings", "rules", "update", "sales calls", "--file", file, "--name", "acme calls", "--json")
  await run("recordings", "rules", "update", "acme calls", "--status", "enabled", "--json")
  expect(last().item).toMatchObject({ name: "acme calls", enabled: true })

  const exported = join(root, "acme-calls.json")
  await run("recordings", "rules", "export", "acme calls", "--output", exported, "--json")
  expect(JSON.parse(readFileSync(exported, "utf8")).prompts).toHaveProperty("acme-review")
  await run("recordings", "rules", "export", "acme calls", "--json")

  await run("recordings", "rules", "import", exported, "--name", "acme calls copy", "--json")
  expect(last().item).toMatchObject({ name: "acme calls copy" })
  for (const name of ["acme calls", "acme calls copy"]) await run("recordings", "rules", "delete", name, "--json")
  await run("templates", "delete", "prompt/acme-review", "--json")
  await run("recordings", "rules", "list", "--json")
  expect(last().items).toEqual([])
})

it("shows that processing is off, tests a rule, and has an empty run log, as JSON", async () => {
  const { run, last, file } = await fixture()
  await run("recordings", "rules", "create", "sales calls", "--file", file)

  await run("recordings", "status", "--json")
  expect(last().item).toMatchObject({ on: false, rules: [{ rule: "sales calls", waiting: 0, tokens_today: 0 }] })
  await run("recordings", "rules", "test", "sales calls", "--json")
  expect(last().item).toMatchObject({ rule: "sales calls", recordings: [], tokens: 0 })
  await run("recordings", "rules", "test", "sales calls", "--account", "b24/work", "--json")
  expect(last().item).toMatchObject({ rule: "sales calls", recordings: [] })
  await expect(run("recordings", "rules", "test", "sales calls", "--account", "b24")).rejects.toMatchObject({
    details: { reason: "recordings.rule-invalid" },
  })
  await run("recordings", "rules", "run", "sales calls", "--json")
  expect(last().items).toEqual([expect.objectContaining({ rule: "sales calls", done: [], stopped: null })])
  await run("recordings", "list", "--json")
  expect(last().items).toEqual([])
})

it("refuses a rule change under WCAT_READ_ONLY", async () => {
  const { file } = await fixture()
  const streams = captureStreams()
  const env = { ...process.env, MESSAGING_STORE: join(mkdtempSync(join(tmpdir(), "wcat-ro-")), "s.db") }
  await expect(
    createProgram({ streams, env: { ...env, WCAT_READ_ONLY: "1" } })
      .exitOverride()
      .parseAsync(["recordings", "rules", "create", "x", "--file", file], { from: "user" }),
  ).rejects.toMatchObject({ code: "permission_error" })
})

it("starts and stops processing on a timer, runs a rule over a period, and names a recording or proposal it lacks", async () => {
  const { root, run, last, file, ran } = await fixture()
  await run("recordings", "rules", "create", "sales calls", "--file", file)

  await run("recordings", "start", "--json")
  expect(last().item).toMatchObject({ on: true, every_minutes: 15 })
  expect(ran.flat().join(" ")).toContain("recordings")
  await run("recordings", "stop", "--json")
  expect(last().item).toMatchObject({ on: false })
  await run("recordings", "start")
  await run("recordings", "stop")

  await run("recordings", "rules", "test", "sales calls", "--since", "30d", "--yes", "--json")
  expect(last().item).toMatchObject({ rule: "sales calls", recordings: [] })
  await run("recordings", "rules", "run", "sales calls", "--since", "30d", "--replace", "--yes", "--json")
  expect(last().items).toEqual([expect.objectContaining({ rule: "sales calls", done: [] })])
  await run("recordings", "list", "--limit", "5", "--json")
  expect(last().items).toEqual([])

  const absent = "meeting:1/42"
  for (const args of [
    ["rules", "test", "sales calls", "--meeting", absent, "--draft"],
    ["rules", "run", "sales calls", "--meeting", absent],
    ["retry", absent],
    ["retry", absent, "--json"],
    ["update", absent, "sales calls", "summary", "--file", file],
    ["update", absent, "sales calls", "summary", "--file", file, "--json"],
  ])
    await expect(run("recordings", ...args)).rejects.toMatchObject({ message: expect.stringContaining(absent) })

  const answer = join(root, "answer.txt")
  writeFileSync(answer, "a synthetic summary")
  for (const args of [
    ["confirm", "99"],
    ["confirm", "99", "--file", answer, "--json"],
    ["reject", "99"],
    ["reject", "99", "--json"],
  ])
    await expect(run("recordings", ...args)).rejects.toMatchObject({
      details: { reason: "recordings.outcome-not-found" },
    })
})

it("takes every owner action from WireCat Desktop with --from-app, and pages the run log", async () => {
  const { root, run, last, file } = await fixture()
  const desktop = (...args: string[]) => run("recordings", ...args, "--from-app", "--json")

  await desktop("rules", "create", "sales calls", "--file", file)
  await desktop("rules", "update", "sales calls", "--status", "disabled")
  expect(last().item).toMatchObject({ name: "sales calls", enabled: false })
  const exported = join(root, "sales-calls.json")
  await run("recordings", "rules", "export", "sales calls", "--output", exported)
  await desktop("rules", "import", exported, "--name", "copy")
  await desktop("rules", "delete", "copy")
  await desktop("rules", "test", "sales calls")
  await desktop("rules", "run", "sales calls")
  await desktop("start")
  expect(last().item).toMatchObject({ on: true })
  await desktop("stop")
  expect(last().item).toMatchObject({ on: false })

  await expect(desktop("retry", "meeting:1/42")).rejects.toMatchObject({
    message: expect.stringContaining("meeting:1/42"),
  })
  for (const action of ["confirm", "reject"])
    await expect(desktop(action, "99")).rejects.toMatchObject({ details: { reason: "recordings.outcome-not-found" } })

  await run("recordings", "list", "--limit", "2", "--page", "2", "--json")
  expect(last()).toMatchObject({ items: [], page: { mode: "page", limit: 2, has_more: false } })
})
