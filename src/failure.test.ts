import { readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { CliError, captureStreams } from "@wirecat/cli-base"
import { BASE_REASONS } from "@wirecat/cli-base/standards"
import { failureContext } from "@wirecat/cli-core"
import { CommanderError } from "commander"
import * as v from "valibot"
import { describe, expect, it } from "vitest"
import { APP } from "./app.js"
import { errorObject, mcpFailure, reportFailure, throwParseFailures } from "./failure.js"
import { createProgram } from "./program.js"

const report = async (error: unknown, args: string[] = [], tty = false) => {
  const streams = captureStreams()
  const exit = await reportFailure(error, { args, program: createProgram({ streams }), streams, tty })
  return { exit, text: streams.stderr.join("") }
}

describe("failure handler", () => {
  it("reports a crash as internal_error without its own text", async () => {
    const { exit, text } = await report(new Error("password=hunter2"), ["facts", "list", "--json"])
    expect(exit).toBe(1)
    expect(JSON.parse(text)).toEqual({
      error: {
        code: "internal_error",
        reason: "command.crashed",
        message: "the command failed; this is a bug",
        retry: { safe: false },
      },
    })
    expect(text).not.toContain("hunter2")
  })

  it("prints the whole record after the object under --debug", async () => {
    const { text } = await report(new Error("boom"), ["facts", "list", "--json", "--debug"])
    const [object, record] = text
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
    expect(object.error.code).toBe("internal_error")
    expect(record).toMatchObject({
      severity: "error",
      command: "facts list",
      attributes: { thrown_message: "boom", stack: expect.any(Array) },
      resource: { service: "wcat" },
    })
  })

  it("prints the record of a command that failed under --debug, as bin/wcat-wirecat.ts reports it", async () => {
    const args = ["facts", "show", "fact:999999", "--json", "--debug"]
    const failed = await createProgram({ streams: captureStreams() })
      .exitOverride()
      .parseAsync(args, { from: "user" })
      .catch((error: unknown) => error)
    const { text } = await report(failed, args)
    const [object, record] = text
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line))
    expect(object.error.code).toBe("not_found")
    expect(record).toMatchObject({ command: "facts show", attributes: { stack: expect.any(Array) } })
  })

  it("keeps a registered reason and its details", async () => {
    const running = new CliError("rate_limited", "another wcat sync is running (process 42)", {
      reason: "sync.running",
      pid: 42,
      cause: "raw text",
    })
    const { exit, text } = await report(running, ["sync", "--json"])
    expect(exit).toBe(8)
    expect(JSON.parse(text).error).toEqual({
      code: "rate_limited",
      reason: "sync.running",
      message: "another wcat sync is running (process 42)",
      details: { pid: 42 },
      retry: { safe: true },
    })
  })

  it("answers a parse failure as validation_error with Commander's words", async () => {
    const parse = new CommanderError(1, "commander.unknownOption", "error: unknown option '--nope'")
    const { exit, text } = await report(parse, ["facts", "list", "--nope", "--json"])
    expect(exit).toBe(2)
    expect(JSON.parse(text).error).toEqual({
      code: "validation_error",
      reason: "input.invalid",
      message: "unknown option '--nope'",
      retry: { safe: false },
    })
  })

  it("writes one line for a person at a terminal", async () => {
    expect((await report(new CliError("not_found", "no note 7"), ["facts", "show", "7"], true)).text).toBe(
      "✗ no note 7",
    )
  })

  it("gives MCP the same object as the CLI's --json", async () => {
    const failure = new CliError("not_found", "no note 7")
    const { text } = await report(failure, ["--json"])
    expect(await mcpFailure(failure)).toEqual({
      isError: true,
      structuredContent: JSON.parse(text),
      content: [{ type: "text", text }],
    })
  })

  it("names the argument at fault when a tool's input does not parse", async () => {
    const thrown = (() => {
      try {
        v.parse(v.object({ limit: v.number() }), { limit: "five" })
      } catch (error) {
        return error
      }
    })()
    expect((await errorObject(thrown)).error).toMatchObject({
      code: "validation_error",
      reason: "input.invalid",
      param: "limit",
    })
  })

  it("registers every reason wcat raises", () => {
    const known = new Set([...BASE_REASONS, ...(failureContext(APP.errors).reasons ?? [])].map((entry) => entry.reason))
    const raised = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
      .flatMap((file) =>
        [...readFileSync(join("src", file), "utf8").matchAll(/reason: "([a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+)"/g)].map(
          (match) => match[1],
        ),
      )
    expect(raised).toContain("sync.running")
    expect(raised.filter((reason) => !known.has(reason as string))).toEqual([])
  })
})

describe("an unknown word after a command group", () => {
  const unknown = async (args: string[], typed: string[] = args) => {
    const streams = captureStreams()
    const program = createProgram({ streams })
    throwParseFailures(program)
    const thrown = await program.parseAsync(args, { from: "user" }).catch((error: unknown) => error)
    const exit = await reportFailure(thrown, { args: typed, program, streams, tty: false })
    return { exit, error: JSON.parse(streams.stderr.join("")).error }
  }

  it("**names the group's commands and the search it meant**, quoted for a shell, without running it", async () => {
    const { exit, error } = await unknown(["search", "MBA", "it's", "--json", "--limit", "5"])

    expect(exit).toBe(2)
    expect(error).toMatchObject({ code: "validation_error", reason: "input.invalid" })
    expect(error.message).toMatch(
      /^unknown command 'MBA' — search has all, .+; to search: wcat search all 'MBA it'\\''s'$/,
    )
    expect(error.next).toEqual([
      expect.objectContaining({
        command: "search all",
        args: { query: "MBA it's" },
        line: "wcat search all 'MBA it'\\''s'",
      }),
    ])
  })

  it("keeps the account group the command line named", async () => {
    const { error } = await unknown(["search", "MBA"], ["all", "search", "MBA"])

    expect(error.next[0].line).toBe("wcat all search all 'MBA'")
  })

  it("suggests no search for a near command name", async () => {
    const { error } = await unknown(["search", "alll"])

    expect(error.message).toMatch(/^unknown command 'alll' \(Did you mean all\?\) — search has all, /)
    expect(error.next).toBeUndefined()
  })
})
