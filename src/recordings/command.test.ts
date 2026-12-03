import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { openStore, RECORDING_RULE_LIMITS, raiseLimitCommand } from "@wirecat/cli-core"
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
  const env = { ...process.env, MESSAGING_STORE: join(root, "store.db"), WCAT_STATE_DIR: join(root, "state") }
  const store = await openStore({ env })
  await store.accounts.saveProfile("beeline", "work", { provider: "beeline", account: "acme-test-pbx" })
  await store.close()
  const run = (...args: string[]) => createProgram({ streams, env }).exitOverride().parseAsync(args, { from: "user" })
  const last = () => JSON.parse(streams.stdout.at(-1) ?? "{}")
  const file = join(root, "rule.json")
  writeFileSync(file, JSON.stringify(RULE))
  return { run, last, file }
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
