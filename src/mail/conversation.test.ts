import { describe, expect, it } from "vitest"
import { CONVERSATION_CHARS, CONVERSATION_GAP_MS, conversation } from "./messages-command.js"

type Stored = Parameters<typeof conversation>[0][number]

const at = (minutes: number) => new Date(Date.parse("2026-05-01T08:00:00Z") + minutes * 60_000).toISOString()
const one = (id: number, minutes: number, text = "short line"): Stored =>
  ({ id: String(id), timestamp: at(minutes), text }) as unknown as Stored

describe("the conversation around a message", () => {
  it("runs both ways until a pause longer than the gap", () => {
    const gap = CONVERSATION_GAP_MS / 60_000
    const messages = [one(1, 0), one(2, gap + 10), one(3, gap + 20), one(4, gap + 30), one(5, 3 * gap)]
    expect(conversation(messages, "3").map(({ id }) => id)).toEqual(["2", "3", "4"])
  })

  it("stops at the text budget, nearest first on both sides, and always keeps the opened message", () => {
    const half = "x".repeat(CONVERSATION_CHARS / 2)
    const messages = [one(1, 0, half), one(2, 1, half), one(3, 2, "y".repeat(CONVERSATION_CHARS)), one(4, 3, half)]
    expect(conversation(messages, "3").map(({ id }) => id)).toEqual(["3"])
    expect(conversation(messages, "2").map(({ id }) => id)).toEqual(["1", "2"])
  })
})
