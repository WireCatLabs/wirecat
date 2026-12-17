import { compactText, type SearchAllFound } from "@wirecat/cli-core"
import { describe, expect, it } from "vitest"
import { ROWS } from "../rows.js"
import { allAnswer } from "./answers.js"

type Item = SearchAllFound["items"][number]

// A synthetic Sheet of payments edited after the quarter its rows record: its excerpt is a part of its text.
const sheet: Item = {
  kind: "document",
  ref: "document:25",
  provider: "drive",
  account: "personal",
  title: "Payments ledger",
  timestamp: "2026-10-23T09:00:00.000Z",
  text: "Row 41: Date: 2026-07-01 · Amount: 700 Row 42: Date: 2026-08-15 · Amount: 800",
  textLength: 26_375,
  datedInside: 3,
  foundBy: ["words"],
}
const shortNote: Item = {
  kind: "note",
  ref: "note:3",
  provider: "notes",
  account: "internal",
  title: "Short",
  timestamp: "2026-10-20T09:00:00.000Z",
  text: "the whole of a short note",
  foundBy: ["words"],
}
const message = (id: number, at: string): Item => ({
  kind: "message",
  ref: `msg:telegram/500/-100/${id}`,
  provider: "telegram",
  account: "500",
  title: "Synthetic chat",
  timestamp: at,
  text: `synthetic line ${id}`,
  foundBy: ["words"],
})

const answerOf = (items: Item[]) =>
  allAnswer(
    {
      items,
      hasMore: false,
      searched: ["notes", "messages"],
      skipped: [],
      accounts: [],
      tasks: [],
      tasksIncomplete: false,
      period: { named: ["July", "September"], from: "2026-07-01", to: "2026-09-30" },
    } as never,
    20,
    false,
    [],
    false,
    { args: { query: ["payments from July to September"] } },
  )

describe("a cut note or document hit", () => {
  it("says how to read the rest on a line under it, beside the page's two next steps", () => {
    const answer = answerOf([
      sheet,
      shortNote,
      message(1, "2026-07-15T12:00:00.000Z"),
      message(2, "2026-07-15T13:00:00.000Z"),
      message(3, "2026-07-15T14:00:00.000Z"),
    ])
    expect(answer.items[0]).toMatchObject({
      read: {
        command: "wcat show document:25",
        why: "the excerpt is a part of 26,375 characters, 3 pages; 3 lines dated in the period",
      },
    })
    // A note shown whole has nothing left to read.
    expect(answer.items[1]).not.toHaveProperty("read")
    // The period window and the thread still take the page's two next steps.
    expect(answer.next?.map(({ step }) => step)).toEqual(["search.period", "search.thread"])

    const shape = ROWS["search all"]
    if (!shape) throw new Error("search all has no row")
    const text = compactText(answer as never, shape, { timezone: "UTC" })
    expect(text).toContain(
      "\n  read: wcat show document:25 · the excerpt is a part of 26,375 characters, 3 pages; 3 lines dated in the period\n",
    )
    expect(text.match(/^ {2}read: /gm)).toHaveLength(1)
  })

  it("draws the read line under the first five cut hits only, so a page of long documents is not doubled", () => {
    const answer = answerOf(Array.from({ length: 8 }, (_, n) => ({ ...sheet, ref: `document:${n + 1}` })))
    const items = answer.items as Array<{ ref: string; read?: unknown }>
    expect(items.filter((item) => item.read).map(({ ref }) => ref)).toEqual([
      "document:1",
      "document:2",
      "document:3",
      "document:4",
      "document:5",
    ])
  })
})
