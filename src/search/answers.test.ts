import type { SearchAllFound } from "@wirecat/cli-core"
import { describe, expect, it } from "vitest"
import { allAnswer } from "./answers.js"

type Item = SearchAllFound["items"][number]

const message = (chat: string, id: number, at: string, title = "Synthetic group"): Item =>
  ({
    kind: "message",
    ref: `msg:telegram/500/${chat}/${id}`,
    provider: "telegram",
    account: "500",
    title,
    timestamp: at,
    text: `synthetic line ${id}`,
    foundBy: ["words"],
  }) as Item

const answerOf = (found: Partial<SearchAllFound>, query = ["synthetic question"]) =>
  allAnswer(
    {
      items: [],
      hasMore: false,
      searched: ["messages"],
      skipped: [],
      accounts: [],
      tasks: [],
      tasksIncomplete: false,
      ...found,
    } as never,
    20,
    false,
    [],
    false,
    { args: { query } },
  )

describe("search all's answer", () => {
  // Kinds left out for one reason each printed the same sentence again: ten lines on one empty search (U10).
  it("says once which kinds were not searched for one reason", () => {
    const why = "found by the words of their names only"
    const answer = answerOf({
      skipped: ["people", "tags", "projects"].map((resource) => ({ resource, code: "not_found", reason: why })),
    } as never)
    expect(answer.missing).toContainEqual({ field: "items", why: `people, tags, projects not searched: ${why}` })
    expect(answer.missing?.filter(({ why: line }) => line.includes("not searched"))).toHaveLength(1)
  })

  // "май 2023" only ranked the page and nothing said so; the window that keeps to it was never tried (benchmark 13).
  it("offers the date: window for the period the question's words name", () => {
    const answer = answerOf({ period: { named: ["мае 2023"], from: "2023-05-01", to: "2023-05-31" } }, [
      "что советовали в мае 2023",
    ])
    const step = answer.next?.find(({ step: id }) => id === "search.period")
    expect(step).toMatchObject({
      command: "search all",
      args: { query: ["что советовали в мае 2023", "date:[2023-05-01 TO 2023-05-31]"] },
    })
    expect(step?.why).toContain('"мае 2023" was read as 2023-05-01…2023-05-31')
  })

  // Five hits of one conversation stood as five unrelated lines, and the agent never opened it (benchmark H20).
  it("points at a conversation when three hits of one chat lie within hours, from its best hit", () => {
    const answer = answerOf({
      items: [
        message("-100", 45, "2025-07-15T13:01:00.000Z", "Synthetic chat"),
        message("-200", 1, "2023-01-01T10:00:00.000Z"),
        message("-100", 18, "2025-07-15T12:10:00.000Z", "Synthetic chat"),
        message("-100", 54, "2025-07-15T14:30:00.000Z", "Synthetic chat"),
      ],
    })
    const step = answer.next?.find(({ step: id }) => id === "search.thread")
    expect(step).toMatchObject({
      command: "messages show",
      args: { message: "msg:telegram/500/-100/45", before_n: 10, after_n: 10 },
    })
    expect(step?.why).toContain("3 hits from Synthetic chat on 2025-07-15")
  })

  it("points at no conversation when a chat's hits are days apart", () => {
    const answer = answerOf({
      items: [1, 2, 3].map((day) => message("-100", day, `2025-07-1${day}T10:00:00.000Z`)),
    })
    expect(answer.next?.some(({ step }) => step === "search.thread")).toBeFalsy()
  })
})
