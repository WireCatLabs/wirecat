import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { captureStreams } from "@wirecat/cli-base"
import { type AccountKey, openStore } from "@wirecat/cli-core"
import { placeEngines, sampleMeeting } from "@wirecat/cli-core/testing"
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

// The slowest speed a model may declare: a per-run chunk cap scaled by speed held such a model to 8 chunks a sync.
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

const LINES = [
  "Lena Ortiz: Morning! Did the breakwater survey come back?",
  "Marco Silva: Yes, the divers sent it last night",
  "Lena Ortiz: Any cracks on the north side?",
  "Marco Silva: Two small ones near the quay",
  "Lena Ortiz: Can the crane crew look at them this week?",
  "Marco Silva: Thursday at the earliest",
  "Lena Ortiz: Fine, book the pontoon for Thursday",
  "Marco Silva: Booked, and the ferry timetable is updated",
]

const chat = LINES.map((line, i) => `[20/11/2026, 09:${String(10 + i)}:00] ${line}`).join("\n")

let dir: string
let env: NodeJS.ProcessEnv

const run = async (...args: string[]) => {
  const streams = captureStreams()
  await createProgram({ streams, env }).exitOverride().parseAsync(args, { from: "user" })
  return JSON.parse(streams.stdout.join(""))
}

const counts = () => {
  const db = new DatabaseSync(String(env.MESSAGING_STORE), { readOnly: true })
  try {
    return db
      .prepare(
        `SELECT count(*) AS messages,
          sum(NOT EXISTS (SELECT 1 FROM chunks k JOIN embeddings e ON e.content_hash = k.content_hash
            WHERE k.chunkable_type = 'message' AND k.chunkable_id = m.id)) AS without,
          (SELECT count(*) FROM chunks k WHERE k.chunkable_type = 'message'
            AND NOT EXISTS (SELECT 1 FROM embeddings e WHERE e.content_hash = k.content_hash)) AS bare
        FROM messages m WHERE m.deleted_at IS NULL AND trim(m.text) <> ''`,
      )
      .get() as { messages: number; without: number; bare: number }
  } finally {
    db.close()
  }
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "messages-embed-"))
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

it("embeds messages imported through wcat, reports them left when the time budget stops it, and the next sync finishes", async () => {
  const file = join(dir, "WhatsApp Chat with Marco Silva.txt")
  writeFileSync(file, chat)
  const sms = join(dir, "sms.json")
  writeFileSync(
    sms,
    JSON.stringify({
      schema_version: 1,
      source: { provider: "phone", account: "pixel", batch_id: "b-1" },
      records: ["The pilot boat is late", "Dock 4 is free after noon"].map((body, i) => ({
        key: `sms-${i}`,
        type: "message",
        external_id: `sms-${i}`,
        operation: "upsert",
        fields: { kind: "sms", direction: "in", phone: "+447700900111", body, sent_at: `2026-11-2${i}T10:00:00Z` },
      })),
    }),
  )
  const chatImport = await run(
    "records",
    "import",
    file,
    "--account",
    "import:whatsapp-marco",
    "--me",
    "Lena Ortiz",
    "--date-order",
    "dmy",
    "--timezone",
    "UTC",
    "--json",
  )
  expect(chatImport.item).toMatchObject({ errors: [] })
  expect((await run("records", "import", sms, "--account", "phone:pixel", "--json")).item).toMatchObject({ errors: [] })
  expect(counts()).toEqual({ messages: LINES.length + 2, without: LINES.length + 2, bare: 0 })

  // A 5 s timeout is all margin, so every step stops before its first batch.
  const first = await run("sync", "--only", "mail", "--timeout", "5s", "--json")
  expect(first.item.messages_embedded).toMatchObject({ chunks: 0, left: true })
  // From cli-core 3.16 the scan stops at the deadline too, and it cannot count what it did not scan.
  expect(first.item.messages_embedded.remaining ?? 1).toBeGreaterThan(0)
  expect(first.meta.complete).toBe(false)
  expect(counts()).toEqual({ messages: LINES.length + 2, without: LINES.length + 2, bare: 0 })
  expect(first.next).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ step: "sync.embed-more", why: expect.stringContaining("messages") }),
    ]),
  )

  const second = await run("sync", "--only", "mail", "--json")
  expect(second.item.messages_embedded).toEqual({ chunks: LINES.length + 2, left: false, remaining: 0 })
  expect(second.item.remaining).toBe(0)
  expect(second.meta.complete).toBe(true)
  expect(counts()).toEqual({ messages: LINES.length + 2, without: 0, bare: 0 })

  const third = await run("sync", "--only", "mail", "--json")
  expect(third.item.messages_embedded).toBeUndefined()
})

const RECORDS = [
  ["payment", "payments", "deleted_at IS NULL AND review <> 'rejected'"],
  ["financial_transaction", "financial_transactions", "deleted_at IS NULL AND review <> 'rejected'"],
  ["task", "tasks", "deleted_at IS NULL"],
] as const

const recordCounts = () => {
  const db = new DatabaseSync(String(env.MESSAGING_STORE), { readOnly: true })
  try {
    return Object.fromEntries(
      RECORDS.map(([type, table, live]) => [
        table,
        db
          .prepare(
            `SELECT count(*) AS live, sum(NOT EXISTS (SELECT 1 FROM chunks k JOIN embeddings e
              ON e.content_hash = k.content_hash WHERE k.chunkable_type = '${type}' AND k.chunkable_id = x.id))
              AS without FROM ${table} x WHERE ${live}`,
          )
          .get(),
      ]),
    )
  } finally {
    db.close()
  }
}

it("embeds payments, bank transactions and tasks, one chunk each, until none lacks a vector", async () => {
  await run("projects", "add", "Harbour", "--key", "HRB", "--json")
  for (const title of ["Inspect the north quay cracks", "Book the pontoon for Thursday", "Update the ferry timetable"])
    await run("tasks", "add", "--project", "HRB", "--title", title, "--type", "chore", "--json")
  await run("payments", "add", "1200.00", "EUR", "--kind", "in", "--title", "Breakwater survey invoice", "--json")
  await run("payments", "add", "80.00", "EUR", "--kind", "out", "--title", "Crane rental deposit", "--json")
  const wallet = await run("wallets", "add", "Harbour account", "EUR", "--json")
  for (const description of ["Diving team for the survey", "Mooring audit fee"])
    await run("transactions", "add", wallet.item.ref, "300.00", "--kind", "out", "--description", description, "--json")
  const live = { payments: 2, financial_transactions: 2, tasks: 3 }
  expect(recordCounts()).toEqual({
    payments: { live: live.payments, without: live.payments },
    financial_transactions: { live: live.financial_transactions, without: live.financial_transactions },
    tasks: { live: live.tasks, without: live.tasks },
  })

  const first = await run("sync", "--only", "mail", "--json")
  expect(first.item.records_embedded).toEqual({ chunks: 7, left: false })
  expect(recordCounts()).toEqual({
    payments: { live: live.payments, without: 0 },
    financial_transactions: { live: live.financial_transactions, without: 0 },
    tasks: { live: live.tasks, without: 0 },
  })
  expect((await run("sync", "--only", "mail", "--json")).item.records_embedded).toBeUndefined()
})

it("embeds the transcripts of every meeting account, a Zoom import and a phone recorder alike", async () => {
  const store = await openStore({ env })
  try {
    const meetings: [AccountKey, string, string[]][] = [
      [{ provider: "zoom", account: "zm-profile:zm" }, "z-1", LINES.slice(0, 4)],
      [{ provider: "zoom", account: "zm-profile:zm" }, "z-2", LINES.slice(4)],
      [{ provider: "phone", account: "recorder" }, "p-1", LINES.slice(2, 6)],
    ]
    for (const [key, externalId, lines] of meetings) {
      const accountId = await store.accounts.saveAccount(key, { name: null })
      const sample = sampleMeeting()
      await store.meetings.saveMeeting({
        meeting: { ...sample.meeting, accountId, externalId, title: `Harbour call ${externalId}` },
        transcripts: [
          {
            ...sample.transcripts[0],
            contentHash: externalId,
            rows: lines.map((text, position) => ({
              ...sample.transcripts[0].rows[0],
              position,
              speakerParticipantPosition: null,
              text,
            })),
          },
        ],
        now: 3000,
      })
    }
  } finally {
    await store.close()
  }
  const transcripts = () => {
    const db = new DatabaseSync(String(env.MESSAGING_STORE), { readOnly: true })
    try {
      return db
        .prepare(
          `SELECT count(*) AS live,
            sum(NOT EXISTS (SELECT 1 FROM chunks k WHERE k.chunkable_type = 'meeting_transcript'
              AND k.chunkable_id = t.id)) AS unsplit,
            (SELECT count(*) FROM chunks k WHERE k.chunkable_type = 'meeting_transcript'
              AND NOT EXISTS (SELECT 1 FROM embeddings e WHERE e.content_hash = k.content_hash)) AS bare
          FROM meeting_transcripts t WHERE t.deleted_at IS NULL AND t.superseded_at IS NULL`,
        )
        .get()
    } finally {
      db.close()
    }
  }
  expect(transcripts()).toEqual({ live: 3, unsplit: 3, bare: 0 })

  const first = await run("sync", "--only", "mail", "--json")
  expect(first.item.meetings_embedded).toMatchObject({ left: false })
  expect(first.item.meetings_embedded.chunks).toBeGreaterThan(0)
  expect(transcripts()).toEqual({ live: 3, unsplit: 0, bare: 0 })
  expect((await run("sync", "--only", "mail", "--json")).item.meetings_embedded).toBeUndefined()
})
