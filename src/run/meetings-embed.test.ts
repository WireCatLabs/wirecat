import { createHash } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { openStore } from "@wirecat/cli-core"
import { placeEngines, sampleMeeting } from "@wirecat/cli-core/testing"
import { beforeEach, expect, it } from "vitest"
import { updateConfig } from "../config.js"
import { createProgram } from "../program.js"
import { autoNotice } from "./auto.js"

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

let env: NodeJS.ProcessEnv

beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), "meetings-embed-"))
  env = {
    ...process.env,
    HOME: dir,
    XDG_CONFIG_HOME: join(dir, "xdg"),
    WCAT_CONFIG_DIR: join(dir, "config"),
    WCAT_STATE_DIR: join(dir, "state"),
    WCAT_CACHE_DIR: join(dir, "cache"),
    WIRECAT_STATE_DIR: join(dir, "wirecat"),
    WIRECAT_CONFIG_DIR: join(dir, "wirecat-config"),
    MESSAGING_STORE: join(dir, "messages.db"),
    WCAT_SYSTEMCTL_LOG: join(dir, "systemctl.log"),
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

const saveMeeting = async (externalId: string, lines: string[]) => {
  const store = await openStore({ env })
  try {
    const sample = sampleMeeting()
    sample.meeting.accountId = await store.accounts.saveAccount(
      { provider: "example", account: "synthetic" },
      { name: null },
    )
    sample.meeting.externalId = externalId
    const [transcript] = sample.transcripts
    sample.transcripts = [
      {
        ...transcript,
        contentHash: externalId,
        rows: lines.map((text, position) => ({ ...transcript.rows[0], position, text })) as typeof transcript.rows,
      },
    ]
    await store.meetings.saveMeeting(sample)
  } finally {
    await store.close()
  }
}

it("lists a transcript too long to embed as left out, embeds the others, and a timer run exits 0", async () => {
  updateConfig((config) => ({ ...config, auto: { enabled: true, every: "5m" } }), env)
  await saveMeeting(
    "endless",
    Array.from({ length: 10_001 }, (_, position) => `cue ${position}`),
  )
  await saveMeeting("short", ["The invented harbour survey starts on Monday"])
  const streams = captureStreams()
  process.exitCode = undefined

  await createProgram({ streams, env: { ...env, WCAT_AUTO: "1" } })
    .exitOverride()
    .parseAsync(["sync", "--only", "people", "--json"], { from: "user" })

  expect(process.exitCode).toBeUndefined()
  const answer = JSON.parse(streams.stdout.join(""))
  expect(answer.item.failed).toEqual([])
  expect(answer.item.meetings_embedded).toMatchObject({ chunks: 1, left: false })
  expect(answer.item.left_out).toEqual([
    expect.objectContaining({
      source: "meetings by meaning",
      reason_id: "meeting.transcript-too-long",
      reason: expect.stringMatching(/^1 transcript is too long to embed/),
    }),
  ])
  expect(answer.meta).toMatchObject({
    complete: false,
    issues: [{ code: "validation_error", source: "meetings by meaning" }],
  })
  expect(autoNotice(env)).toBeUndefined()
}, 60_000)
