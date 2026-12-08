import { allHitItems, compactText } from "@wirecat/cli-core"
import { expect, it } from "vitest"
import { ROWS } from "../rows.js"

const hit = (ref: string) => ({
  kind: "message" as const,
  ref,
  provider: "telegram",
  account: "1",
  title: "Harbour",
  timestamp: "2026-11-02T10:00:00.000Z",
  text: "harbour budget agreed",
  foundBy: ["words" as const],
})

it("**draws the event cli-core names beside a full page** on an also: line under the last hit", () => {
  const items = allHitItems({
    items: [hit("msg:telegram/1/7/1"), hit("msg:telegram/1/7/2")],
    also: {
      ...hit("event:5"),
      kind: "event",
      provider: "calendar",
      title: "Harbour budget review",
      timestamp: "2026-11-20T09:00:00.000Z",
    },
  })
  const shape = ROWS["search all"]
  if (!shape) throw new Error("search all has no row")

  const text = compactText({ items, page: { mode: "page", limit: 2, has_more: false } }, shape, { timezone: "UTC" })

  expect(text).toMatch(/\n {2}also: event:5 · 2026-11-20 09:00 (?:\+00:00|Z) · Harbour budget review$/)
})
