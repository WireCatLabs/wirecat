import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { openStore } from "@wirecat/cli-core"
import { expect, it } from "vitest"
import { answerOf } from "../test/answer.js"
import { createProgram } from "./program.js"

const sandbox = (): NodeJS.ProcessEnv => {
  const dir = mkdtempSync(join(tmpdir(), "wcat-notifications-"))
  const agentMarks = ["CLAUDECODE", "AI_AGENT", "CODEX_THREAD_ID", "CODEX_SESSION_ID", "CODEX_SANDBOX", "GEMINI_CLI"]
  const more = ["OPENCODE", "CURSOR_AGENT", "OPENCLAW_SHELL"]
  const rest = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => ![...agentMarks, ...more].includes(key)),
  )
  return {
    ...rest,
    XDG_DATA_HOME: join(dir, "data"),
    WCAT_STATE_DIR: join(dir, "data", "wcat"),
    XDG_CONFIG_HOME: join(dir, "config"),
    WCAT_CONFIG_DIR: join(dir, "config", "wcat"),
    MESSAGING_STORE: join(dir, "store.db"),
  }
}

const wcat = async (env: NodeJS.ProcessEnv, args: string[]) => {
  const streams = captureStreams()
  const program = createProgram({ streams, env }).exitOverride()
  const failure = await program.parseAsync(args, { from: "user" }).then(
    () => undefined,
    (error: unknown) => error,
  )
  return { failure, stdout: streams.stdout.join("") }
}

const expired = async (env: NodeJS.ProcessEnv) => {
  const store = await openStore({ env })
  await store.systemEvents.emit({ type: "auth.expired", tool: "tg", profile: "work", subject: "profile:work" })
  await store.close()
}

it("lists system events by type and the shipped notification rules", async () => {
  const env = sandbox()
  await expired(env)
  const events = answerOf((await wcat(env, ["system-events", "list", "type:auth.expired", "--json"])).stdout)
  expect(events.items).toEqual([expect.objectContaining({ type: "auth.expired", tool: "tg", profile: "work" })])
  const types = answerOf((await wcat(env, ["system-events", "types", "--json"])).stdout)
  expect(types.items.map((one: { type: string }) => one.type)).toContain("sync.failed")

  const rules = answerOf((await wcat(env, ["notifications", "rules", "list", "--json"])).stdout)
  expect(rules.items.map((one: { name: string }) => one.name)).toEqual(
    expect.arrayContaining(["sign-in", "sync-failed", "notification-failed"]),
  )
  const tried = answerOf((await wcat(env, ["notifications", "rules", "test", "sign-in", "--json"])).stdout)
  expect(JSON.stringify(tried)).toContain("auth.expired")
})

it("pages events and notifications with --limit and --cursor", async () => {
  const env = sandbox()
  await expired(env)
  await expired(env)
  const store = await openStore({ env })
  await store.systemEvents.emit({ type: "sync.failed", tool: "mail", profile: "home", subject: "profile:home" })
  for (const title of ["first", "second"])
    store.notifications.create({
      key: "event/sync.failed",
      level: "error",
      tool: "mail",
      title,
      body: title,
      deliveries: [],
    })
  await store.close()

  const events = answerOf((await wcat(env, ["system-events", "list", "--limit", "1", "--json"])).stdout)
  expect(events.items).toHaveLength(1)
  const cursor = String(events.page.next_cursor ?? events.items[0].seq)
  const after = answerOf((await wcat(env, ["system-events", "list", "--cursor", cursor, "--json"])).stdout)
  expect(after.items.map((one: { seq: number }) => one.seq)).not.toContain(events.items[0].seq)

  const page = answerOf((await wcat(env, ["notifications", "list", "--limit", "1", "--json"])).stdout)
  expect(page.items.map((one: { title: string }) => one.title)).toEqual(["second"])
  const next = ["notifications", "list", "--cursor", String(page.page.next_cursor), "--json"]
  expect(answerOf((await wcat(env, next)).stdout).items.map((one: { title: string }) => one.title)).toEqual(["first"])
})

it("lets the owner, or Desktop for them, write, test, switch and remove a rule, and send a failed one again", async () => {
  const env = sandbox()
  await expired(env)
  const dir = env.WCAT_STATE_DIR as string
  mkdirSync(dir, { recursive: true })
  const file = join(dir, "tg-errors.json")
  writeFileSync(file, JSON.stringify({ match: "tool:tg level:error", to: ["desktop"] }))
  const owner = async (args: string[]) => answerOf((await wcat(env, [...args, "--json"])).stdout)
  const agent = { ...env, AI_AGENT: "claude-code" }
  const desktop = async (args: string[]) => answerOf((await wcat(agent, [...args, "--from-app", "--json"])).stdout)

  const create = ["notifications", "rules", "create", "tg-errors", "--file", file, "--status", "disabled"]
  expect(await owner(create)).toMatchObject({ name: "tg-errors", enabled: false, created: true })
  const tried = await owner(["notifications", "rules", "test", "tg-errors", "--file", file, "--limit", "10"])
  expect(JSON.stringify(tried)).toContain("auth.expired")
  const update = ["notifications", "rules", "update", "tg-errors", "--file", file, "--status", "enabled"]
  expect(await owner(update)).toMatchObject({ enabled: true, updated: true })
  expect(await desktop(["notifications", "rules", "update", "tg-errors", "--status", "disabled"])).toMatchObject({
    enabled: false,
  })
  const again = ["notifications", "rules", "create", "tg-errors-2", "--file", file]
  expect(await desktop(again)).toMatchObject({ name: "tg-errors-2", created: true })
  expect(await owner(["notifications", "rules", "delete", "tg-errors"])).toMatchObject({ name: "tg-errors" })
  expect(await desktop(["notifications", "rules", "delete", "tg-errors-2"])).toMatchObject({ name: "tg-errors-2" })

  const store = await openStore({ env })
  const failed = (title: string) =>
    store.notifications.create({
      key: "event/sync.failed",
      level: "error",
      tool: "tg",
      title,
      body: title,
      deliveries: [{ route: "telegram-bot:me-bot/1", status: "failed", attempts: 5, errorCode: "network.timeout" }],
    }).id
  const [mine, clicked] = [failed("mine"), failed("clicked")]
  await store.close()
  expect(await owner(["notifications", "retry", String(mine)])).toMatchObject({ id: mine, pending: true })
  expect(await desktop(["notifications", "retry", String(clicked)])).toMatchObject({ id: clicked, pending: true })
})

it("lets an agent read notifications and refuses it marking them read, unless Desktop says the owner clicked", async () => {
  const env = sandbox()
  const store = await openStore({ env })
  store.notifications.create({
    rule: "sign-in",
    key: "event/auth.expired",
    level: "error",
    tool: "tg",
    profile: "work",
    title: "tg work: sign-in expired",
    body: "Sign in again: `tg work session start`",
    deliveries: [{ route: "desktop", status: "sent", sentAt: Date.now() }],
  })
  await store.close()

  const agent = { ...env, AI_AGENT: "claude-code" }
  const unread = async () =>
    answerOf((await wcat(agent, ["notifications", "list", "read:false", "--json"])).stdout).items
  expect(await unread()).toEqual([expect.objectContaining({ rule: "sign-in", title: "tg work: sign-in expired" })])
  const refused = await wcat(agent, ["notifications", "mark-read", "all", "--json"])
  expect(String(refused.failure)).toContain("only the owner marks notifications read")
  const clicked = await wcat(agent, ["notifications", "mark-read", "all", "--from-app", "--json"])
  expect(answerOf(clicked.stdout)).toEqual({ marked: 1 })
  expect(await unread()).toEqual([])
})
