import { Client } from "@modelcontextprotocol/client"
import { InMemoryTransport } from "@modelcontextprotocol/server"
import { type MessageStore, openStore } from "@wirecat/cli-core"
import { expect, it } from "vitest"
import { AGENT, businessStore, OWNER } from "../../test/business.js"
import { commandCaller } from "../../test/mcp.js"
import { createMemoServer } from "../mcp/server.js"
import { createProgram } from "../program.js"

const key = { provider: "telegram", account: "1" }
const acts = ["--account", "telegram:1"]

const setUp = async (settings?: Parameters<MessageStore["tasks"]["saveAgentClose"]>[0]) => {
  const f = await businessStore("agent-close")
  const inStore = async <T>(work: (store: MessageStore) => Promise<T>) => {
    const store = await openStore({ env: f.env })
    try {
      return await work(store)
    } finally {
      await store.close()
    }
  }
  await inStore(async (store) => {
    await store.accounts.saveAccount(key, { name: "Kai Owner" })
    await store.chats.saveChats(key, [
      { id: "10", title: "Kai Sample", kind: "dialog", unreadCount: 0, lastMessageAt: null, participantsCount: 2 },
    ])
    await store.messages.saveMessages(
      key,
      "10",
      [
        {
          id: "1",
          chatId: "10",
          senderId: "9",
          senderName: "Kai Sample",
          timestamp: new Date(Date.now() - 60_000).toISOString(),
          editedAt: null,
          text: "send the plan",
          outgoing: false,
          attachments: [],
          replyTo: null,
          forwardedFrom: null,
          reactions: null,
        },
      ],
      { via: "test" },
    )
    if (settings) await store.tasks.saveAgentClose(settings)
  })
  const added = (await f.item(OWNER, "tasks", "add", "msg:telegram/1/10/1", ...acts)).task as { key: string }
  const close = (who: typeof AGENT | typeof OWNER, ...args: string[]) =>
    f.item(who, "tasks", "close", added.key, ...acts, ...args)
  return { ...f, inStore, task: added.key, close, state: () => inStore((store) => store.tasks.details(added.key)) }
}

it("**closes a message task as the agent** that is sure enough, and keeps its certainty", async () => {
  const f = await setUp()
  expect(await f.close(AGENT, "--certainty", "0.9", "--reason", "answered")).toMatchObject({
    state: "done",
    closed_by: "agent",
    close_certainty: 0.9,
  })
})

it("**leaves an unsure close to the owner**, who confirms it as the agent suggested", async () => {
  const f = await setUp()
  const suggested = await f.close(AGENT, "--as", "dismissed", "--certainty", "0.5", "--reason", "no answer needed")
  expect(suggested).toMatchObject({
    state: "open",
    close_suggestion: { as: "dismissed", by: "claude-code", certainty: 0.5, reason: "no answer needed" },
  })
  expect(await f.close(OWNER)).toMatchObject({ state: "dismissed", closed_by: "owner" })
})

it("follows the owner's switch and threshold for agent closes", async () => {
  const off = await setUp({ allowed: false })
  expect(await off.close(AGENT, "--certainty", "1")).toMatchObject({ state: "open", close_suggestion: { as: "done" } })
  const lower = await setUp({ min: 0.4 })
  expect(await lower.close(AGENT, "--certainty", "0.5")).toMatchObject({ state: "done", closed_by: "agent" })
})

it("refuses an agent's close with no certainty, by tasks close and by tasks update", async () => {
  const f = await setUp()
  const refused = { code: "validation_error", details: { reason: "task.certainty-required" } }
  await expect(f.close(AGENT)).rejects.toMatchObject(refused)
  for (const status of ["done", "dismissed"])
    await expect(f.item(AGENT, "tasks", "update", f.task, ...acts, "--status", status)).rejects.toMatchObject(refused)
  expect(await f.state()).toMatchObject({ status: "open" })
  await expect(f.close(AGENT, "--certainty", "2")).rejects.toMatchObject({ code: "validation_error" })
})

it("closes as the owner at a terminal, as done, with no certainty", async () => {
  const f = await setUp()
  expect(await f.close(OWNER)).toMatchObject({ state: "done", closed_by: "owner" })
  const updated = await setUp()
  expect(await updated.item(OWNER, "tasks", "update", updated.task, ...acts, "--status", "done")).toMatchObject({
    status: "done",
  })
})

it("takes an MCP client's close as the agent's", async () => {
  const f = await setUp()
  const [server, transport] = InMemoryTransport.createLinkedPair()
  await createMemoServer(f.env, createProgram, []).connect(server)
  const client = new Client({ name: "synthetic-agent", version: "1" })
  await client.connect(transport)
  try {
    const call = await commandCaller(client)
    const args = { id: f.task, account: "telegram:1" }
    expect(await call("tasks close", args)).toMatchObject({ isError: true })
    expect((await call("tasks close", { ...args, certainty: 0.5 })).structuredContent).toMatchObject({
      item: { state: "open", close_suggestion: { by: "synthetic-agent" } },
    })
  } finally {
    await client.close()
  }
})

it("records an agent's fields on a task it adds as the agent's", async () => {
  const f = await setUp()
  await f.inStore((store) =>
    store.messages.saveMessages(
      key,
      "10",
      [
        {
          id: "2",
          chatId: "10",
          senderId: "9",
          senderName: "Kai Sample",
          timestamp: new Date(Date.now() - 30_000).toISOString(),
          editedAt: null,
          text: "book the harbour hall",
          outgoing: false,
          attachments: [],
          replyTo: null,
          forwardedFrom: null,
          reactions: null,
        },
      ],
      { via: "test" },
    ),
  )
  const found = await f.item(AGENT, "tasks", "add", "msg:telegram/1/10/2", ...acts, "--title", "Book the hall")
  const names = async (task: string) =>
    (await f.inStore((store) => store.tasks.events(task))).map((event) => event.actor?.name ?? null)
  expect((await names((found.task as { key: string }).key)).at(-1)).toBe("claude-code")
})
