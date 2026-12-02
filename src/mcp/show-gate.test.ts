import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Client } from "@modelcontextprotocol/client"
import { InMemoryTransport } from "@modelcontextprotocol/server"
import { captureStreams } from "@wirecat/cli-base"
import { openStore } from "@wirecat/cli-core"
import { expect, it } from "vitest"
import { businessStore, OWNER } from "../../test/business.js"
import { commandCaller } from "../../test/mcp.js"
import { updateConfig } from "../config.js"
import { createProgram } from "../program.js"
import { createMemoServer } from "./server.js"

interface Shown {
  missing?: { field: string; why: string }[]
  items?: { ref: string; title: string | null; open: { line: string | null } }[]
  error?: { code: string; details?: { permission?: string } }
}

/** A temp store with an invoice and a lead the owner wrote at the terminal. Synthetic data only. */
const ownerStore = async () => {
  const dir = mkdtempSync(join(tmpdir(), "wcat-show-gate-"))
  const env: NodeJS.ProcessEnv = { ...process.env, MESSAGING_STORE: join(dir, "s.db"), WCAT_CONFIG_DIR: dir }
  delete env.AI_AGENT
  delete env.CLAUDECODE
  const store = await openStore({ env })
  const org = await store.knowledge.addOrganization({ name: "Synthetic Org", kind: "company" })
  await store.close()
  const owner = (...args: string[]) =>
    createProgram({ streams: captureStreams(), env, terminal: { present: true } }).parseAsync([...args, "--json"], {
      from: "user",
    })
  await owner(
    "invoices",
    "add",
    "50000.00",
    "RUB",
    "Rental",
    "--title",
    "ZANZI-902",
    "--kind",
    "receivable",
    "--organization",
    org.ref,
  )
  await owner("leads", "add", "Synthetic lead")
  return env
}

const shown = async (env: NodeJS.ProcessEnv, refs: string[], overrides: string[] = []) => {
  const [server, transport] = InMemoryTransport.createLinkedPair()
  await createMemoServer(env, createProgram, overrides).connect(server)
  const client = new Client({ name: "synthetic-agent", version: "1" })
  await client.connect(transport)
  try {
    const result = await (await commandCaller(client))("show", { ref: refs })
    return { isError: result.isError === true, ...(result.structuredContent as Shown) }
  } finally {
    await client.close()
  }
}

it("shows an agent an invoice and a lead, and the wcat command that opens each", async () => {
  const env = await ownerStore()
  const found = await shown(env, ["invoice:1", "lead:1"])
  expect(found.items?.map((one) => one.open.line)).toEqual(["wcat invoices show invoice:1", "wcat leads show lead:1"])
  expect(found.items?.[0]?.title).toContain("ZANZI-902")
})

it("refuses wcat show of an invoice to a server that denies invoices, and shows the rest", async () => {
  const env = await ownerStore()
  for (const key of ["invoices", "invoices.show"]) {
    const refused = await shown(env, ["lead:1", "invoice:1"], [`${key}=deny`])
    expect(refused).toMatchObject({
      isError: true,
      error: { code: "permission_error", details: { permission: "invoices.show" } },
    })
    expect(JSON.stringify(refused)).not.toContain("ZANZI")
  }
  expect((await shown(env, ["lead:1"], ["invoices=deny"])).items?.map((one) => one.ref)).toEqual(["lead:1"])
})

it("refuses wcat show of a lead denied in the config file", async () => {
  const env = await ownerStore()
  updateConfig((config) => ({ ...config, permissions: { leads: "deny" } }), env)
  expect(await shown(env, ["lead:1"])).toMatchObject({
    isError: true,
    error: { code: "permission_error", details: { permission: "leads.show" } },
  })
})

// Many stores and MCP calls in one test: over 5 s on a busy CI runner under coverage, about 1 s here.
it("refuses wcat show of a product, contract, subscription, wallet or transaction whose own command is denied", async () => {
  const f = await businessStore("show-gate-business")
  const refOf = async (...args: string[]) => (await f.item(OWNER, ...args)).ref as string
  const wallet = await refOf("wallets", "add", "Main account", "RUB")
  const refs = {
    products: await refOf("products", "add", "ZANZI rental", "100.00", "RUB", "--kind", "service"),
    contracts: await refOf("contracts", "add", "ZANZI agreement", "--kind", "service"),
    subscriptions: await refOf(
      ...[
        "subscriptions",
        "add",
        "ZANZI hosting",
        "990.00",
        "RUB",
        "--kind",
        "payable",
        "--supplier",
        f.client,
        "--period",
        "1-month",
      ],
    ),
    wallets: wallet,
    transactions: await refOf(
      "transactions",
      "add",
      wallet,
      "250.00",
      "--kind",
      "out",
      "--occurred-time",
      "2026-02-01",
    ),
  }
  const opened = await shown(f.env, Object.values(refs))
  expect(opened.items?.map((one) => one.open.line)).toEqual(
    Object.entries(refs).map(([group, ref]) => `wcat ${group} show ${ref}`),
  )
  for (const [group, ref] of Object.entries(refs))
    expect(await shown(f.env, [ref], [`${group}=deny`])).toMatchObject({
      isError: true,
      error: { code: "permission_error", details: { permission: `${group}.show` } },
    })
}, 30_000)

it("gives an agent a note's text only while the command that reads it is allowed", async () => {
  const env = await ownerStore()
  const store = await openStore({ env })
  const note = await store.notes.addNote({ title: "Dock plan", text: "ZANZI dock budget" })
  await store.close()
  const allowed = await shown(env, [note.ref])
  expect(JSON.stringify(allowed.items)).toContain("ZANZI dock budget")
  for (const key of ["search.notes", "search"]) {
    const withheld = await shown(env, [note.ref], [`${key}=deny`])
    expect(withheld.items?.[0]?.title).toBe("Dock plan")
    expect(JSON.stringify(withheld)).not.toContain("ZANZI")
    expect(withheld).toMatchObject({
      missing: [{ field: "text", why: `${note.ref}: wcat's MCP server denies search.notes` }],
    })
  }
})

it("withholds a tracker issue's text from a server that denies tracker.list, and reads a chat by chat or ref", async () => {
  const env = await ownerStore()
  const store = await openStore({ env })
  const linear = { provider: "linear", account: "acme" }
  await store.accounts.saveAccount(linear, { name: "Acme" })
  await store.tracker.save(
    linear,
    "issue",
    [{ externalId: "i1", title: "Harbour sheet", description: "The dock row is missing" }],
    Date.now(),
  )
  await store.messages.saveMessages(
    { provider: "telegram", account: "1" },
    "-100",
    [
      {
        id: "7",
        chatId: "-100",
        senderId: "9",
        senderName: "Kai Sample",
        timestamp: "2026-10-01T10:00:00.000Z",
        editedAt: null,
        text: "The budget is ready",
        outgoing: false,
        attachments: [],
        replyTo: null,
        forwardedFrom: null,
        reactions: null,
      },
    ],
    { via: "test" },
  )
  await store.close()
  const issue = "tracker:linear/acme/issue/i1"

  expect((await shown(env, [issue])).items?.[0]).toMatchObject({ text: expect.stringContaining("dock row") })
  const denied = await shown(env, [issue], ["tracker.list=deny"])
  expect(denied.items?.[0]).not.toHaveProperty("text")
  expect(denied.missing).toContainEqual({ field: "text", why: `${issue}: wcat's MCP server denies tracker.list` })

  const [server, transport] = InMemoryTransport.createLinkedPair()
  await createMemoServer(env, createProgram).connect(server)
  const client = new Client({ name: "synthetic-agent", version: "1" })
  await client.connect(transport)
  try {
    const call = await commandCaller(client)
    for (const input of [
      { chat: "chat:telegram/1/-100" },
      { ref: "chat:telegram/1/-100", query: "date>=2026-09-01" },
    ]) {
      const listed = await call("messages list", input)
      expect(listed.isError, JSON.stringify(input)).toBeFalsy()
      expect(JSON.stringify(listed.structuredContent)).toContain("The budget is ready")
    }
  } finally {
    await client.close()
  }
})
