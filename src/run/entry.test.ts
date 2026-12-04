import { EventEmitter } from "node:events"
import { PassThrough } from "node:stream"
import { CliError, processStreams } from "@wirecat/cli-base"
import { type EntryContext, startCli } from "@wirecat/cli-core/start"
import { describe, expect, it, vi } from "vitest"
import { deadlineOf, memoEntry } from "./entry.js"

const serve = async (requests: string[][]): Promise<Map<number, { code: number; stdout: string }>> => {
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const lines: string[] = []
  stdout.on("data", (chunk: Buffer) => lines.push(...chunk.toString("utf8").split("\n").filter(Boolean)))
  const served = startCli(
    memoEntry({
      argv: ["node", "wcat", "commands", "--serve"],
      stdin,
      stdout,
      stderr: new PassThrough(),
      signals: new EventEmitter() as unknown as NodeJS.Process,
      setExitCode: () => {},
    }),
  )
  for (const [id, argv] of requests.entries()) stdin.write(`${JSON.stringify({ id, argv })}\n`)
  stdin.end()
  await served
  const answers = lines.map((line) => JSON.parse(line)).filter((answer) => "id" in answer)
  return new Map(answers.map(({ id, code, stdout: out }) => [id, { code, stdout: out }]))
}

describe("wcat's deadline", () => {
  it.each([
    [["search", "all", "замер", "0,80", "--json", "--limit", "10"]],
    [["--debug", "search", "all", "замер viking://resources/archive"]],
    [["work", "search", "messages", "pallets"]],
  ])("**bounds a search** to a minute: %j", (args) => {
    expect(memoEntry().deadlineMs?.(args)).toBe(60_000)
  })

  it.each([[["tg", "sync"]], [["mcp", "serve"]], [["people", "list", "search"]]])("leaves %j unbounded", (args) => {
    expect(memoEntry().deadlineMs?.(args)).toBeUndefined()
  })

  it.each([
    [["search", "all", "budget", "--timeout", "2m"], {}, 120_000],
    [["work", "search", "all", "budget", "--timeout=90s"], {}, 90_000],
    [["search", "all", "budget", "--timeout", "0"], {}, undefined],
    [["search", "all", "budget", "--timeout", "0s"], {}, undefined],
    [["search", "all", "budget"], { WCAT_SEARCH_TIMEOUT: "5m" }, 300_000],
    [["search", "all", "budget"], { WCAT_SEARCH_TIMEOUT: "0" }, undefined],
    [["search", "all", "budget", "--timeout", "2m"], { WCAT_SEARCH_TIMEOUT: "5m" }, 120_000],
    [["tg", "sync", "--timeout", "2m"], { WCAT_SEARCH_TIMEOUT: "5m" }, undefined],
  ])("**gives a slow computer longer**: %j with %j → %s", (args, env, expected) => {
    expect(deadlineOf(args, env)).toBe(expected)
  })

  it.each([
    [["search", "all", "budget", "--timeout", "120"], {}, "--timeout"],
    [["search", "all", "budget"], { WCAT_SEARCH_TIMEOUT: "slow" }, "WCAT_SEARCH_TIMEOUT"],
  ])("refuses a duration without a unit and names where it came from: %j %j", (args, env, source) => {
    expect(() => deadlineOf(args, env)).toThrow(
      expect.objectContaining({ code: "validation_error", details: expect.objectContaining({ param: source }) }),
    )
  })

  it("says how to raise the deadline when a search runs out of it", () => {
    const lines: string[] = []
    const entry = memoEntry()
    const timedOut = new CliError("timeout", "the command did not finish in 60 s", { reason: "command.timed-out" })
    const spy = vi.spyOn(processStreams, "diagnostic").mockImplementation((line) => {
      lines.push(line)
    })
    try {
      entry.fail(timedOut, { args: ["search", "all", "budget"], tty: false } as unknown as EntryContext)
    } finally {
      spy.mockRestore()
    }
    expect(lines.join("\n")).toContain("--timeout 2m for this search, WCAT_SEARCH_TIMEOUT=2m for every search")
  })
})

describe("wcat commands --serve", () => {
  it("answers two requests of one command at once each with its own options", async () => {
    const answers = await serve([
      ["people", "list", "kind:all", "--limit", "1", "--json"],
      ["people", "list", "kind:all", "--limit", "2", "--json"],
    ])

    const limitOf = (id: number) => JSON.parse(answers.get(id)?.stdout ?? "{}").page?.limit
    expect([answers.get(0)?.code, answers.get(1)?.code]).toEqual([0, 0])
    expect([limitOf(0), limitOf(1)]).toEqual([1, 2])
  })
})
