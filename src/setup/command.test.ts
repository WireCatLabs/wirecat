import { mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { DEFAULT_TEXT_MODEL } from "@wirecat/cli-core"
import { beforeEach, expect, it, vi } from "vitest"
import { answerOf } from "../../test/answer.js"
import { createProgram } from "../program.js"
import type { Terminal } from "../terminal.js"

const downloads = vi.hoisted(() => ({ ids: [] as string[] }))
vi.mock("@wirecat/cli-core", async (original) => ({
  ...(await original<typeof import("@wirecat/cli-core")>()),
  downloadTextModel: async (id: string, { progress }: { progress?: (line: string) => void }) => {
    downloads.ids.push(id)
    progress?.(`${id}: 10 MB of 20 MB`)
    return {}
  },
}))

beforeEach(() => {
  downloads.ids = []
})

const NOBODY: Terminal = { present: false }

const setUp = (path?: string) => {
  const home = mkdtempSync(join(tmpdir(), "wcat-setup-"))
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...(path === undefined ? {} : { PATH: path }),
    HOME: home,
    MESSAGING_STORE: join(home, "s.db"),
    WCAT_CONFIG_DIR: join(home, "config"),
  }
  const run = async (terminal: Terminal, ...args: string[]) => {
    const streams = captureStreams()
    try {
      await createProgram({ streams, env, terminal }).exitOverride().parseAsync(args, { from: "user" })
      const stdout = streams.stdout.join("")
      return { answer: args.includes("--json") ? answerOf(stdout) : undefined, stdout, stderr: streams.stderr.join("") }
    } catch (error) {
      return { error, stderr: streams.stderr.join("") }
    }
  }
  return { home, run }
}

it("without a terminal downloads the default model and the reranker with progress, and installs no skill", async () => {
  const { run } = setUp()
  const { answer, stderr } = await run(NOBODY, "setup", "--json")
  expect(downloads.ids).toEqual([DEFAULT_TEXT_MODEL])
  expect(stderr).toContain(`downloading ${DEFAULT_TEXT_MODEL}`)
  expect(stderr).toContain(`${DEFAULT_TEXT_MODEL}: 10 MB of 20 MB`)
  expect(answer).toMatchObject({
    models: { model: DEFAULT_TEXT_MODEL, reranker: "mmarco" },
    agent: { name: "none", written: [] },
  })
})

it("at a terminal asks before each step and does what the answers say", async () => {
  const { run } = setUp()
  const asked: string[] = []
  const answers = ["n", "claude"]
  const terminal: Terminal = {
    present: true,
    answer: (question) => {
      asked.push(question.trim())
      return answers.shift() ?? null
    },
  }
  const { stderr } = await run(terminal, "setup")
  expect(asked).toEqual([
    expect.stringMatching(/^Download embeddinggemma-gpu \(\d+ MB\) and the reranker mmarco \(136 MB\) now\? \[Y\/n\]$/),
    "Agent skill for [codex/cursor/claude/gemini/all/none] (none):",
  ])
  expect(downloads.ids).toEqual([])
  expect(stderr).toContain("skipped — `wcat setup` or `wcat models download <model>` fetches them later")
  expect(stderr).toContain("✓ claude")
  const again = await run({ present: true, answer: () => "" }, "setup", "--model", "none", "--agent", "none")
  expect(again.stderr).not.toContain("Download")
})

it("takes the steps from flags without asking, and refuses a model it does not know", async () => {
  const { home, run } = setUp()
  const asked: string[] = []
  const terminal: Terminal = {
    present: true,
    answer: (question) => {
      asked.push(question)
      return "n"
    },
  }
  const { answer } = await run(terminal, "setup", "--model", "e5-small", "--agent", "codex", "--json")
  expect(asked).toEqual([])
  expect(downloads.ids).toEqual(["e5-small"])
  expect(answer).toMatchObject({
    models: { model: "e5-small" },
    agent: { name: "codex", written: [join(home, ".agents", "skills", "wcat", "SKILL.md")] },
  })
  const refused = await run(NOBODY, "setup", "--model", "no-such-model", "--json")
  expect(refused.error).toMatchObject({ code: "validation_error" })
  expect(downloads.ids).toEqual(["e5-small"])
})

it("names the files CLI's install first when it is not installed, since notes folders belong to it", async () => {
  const empty = mkdtempSync(join(tmpdir(), "wcat-setup-path-"))
  const without = await setUp(empty).run(NOBODY, "setup", "--model", "none", "--json")
  expect(without.answer).toMatchObject({ next: { files: "npm install -g @wirecat/files-cli" } })
  const person: Terminal = { present: true, answer: () => null }
  const prose = await setUp(empty).run(person, "setup", "--model", "none", "--agent", "none")
  expect(prose.stdout).toContain(
    "Next: `npm install -g @wirecat/files-cli`, `files folders add <notes folder>`, `wcat sync --only notes`, then",
  )

  const bin = mkdtempSync(join(tmpdir(), "wcat-setup-bin-"))
  writeFileSync(join(bin, "wcat-files"), "#!/bin/sh\n", { mode: 0o755 })
  const withFiles = await setUp(bin).run(NOBODY, "setup", "--model", "none", "--json")
  expect(withFiles.answer).toMatchObject({ next: { folder: "files folders add <notes folder>" } })
  expect((withFiles.answer as { next: object }).next).not.toHaveProperty("files")
})
