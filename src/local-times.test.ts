import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { openStore } from "@wirecat/cli-core"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { envelopeOf } from "../test/answer.js"
import { createProgram } from "./program.js"

const REF = "msg:telegram/1/7/1"

beforeEach(() => {
  vi.stubEnv("TZ", "Europe/Madrid")
})

afterEach(() => {
  vi.unstubAllEnvs()
})

// 23:30 UTC on 14 January is 00:30 on the 15th in Madrid, the case where an agent reading UTC named the wrong day.
const setUp = async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-local-times-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  await store.messages.saveMessages(
    { provider: "telegram", account: "1" },
    "7",
    [
      {
        id: "1",
        chatId: "7",
        senderId: "9",
        senderName: "Kai Sample",
        timestamp: "2026-01-14T23:30:00.000Z",
        editedAt: null,
        text: "Lanternfold synthetic",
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
  return async (...args: string[]) => {
    const streams = captureStreams()
    process.exitCode = 0
    await createProgram({ streams, env }).exitOverride().parseAsync(args, { from: "user" })
    return streams.stdout.join("")
  }
}

it("shows a person each time on their own clock with its offset, the next day after local midnight", async () => {
  const wcat = await setUp()
  expect(await wcat("messages", "show", REF, "--before-n", "0")).toContain("timestamp: 2026-01-15 00:30 +01:00\n")
  expect(await wcat("search", "messages", "Lanternfold")).toContain("\n  2026-01-15 00:30 +01:00  Kai Sample\n")
  expect(await wcat("show", REF)).toContain("message · available · 2026-01-15 00:30 +01:00\n")
})

it("keeps each UTC time in JSON and adds the local time with its offset beside it, naming the zone", async () => {
  const wcat = await setUp()
  const shown = envelopeOf(await wcat("messages", "show", REF, "--before-n", "0", "--json"))
  expect(shown.item).toMatchObject({
    timestamp: "2026-01-14T23:30:00.000Z",
    timestamp_local: "2026-01-15T00:30:00.000+01:00",
  })
  expect(shown.meta.timezone).toBe("Europe/Madrid")
  const found = envelopeOf(await wcat("search", "messages", "Lanternfold", "--json"))
  expect(found.items[0]).toMatchObject({
    timestamp: "2026-01-14T23:30:00.000Z",
    timestamp_local: "2026-01-15T00:30:00.000+01:00",
  })
  expect(found.meta.timezone).toBe("Europe/Madrid")
  const picked = envelopeOf(await wcat("search", "messages", "Lanternfold", "--json=ref,timestamp_local"))
  expect(picked.items[0]).toMatchObject({ ref: REF, timestamp_local: "2026-01-15T00:30:00.000+01:00" })
  expect(picked.items[0]).not.toHaveProperty("timestamp")
})

it("reads the times in the zone a search is given", async () => {
  const wcat = await setUp()
  const found = envelopeOf(await wcat("search", "messages", "Lanternfold", "--timezone", "Asia/Vladivostok", "--json"))
  expect(found.items[0].timestamp_local).toBe("2026-01-15T09:30:00.000+10:00")
  expect(found.meta.timezone).toBe("Asia/Vladivostok")
})
