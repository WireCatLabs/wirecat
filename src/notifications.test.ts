import { mkdtempSync } from "node:fs"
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
