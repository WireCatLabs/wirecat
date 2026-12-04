import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/client"
import { InMemoryTransport } from "@modelcontextprotocol/server"
import { captureStreams } from "@wirecat/cli-base"
import { openStore, searchAll, syncCrm } from "@wirecat/cli-core"
import { exampleDeal, fakeCrmSource } from "@wirecat/cli-core/testing"
import { Command } from "commander"
import { afterEach, expect, it, vi } from "vitest"
import { commandCaller } from "../../test/mcp.js"
import { createProgram } from "../program.js"
import { lanesFor } from "../search/lane-gates.js"
import { grantLevels } from "./granted.js"
import { createMemoServer } from "./server.js"

vi.mock("@wirecat/cli-core", async (original) => {
  const real = await original<typeof import("@wirecat/cli-core")>()
  return { ...real, searchAll: vi.fn(real.searchAll) }
})

afterEach(() => {
  vi.mocked(searchAll).mockClear()
})

interface Answer {
  isError?: boolean
  error?: { code: string; reason?: string }
  items: { ref: string; kind: string; title?: string | null; text?: string }[]
  meta: { issues?: unknown[] }
}

const PORTAL = { provider: "example-crm", account: "portal-a" }

/** A deal with one activity and one downloaded file, each holding a word nothing else holds. Synthetic data only. */
const crmStore = async () => {
  const dir = mkdtempSync(join(tmpdir(), "wcat-crm-text-"))
  const env: NodeJS.ProcessEnv = { ...process.env, MESSAGING_STORE: join(dir, "s.db"), WCAT_CONFIG_DIR: dir }
  delete env.AI_AGENT
  delete env.CLAUDECODE
  const store = await openStore({ env })
  await store.accounts.registerProvider({ name: PORTAL.provider, kind: "crm", aliases: [], command: "crm" })
  const crm = fakeCrmSource()
  crm.put("deal", exampleDeal("d1", { title: "Plain deal" }))
  await syncCrm(crm, store, PORTAL)
  await store.crm.saveActivities(PORTAL, [
    {
      externalId: "a1",
      kind: "comment",
      subject: "Call notes",
      body: "The client wants actovine",
      done: true,
      createdAt: 1,
      updatedAt: 1,
      on: [{ kind: "deal", externalId: "d1" }],
    },
  ])
  await store.crmFiles.save(PORTAL, {
    externalId: "f1",
    ownerKind: "deal",
    ownerId: "d1",
    ownerAssignee: null,
    source: "record",
    name: "offer.pdf",
    mime: "application/pdf",
    size: 10,
    externalCreatedAt: null,
    localPath: null,
    contentSha256: null,
    text: "The offer lists filomeno",
    extraction: "done",
    extractionError: null,
    downloadedBy: null,
    downloadedAt: 1,
  })
  await store.close()
  return env
}

const mcp = async (env: NodeJS.ProcessEnv, overrides: string[], command: string, args: Record<string, unknown>) => {
  const [server, transport] = InMemoryTransport.createLinkedPair()
  await createMemoServer(env, createProgram, overrides).connect(server)
  const client = new Client({ name: "synthetic-agent", version: "1" })
  await client.connect(transport)
  try {
    const result = await (await commandCaller(client))(command, args)
    return { isError: result.isError === true, ...(result.structuredContent as Omit<Answer, "isError">) }
  } finally {
    await client.close()
  }
}

const crmAsked = () => vi.mocked(searchAll).mock.calls.map(([, , request]) => request)

// Three MCP servers, and the first test pays the cold import; it ran past 5 s on slow CI runners (wirecat#1043).
it("finds a CRM file by its text for an MCP client, and leaves it out for files or files.list denied", async () => {
  const env = await crmStore()
  const allowed = await mcp(env, [], "search all", { query: "filomeno" })
  expect(allowed.items.map(({ kind, ref }) => `${kind} ${ref}`)).toEqual(["crm_file crmfile:f1"])
  for (const key of ["files", "files.list"]) {
    const denied = await mcp(env, [`${key}=deny`], "search all", { query: "filomeno" })
    expect(denied.isError).toBe(false)
    expect(denied.items).toEqual([])
    expect(denied.meta.issues).toContainEqual({ code: "permission_error", source: "crm" })
  }
}, 30_000)

it("asks cli-core for no activity words or meaning when an MCP client may not read activities", async () => {
  const env = await crmStore()
  await mcp(env, [], "search all", { query: "actovine" })
  expect(crmAsked().at(-1)).not.toHaveProperty("crmActivities")
  const denied = await mcp(env, ["activities.list=deny"], "search all", { query: "actovine" })
  expect(crmAsked().at(-1)).toMatchObject({ crmActivities: false })
  expect(crmAsked().at(-1)).not.toHaveProperty("crmFiles")
  expect(denied.meta.issues).toContainEqual({ code: "permission_error", source: "crm" })
})

it("follows the saved permissions for an agent at the command line, and lets the owner at a terminal read all", async () => {
  const env = await crmStore()
  writeFileSync(
    join(env.WCAT_CONFIG_DIR ?? "", "config.json"),
    JSON.stringify({ permissions: { "files.list": "deny", "activities.list": "deny" } }),
  )
  const run = async (present: boolean) => {
    const streams = captureStreams()
    await createProgram({ streams, env, terminal: { present } })
      .exitOverride()
      .parseAsync(["search", "all", "filomeno", "--json"], { from: "user" })
    return JSON.parse(streams.stdout.join("")) as Answer
  }
  const agent = await run(false)
  expect(agent.items).toEqual([])
  expect(crmAsked().at(-1)).toMatchObject({ crmFiles: false, crmActivities: false })
  const owner = await run(true)
  expect(owner.items.map(({ ref }) => ref)).toEqual(["crmfile:f1"])
  expect(crmAsked().at(-1)).not.toHaveProperty("crmFiles")
})

it("reads no CRM file through wcat show, which knows no crmfile: reference", async () => {
  const shown = await mcp(await crmStore(), [], "show", { ref: ["crmfile:f1"] })
  expect(shown).toMatchObject({ isError: true, error: { code: "validation_error", reason: "ref.unknown-kind" } })
})

it("hides the wallet transactions search all finds from a server that denies transactions.list", () => {
  const program = new Command()
  grantLevels(program, { "transactions.list": "deny" })
  const gate = lanesFor(program, ["business"])
  expect(gate.only).toEqual(["business"])
  expect(gate.shows?.({ kind: "transaction" })).toBe(false)
  expect(gate.shows?.({ kind: "wallet" })).toBe(true)
})
