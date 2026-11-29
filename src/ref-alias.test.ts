import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/client"
import { InMemoryTransport } from "@modelcontextprotocol/server"
import { captureStreams } from "@wirecat/cli-base"
import { expect, it } from "vitest"
import { commandCaller, commandSchema } from "../test/mcp.js"
import { addFolderNotes } from "../test/notes.js"
import { createMemoServer, INSTRUCTIONS } from "./mcp/server.js"
import { createProgram } from "./program.js"
import { REF_ALIASED } from "./ref-alias.js"

const setUp = () => {
  const dir = mkdtempSync(join(tmpdir(), "wcat-ref-alias-"))
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    MESSAGING_STORE: join(dir, "s.db"),
    WCAT_CONFIG_DIR: join(dir, "config"),
    WCAT_STATE_DIR: join(dir, "state"),
  }
  return { env }
}

// Five MCP calls for each of 14 commands: about 7 s on a CI runner.
it("takes ref over MCP for the reference of every command that names it otherwise, and never --ref on the command line", async () => {
  const { env } = setUp()
  const program = createProgram({ env, streams: captureStreams() })

  const [server, transport] = InMemoryTransport.createLinkedPair()
  await createMemoServer(env, createProgram).connect(server)
  const client = new Client({ name: "synthetic-agent", version: "1" })
  await client.connect(transport)
  try {
    const call = await commandCaller(client)
    for (const path of REF_ALIASED) {
      const command = path
        .split(" ")
        .reduce((at, word) => at.commands.find((one) => one.name() === word) ?? at, program)
      expect(
        command.options.map((option) => option.long),
        path,
      ).not.toContain("--ref")
      const name = command.registeredArguments[0]?.name().replaceAll("-", "_") as string
      const schema = (await commandSchema(client, path)) as { properties: Record<string, unknown> }
      expect(Object.keys(schema.properties), path).toEqual(expect.arrayContaining([name, "ref"]))
      const byName = JSON.stringify((await call(path, { [name]: "nosuch:1" })).structuredContent)
      expect(JSON.stringify((await call(path, { ref: "nosuch:1" })).structuredContent), path).toBe(byName)
      expect(
        JSON.stringify((await call(path, { [name]: "nosuch:1", ref: "nosuch:2" })).structuredContent),
        path,
      ).toMatch(/not both/)
      expect(JSON.stringify((await call(path, {})).structuredContent), path).toMatch(/or \\"ref\\" is required/)
    }
  } finally {
    await client.close()
  }
}, 30_000)

it("opens a document by ref over MCP, as by its own argument", async () => {
  const { env } = setUp()
  const { notes } = await addFolderNotes(env, { "Shared/brief.md": "Dock budget brief.\n" })
  const ref = notes[0]?.ref as string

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
