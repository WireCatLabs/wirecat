import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { embeddingsService, type MessageStore, openStore, storedDeps } from "@wirecat/cli-core"
import { placeEngines } from "@wirecat/cli-core/testing"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { allAnswer } from "./answers.js"
import { searchEverywhere, searchNotes } from "./search.js"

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
  chunksPerSecond: 1,
  pooling: "mean",
  prefix: { query: "", passage: "" },
  onnx: "onnx/model.onnx",
  files: ["onnx/model.onnx", "tokenizer.json", "tokenizer_config.json"].map(pinned),
}

const account = { provider: "telegram", account: "1" }
const stores: MessageStore[] = []
let state = ""

const message = (id: string, text: string) => ({
  id,
  chatId: "9",
  senderId: "100",
  senderName: null,
  timestamp: new Date(Date.parse("2026-10-01T00:00:00Z") + Number(id) * 3_600_000).toISOString(),
  editedAt: null,
  text,
  outgoing: false,
  attachments: [],
  replyTo: null,
  forwardedFrom: null,
  reactions: null,
})

const download = () => {
  mkdirSync(join(state, "models", "text"), { recursive: true })
  symlinkSync(fixture, join(state, "models", "text", "tiny"))
  mkdirSync(join(state, "config"))
  writeFileSync(join(state, "config", "config.json"), JSON.stringify({ text_models: { use: "tiny", custom: [tiny] } }))
  vi.stubEnv("WIRECAT_CONFIG_DIR", join(state, "config"))
  placeEngines(process.env, ["@wirecat/cli-core-onnx", "@huggingface/tokenizers"])
}

const setUp = async () => {
  const store = await openStore({ path: join(mkdtempSync(join(tmpdir(), "wcat-meaning-")), "m.db") })
  stores.push(store)
  await store.chats.saveChats(account, [
    { id: "9", title: "Chat", kind: "group", unreadCount: 0, lastMessageAt: null, participantsCount: null },
  ])
  await store.messages.saveMessages(
    account,
    "9",
    [message("1", "cat dog"), message("2", "kitten"), message("3", "fish")],
    {
      via: "history",
    },
  )
  await store.searchIndex.fillSearchIndex({})
  await store.searchIndex.fillStems({})
  return store
}

const embed = (store: MessageStore) =>
  embeddingsService(
    storedDeps({ provider: "telegram", app: { command: "tg" } } as never, store, account, {} as never),
  ).refresh({ threads: 1 })

const everywhere = (store: MessageStore) =>
  searchEverywhere(store, process.env, { text: "cat", limit: 10, only: ["messages"], timezone: "UTC" })

beforeEach(() => {
  state = mkdtempSync(join(tmpdir(), "wcat-models-"))
  vi.stubEnv("WIRECAT_STATE_DIR", state)
})
afterEach(async () => {
  vi.unstubAllEnvs()
  for (const store of stores.splice(0)) await store.close()
})

it("search all finds a message in other words once messages have vectors", async () => {
  download()
  const store = await setUp()
  await embed(store)

  const found = await everywhere(store)

  expect(found.messages).toEqual({ by: "words and meaning" })
  const byId = new Map(found.items.map((item) => [item.ref.split("/").at(-1), item.foundBy]))
  expect(byId.get("1")).toEqual(["words", "meaning"])
  expect(byId.get("2")).toEqual(["meaning"])
})

it("search all reads messages by words and names wcat's download while the model is missing", async () => {
  const store = await setUp()

  const found = await everywhere(store)

  expect(found.messages?.meaningSkipped).toMatchObject({ step: "models.download", model: "embeddinggemma-gpu" })
  expect(found.items.map(({ foundBy }) => foundBy)).toEqual([["words"]])
  expect(allAnswer({ ...found }, 10).missing).toContainEqual({
    field: "found_by",
    why: expect.stringContaining("`wcat models download embeddinggemma-gpu`"),
  })
})

it("search notes names wcat's own download while the model is missing", async () => {
  const store = await setUp()

  const found = await searchNotes(store, process.env, "cat", { limit: 10, page: 1 })

  expect(found.meaning_skipped).toContain("`wcat models download embeddinggemma-gpu`")
  expect(found.meaning_skipped).not.toContain("tg, max or wa")
})
