import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { captureStreams } from "@wirecat/cli-base"
import { placeEngines } from "@wirecat/cli-core/testing"
import { beforeEach, expect, it } from "vitest"
import { createProgram } from "../program.js"

const fixture = join(import.meta.dirname, "../../test/fixtures/tiny-model")
const pinned = (name: string) => {
  const bytes = readFileSync(join(fixture, name))
  return {
    name,
    url: "https://example.test/tiny",
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.length,
  }
}

// The slowest speed a model may declare, so one sync embeds only the floor of 8 chunks and the next goes on.
const tiny = {
  id: "tiny",
  title: "the tiny fixture",
  languages: "test",
  licence: "none",
  dims: 4,
  maxTokens: 64,
  chunksPerSecond: 0.01,
  pooling: "mean",
  prefix: { query: "", passage: "" },
  onnx: "onnx/model.onnx",
  files: ["onnx/model.onnx", "tokenizer.json", "tokenizer_config.json"].map(pinned),
}

const TOPICS = [
  "Quay design review",
  "Breakwater survey",
  "Pontoon inspection",
  "Lighthouse budget",
  "Harbour board meeting",
  "Anchorage plan walkthrough",
  "Crane maintenance",
  "Ferry timetable",
  "Dredging contract",
  "Mooring audit",
  "Slipway repair",
  "Tide gauge calibration",
]

const ics = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "X-WR-CALNAME:Harbour work",
  ...TOPICS.flatMap((summary, i) => [
    "BEGIN:VEVENT",
    `UID:harbour-${i}@acme-test.org`,
    `DTSTART:202611${String(10 + i)}T090000Z`,
    `DTEND:202611${String(10 + i)}T100000Z`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${summary} with the harbour team`,
    "END:VEVENT",
  ]),
  "END:VCALENDAR",
  "",
].join("\r\n")

let dir: string
let env: NodeJS.ProcessEnv

const run = async (...args: string[]) => {
  const streams = captureStreams()
  await createProgram({ streams, env }).exitOverride().parseAsync(args, { from: "user" })
  return JSON.parse(streams.stdout.join(""))
}

const eventChunks = () => {
  const db = new DatabaseSync(String(env.MESSAGING_STORE), { readOnly: true })
  try {
    return db
      .prepare(
        `SELECT count(*) AS chunks, sum(NOT EXISTS (SELECT 1 FROM embeddings e WHERE e.content_hash = k.content_hash))
           AS without FROM chunks k WHERE k.chunkable_type = 'event'`,
      )
      .get() as { chunks: number; without: number }
  } finally {
    db.close()
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "events-embed-"))
  env = {
    ...process.env,
    XDG_CONFIG_HOME: join(dir, "xdg"),
    WCAT_CONFIG_DIR: join(dir, "config"),
    WCAT_STATE_DIR: join(dir, "state"),
    WCAT_CACHE_DIR: join(dir, "cache"),
    WIRECAT_STATE_DIR: join(dir, "wirecat"),
    WIRECAT_CONFIG_DIR: join(dir, "wirecat-config"),
    MESSAGING_STORE: join(dir, "messages.db"),
    AI_AGENT: "",
    CLAUDECODE: "",
  }
  mkdirSync(join(dir, "wirecat", "models", "text"), { recursive: true })
  symlinkSync(fixture, join(dir, "wirecat", "models", "text", "tiny"))
  mkdirSync(join(dir, "wirecat-config"))
  writeFileSync(
    join(dir, "wirecat-config", "config.json"),
    JSON.stringify({ text_models: { use: "tiny", custom: [tiny] } }),
  )
  placeEngines(env, ["@wirecat/cli-core-onnx", "@huggingface/tokenizers"])
})

it("embeds events imported through wcat, and reports them left until every event chunk has a vector", async () => {
  const file = join(dir, "harbour.ics")
  writeFileSync(file, ics)
  const imported = await run("records", "import", file, "--account", "import:calendar-harbour", "--json")
  expect(imported.item).toMatchObject({ created: TOPICS.length, errors: [] })
  const before = eventChunks()
  expect(before.chunks).toBeGreaterThanOrEqual(TOPICS.length)
  expect(before.without).toBe(before.chunks)

  const first = await run("sync", "--only", "mail", "--json")
  expect(first.item.events_embedded).toEqual({ chunks: 8, left: true })
  expect(eventChunks().without).toBe(before.chunks - 8)
  expect(first.next).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ step: "sync.embed-more", why: expect.stringContaining("calendar events") }),
    ]),
  )

  const second = await run("sync", "--only", "mail", "--json")
  expect(second.item.events_embedded).toEqual({ chunks: before.chunks - 8, left: false })
  expect(eventChunks().without).toBe(0)

  const third = await run("sync", "--only", "mail", "--json")
  expect(third.item.events_embedded).toBeUndefined()
})
