import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { openStore } from "@wirecat/cli-core"
import { expect, it } from "vitest"
import { createProgram } from "../program.js"

const setUp = async () => {
  const dir = mkdtempSync(join(tmpdir(), "wcat-all-people-"))
  const env: NodeJS.ProcessEnv = { ...process.env, MESSAGING_STORE: join(dir, "s.db"), WCAT_CONFIG_DIR: dir }
  delete env.AI_AGENT
  delete env.CLAUDECODE
  const run = async (...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env, terminal: { present: true } })
      .exitOverride()
      .parseAsync(args, { from: "user" })
    return streams.stdout.join("")
  }
  const importRecords = async (provider: string, account: string, records: unknown[]) => {
    const header = { schema_version: 1, source: { provider, account, batch_id: "b1" } }
    const file = join(dir, `${provider}-${account}.jsonl`)
    writeFileSync(file, [header, ...records].map((line) => JSON.stringify(line)).join("\n"))
    await run("records", "import", file, "--account", `${provider}:${account}`, "--json")
  }
  return { env, run, importRecords }
}

const upsert = (type: string, id: string, fields: object, relations?: object[]) => ({
  key: `${type}-${id}`,
  type,
  external_id: id,
  operation: "upsert",
  fields,
  ...(relations ? { relations } : {}),
})

it("prints a call and an event in search all --compact with their kind and person, as a message has its sender", async () => {
  const f = await setUp()
  await f.importRecords("phone", "pixel", [
    upsert("person", "+34600000002", { name: "Vera Calloway", phone: "+34600000002" }),
    upsert(
      "event",
      "c-1",
      { kind: "call", direction: "in", phone: "+34600000002", started_at: "2026-11-20T10:00:00Z", duration: 300 },
      [{ role: "counterpart", type: "person", external_id: "+34600000002" }],
    ),
  ])
  await f.importRecords("import", "planner", [
    upsert("person", "p-1", { name: "Odile Marsh", email: "odile@example.test" }),
    upsert(
      "event",
      "ev-1",
      { kind: "meeting", title: "Lantern budget review", started_at: "2026-11-27T10:00:00+01:00", duration: 3600 },
      [{ role: "organizer", type: "person", external_id: "p-1" }],
    ),
  ])

  const call = await f.run("search", "all", "incoming call", "--compact")
  expect(call).toMatch(/^event:\d+ · call · .* · Vera Calloway/m)
  const event = await f.run("search", "all", "lantern budget", "--compact")
  expect(event).toMatch(/^event:\d+ · event · .* · Lantern budget review · Odile Marsh/m)
})

it("prints a note's front-matter author and a short note whole on its search all --compact line", async () => {
  const f = await setUp()
  const body = `2026-11-12 · task «Collect the signed acts» · in progress. ${"The acts go to accounting by Friday. ".repeat(20)}Done.`
  const store = await openStore({ env: f.env })
  const folder = await store.notes.addFolder({ name: "vault" })
  await store.notes.saveFileNote({
    folderId: folder.id,
    path: "Records/acts.md",
    title: "acts",
    text: `---\nauthor: Rhea Talbot\n---\n${body}`,
    frontMatter: { author: "Rhea Talbot" },
  })
  await store.close()
  const line = await f.run("search", "all", "signed acts accounting", "--compact")
  expect(line).toMatch(/^document:\d+ · note · .* · acts · Rhea Talbot · 2026-11-12 · task «Collect the signed acts»/m)
  expect(line).toContain("by Friday. Done.")
})
