import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { Schedule } from "@wirecat/cli-core"
import { expect, it } from "vitest"
import { agentInputOf, scheduleCommand } from "./command.js"

it("gates an agent on recording steps that wait for it, and hands it those steps first", async () => {
  const agent = scheduleCommand({}).commands.find((command) => command.name() === "agent")
  expect(agent?.options.map((option) => option.long)).toContain("--on-pending-recordings")
  const env = { MESSAGING_STORE: join(mkdtempSync(join(tmpdir(), "wcat-schedule-")), "store.db") }
  const schedule = { name: "recordings-agent", onPendingRecordings: true, agent: { harness: "claude" } } as Schedule
  const input = await agentInputOf(env)(schedule, async () => "")
  expect(input).toContain("0 recording steps wait for you.")
})

it("lets the scheduled agent run mail too, each under its own read-only lock", () => {
  const agent = scheduleCommand({}).commands.find((command) => command.name() === "agent")
  expect(agent?.description()).toContain("WCAT_READ_ONLY=1 and WCMAIL_READ_ONLY=1")
})
