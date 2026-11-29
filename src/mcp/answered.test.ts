import { itemOf, LOCAL_READ } from "@wirecat/cli-core"
import { expect, it } from "vitest"
import { answered } from "./answered.js"

it("answers as cli-core's MCP servers do: sealed, escaped for an agent, the same text twice", () => {
  const result = answered(itemOf({ title: "Dock‮brief" }))
  const body = result.structuredContent as { item: { title: string }; meta: { run_id: string } }
  expect(body.item.title).not.toContain("‮")
  expect(body.meta.run_id).toEqual(expect.any(String))
  expect(result.content).toEqual([{ type: "text", text: JSON.stringify(body) }])
})

it("judges each next step by the commands it names, as the CLI does", () => {
  const step = { kind: "command" as const, step: "show.whole", command: "show", args: {}, why: "read it" }
  const read = answered(
    { ...itemOf({ id: "1" }), next: [{ ...step, safe_to_auto_execute: false }] },
    undefined,
    () => ({
      effects: LOCAL_READ,
      names: [],
    }),
  )
  expect((read.structuredContent as { next: { safe_to_auto_execute: boolean }[] }).next[0]?.safe_to_auto_execute).toBe(
    true,
  )
})

it("refuses an answer past its byte limit with cli-core's reason, and 0 lifts the limit", () => {
  const big = itemOf({ text: "x".repeat(10_000) })
  expect(() => answered(big, 1_000)).toThrow(
    expect.objectContaining({
      code: "invalid_response",
      details: expect.objectContaining({ reason: "output.too-large", max_bytes: 1_000 }),
    }),
  )
  expect(() => answered(big, 0)).not.toThrow()
})
