import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { captureStreams } from "@wirecat/cli-base"
import { embedTracker, openStore } from "@wirecat/cli-core"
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

const NOW = Date.UTC(2026, 10, 20, 9)
const TELEGRAM = { provider: "telegram", account: "100" }
const LINEAR = { provider: "linear", account: "user-1" }
const CRM = { provider: "example-crm", account: "portal" }

// More than one embedding batch (8) of messages, so the step goes on past its first batch.
const LINES = [
  "Did the breakwater survey come back?",
  "Yes, the divers sent it last night",
  "Any cracks on the north side?",
  "Two small ones near the quay",
  "Can the crane crew look at them this week?",
  "Thursday at the earliest",
  "Fine, book the pontoon for Thursday",
  "Booked, and the ferry timetable is updated",
  "The harbour master wants the report by Friday",
  "I will send it after lunch",
]

const ics = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "BEGIN:VEVENT",
  "UID:pontoon@acme-test.org",
  "DTSTART:20261126T090000Z",
  "DTEND:20261126T100000Z",
  "SUMMARY:Pontoon inspection",
  "DESCRIPTION:Walk the pontoon with the crane crew",
  "END:VEVENT",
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

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "every-kind-"))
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

/** What the CLIs would have saved: a Telegram chat, a Linear issue, a CRM note, a notes file and a meeting. */
const seedTheClisData = async () => {
  const store = await openStore({ env })
  try {
    await store.chats.saveChats(TELEGRAM, [
      { id: "7", title: "Harbour crew", kind: "group", unreadCount: 0, lastMessageAt: null, participantsCount: 3 },
    ])
    await store.messages.saveMessages(
      TELEGRAM,
      "7",
      LINES.map((text, index) => ({
        id: String(index + 1),
        chatId: "7",
        senderId: index % 2 ? "9" : "8",
        senderName: index % 2 ? "Marco Silva" : "Lena Ortiz",
        timestamp: new Date(NOW + index * 60_000).toISOString(),
        editedAt: null,
        text,
        outgoing: false,
        attachments: [],
        replyTo: null,
        forwardedFrom: null,
        reactions: null,
      })),
      { via: "history" },
    )
    await store.tracker.save(
      LINEAR,
      "issue",
      [{ externalId: "i1", key: "HRB-1", title: "Seal the north quay cracks", labels: [], updatedAt: NOW }],
      NOW,
    )
    await store.crm.savePipelines(CRM, "deal", [
      { externalId: "p1", name: "Sales", stages: [{ externalId: "s1", name: "New", position: 1, outcome: "open" }] },
    ])
    await store.crm.saveItems(CRM, "deal", [
      { externalId: "d1", title: "Marina berth rental", pipeline: "p1", stage: "s1", updatedAt: NOW },
    ])
    await store.crm.saveActivities(CRM, [
      {
        externalId: "a1",
        kind: "comment",
        subject: "",
        body: "The client wants a longer berth for the winter season",
        done: true,
        createdAt: NOW,
        updatedAt: NOW,
        on: [{ kind: "deal", externalId: "d1" }],
      },
    ])
    const folder = await store.notes.addFolder({ name: "Harbour notes" })
    await store.notes.saveFileNote({
      folderId: folder.id,
      path: "survey.md",
      title: "Breakwater survey",
      text: "The divers found two small cracks near the quay on the north side of the breakwater.",
    })
    const sample = sampleMeeting()
    sample.meeting.accountId = await store.accounts.saveAccount(
      { provider: "example", account: "synthetic" },
      { name: null },
    )
    await store.meetings.saveMeeting(sample)
  } finally {
    await store.close()
  }
}

/** Per kind: its chunks, and how many have no vector. Every count is from the store itself, not the sync's answer. */
const kinds = () => {
  const db = new DatabaseSync(String(env.MESSAGING_STORE), { readOnly: true })
  try {
    return Object.fromEntries(
      (
        db
          .prepare(
            `SELECT k.chunkable_type AS kind, count(*) AS chunks,
               sum(NOT EXISTS (SELECT 1 FROM embeddings e WHERE e.content_hash = k.content_hash)) AS without
             FROM chunks k GROUP BY k.chunkable_type`,
          )
          .all() as { kind: string; chunks: number; without: number }[]
      ).map(({ kind, chunks, without }) => [kind, { chunks, without }]),
    )
  } finally {
    db.close()
  }
}

const embeddingRows = () => {
  const db = new DatabaseSync(String(env.MESSAGING_STORE), { readOnly: true })
  try {
    return (db.prepare("SELECT count(*) AS rows FROM embeddings").get() as { rows: number }).rows
  } finally {
    db.close()
  }
}

const STEPS = [
  "notes_embedded",
  "mail_embedded",
  "memories_embedded",
  "events_embedded",
  "documents_embedded",
  "tracker_embedded",
  "crm_embedded",
  "records_embedded",
  "meetings_embedded",
  "posts_embedded",
  "messages_embedded",
] as const

const embeddedBy = (item: Record<string, { chunks: number } | undefined>) =>
  STEPS.reduce((sum, step) => sum + (item[step]?.chunks ?? 0), 0)

it("one plain wcat sync gives every kind the CLIs stored its vectors, and a second sync embeds nothing again", async () => {
  await seedTheClisData()
  const file = join(dir, "harbour.ics")
  writeFileSync(file, ics)
  expect((await run("records", "import", file, "--account", "import:calendar-harbour", "--json")).item).toMatchObject({
    errors: [],
  })
  await run("payments", "add", "1200.00", "EUR", "--kind", "in", "--title", "Breakwater survey invoice", "--json")

  const before = kinds()
  // Messages, payments and transcripts are split into passages by the embedding step itself, so they have none yet.
  for (const kind of ["tracker_item", "crm_activity", "document", "event"])
    expect(before[kind]?.without, kind).toBeGreaterThan(0)
  // The tracker CLI's own sync already embedded its issue, as lnr's sync does now.
  const store = await openStore({ env })
  try {
    expect((await embedTracker(store, { env, command: "lnr" })).embedded).toBe(1)
  } finally {
    await store.close()
  }
  const byTheCli = embeddingRows()

  const first = await run("sync", "--json")
  expect(first.item.failed).toEqual([])
  expect(first.item.remaining).toBe(0)
  expect(first.item.tracker_embedded).toBeUndefined()
  const after = kinds()
  expect(Object.keys(after)).toEqual(
    expect.arrayContaining([
      "message",
      "tracker_item",
      "crm_activity",
      "document",
      "event",
      "payment",
      "meeting_transcript",
    ]),
  )
  for (const [kind, { chunks, without }] of Object.entries(after)) {
    expect(chunks, kind).toBeGreaterThan(0)
    expect(without, kind).toBe(0)
  }
  // Every vector the sync wrote is one its steps counted, so no passage was embedded twice.
  expect(embeddingRows()).toBe(byTheCli + embeddedBy(first.item))

  const second = await run("sync", "--json")
  expect(embeddedBy(second.item)).toBe(0)
  expect(second.item.remaining).toBe(0)
  expect(embeddingRows()).toBe(byTheCli + embeddedBy(first.item))
})

it("does not claim every record is found by meaning when it could not embed", async () => {
  await seedTheClisData()

  const skipped = await run("sync", "--no-embed", "--json")

  expect(skipped.item.remaining).toBeUndefined()
  expect(embeddingRows()).toBe(0)
})
