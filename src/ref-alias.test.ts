import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/client"
import { InMemoryTransport } from "@modelcontextprotocol/server"
import { captureStreams } from "@wirecat/cli-base"
import { expect, it } from "vitest"
import { answerOf } from "../test/answer.js"
import { commandCaller, commandSchema } from "../test/mcp.js"
import { addFolderNotes } from "../test/notes.js"
import { createMemoServer, INSTRUCTIONS } from "./mcp/server.js"
import { createProgram } from "./program.js"
import { REF_ALIASED } from "./ref-alias.js"

const setUp = async () => {
  const dir = mkdtempSync(join(tmpdir(), "wcat-ref-alias-"))
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    MESSAGING_STORE: join(dir, "s.db"),
    WCAT_CONFIG_DIR: join(dir, "config"),
    WCAT_STATE_DIR: join(dir, "state"),
  }
  const run = async (...args: string[]) => {
    const streams = captureStreams()
    process.exitCode = 0
    await createProgram({ streams, env, terminal: { present: true } })
      .exitOverride()
      .parseAsync(args, { from: "user" })
    return streams.stdout.join("")
  }
  return { env, run }
}

const failure = (done: Promise<unknown>) =>
  done.then(
    () => undefined,
    (error: { code?: string; message?: string }) => `${error.code}: ${error.message}`,
  )

it("takes --ref for the reference of every command that names it otherwise, and refuses the two that differ", async () => {
  const { run } = await setUp()
  for (const path of REF_ALIASED) {
    const words = path.split(" ")
    const positional = await failure(run(...words, "nosuch:1", "--json"))
    expect(await failure(run(...words, "--ref", "nosuch:1", "--json")), path).toBe(positional)
    expect(await failure(run(...words, "nosuch:1", "--ref", "nosuch:2")), path).toMatch(/not both/)
    expect(await failure(run(...words)), path).toMatch(/missing required argument/)
  }
})

it("opens a document by --ref, and by ref over MCP, as by its own argument", async () => {
  const { env, run } = await setUp()
  const { notes } = await addFolderNotes(env, { "Shared/brief.md": "Dock budget brief.\n" })
  const ref = notes[0]?.ref as string
  const byName = answerOf(await run("documents", "show", ref, "--json"))
  expect(answerOf(await run("documents", "show", "--ref", ref, "--json"))).toEqual(byName)

  const [server, transport] = InMemoryTransport.createLinkedPair()
  await createMemoServer(env, createProgram).connect(server)
  const client = new Client({ name: "synthetic-agent", version: "1" })
  await client.connect(transport)
  try {
    const call = await commandCaller(client)
    for (const args of [{ document: ref }, { ref }]) {
      const result = await call("documents show", args)
      expect(result.isError, JSON.stringify(result.structuredContent)).not.toBe(true)
      expect(JSON.stringify(result.structuredContent)).toContain("Dock budget brief.")
    }
    // The server's instructions name these arguments; they must be the ones each command takes.
    const named = { show: ["ref", "max_chars"], "messages show": ["message"], "meetings passage": ["reference"] }
    for (const [command, keys] of Object.entries(named)) {
      const schema = JSON.stringify(await commandSchema(client, command))
      for (const key of keys) expect(schema, command).toContain(`"${key}"`)
    }
    expect(INSTRUCTIONS).toContain("meetings passage {reference}")
    expect(JSON.stringify(await commandSchema(client, "documents show"))).toContain('"ref"')
    // cli-core 3.2 takes ref over MCP for its own show commands, meetings show among them.
    expect(JSON.stringify(await commandSchema(client, "meetings show"))).toContain('"ref"')
  } finally {
    await client.close()
  }
})
