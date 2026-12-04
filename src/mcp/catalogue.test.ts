import { captureStreams } from "@wirecat/cli-base"
import { describeProgram, optionMetaOf } from "@wirecat/cli-base/commands"
import { ownCatalogue } from "@wirecat/cli-core/testing"
import type { Command } from "commander"
import { describe, expect, it } from "vitest"
import { createProgram } from "../program.js"
import { commandCatalogue, MCP_EXCLUSIONS } from "./catalogue.js"

describe("**--from-app never reaches an agent** (owner 2026-12-04: MCP is the boundary)", () => {
  const program = createProgram({ env: process.env, streams: captureStreams() })
  const pathOf = (command: Command): string =>
    command.parent?.parent ? `${pathOf(command.parent)} ${command.name()}` : command.name()
  const owners = (function walk(command: Command): Command[] {
    return [
      ...(command.options.some((option) => option.long === "--from-app") ? [command] : []),
      ...command.commands.flatMap(walk),
    ]
  })(program)

  it("is taken by the owner's decisions, wcat's own and the shared ones", () => {
    const paths = owners.map(pathOf)
    for (const path of ["people links resolve", "organizations unmerge", "digest remove", "models ai set"])
      expect(paths).toContain(path)
  })

  it("is hidden from help and `commands --json`, and off MCP, on every command that takes it", () => {
    for (const command of owners) {
      const option = command.options.find((one) => one.long === "--from-app")
      expect(option?.hidden, pathOf(command)).toBe(true)
      expect(option && optionMetaOf(option).mcp, pathOf(command)).toBe(false)
      expect(command.helpInformation(), pathOf(command)).not.toContain("--from-app")
    }
    expect(JSON.stringify(describeProgram(program))).not.toContain("--from-app")
  })

  it("is in no MCP tool's input", () => {
    const { tools } = commandCatalogue(process.env, createProgram)
    expect(tools.length).toBeGreaterThan(0)
    for (const tool of tools) expect(Object.keys(tool.input.entries), tool.command).not.toContain("from_app")
  })
})

it("pins wcat's own commands over MCP and whether each reads or writes", async () => {
  const program = createProgram({ env: process.env, streams: captureStreams() })
  const catalogue = ownCatalogue(program, { exclude: MCP_EXCLUSIONS.map(({ path }) => path) })
  await expect(`${JSON.stringify(catalogue, null, 2)}\n`).toMatchFileSnapshot("../../contracts/mcp-catalogue.json")
})
