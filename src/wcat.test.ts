import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { describeProgram } from "@wirecat/cli-base/commands"
import { runWcat, WIRECAT_COMMANDS } from "@wirecat/cli-base/wcat"
import { buildManifest, manifestText } from "@wirecat/cli-base/wcat/manifest"
import { expect, it } from "vitest"
import { createProgram } from "./program.js"
import { WCAT } from "./wcat.js"

const root = new URL("../", import.meta.url)

it("builds the shipped WireCat manifest from wcat's own commands, identity and permission keys", () => {
  const manifest = buildManifest({
    identity: WCAT,
    commands: describeProgram(createProgram({ env: process.env, streams: captureStreams() })),
    pkg: JSON.parse(readFileSync(new URL("package.json", root), "utf8")),
    skills: true,
  })
  expect(manifestText(manifest)).toBe(readFileSync(new URL("contracts/wirecat.json", root), "utf8"))
  expect(WCAT.permissionOf?.(["facts", "remove"])).toBe("facts.remove")
  expect(WCAT.permissionOf?.([])).toBeNull()
})

// Only the words on cli-base's list go to wcat-wirecat ahead of a `wcat-<word>` program; a command left off it was
// unreachable through the launcher up to cli-base 3.2.6 (recordings, 2026-12-04).
it.skipIf(process.platform === "win32")(
  "reaches every top-level command through the wcat launcher, ahead of any wcat-<word> program",
  async () => {
    const words = describeProgram(createProgram({ env: process.env, streams: captureStreams() })).map(
      (command) => command.name,
    )
    expect(words.filter((word) => !(WIRECAT_COMMANDS as readonly string[]).includes(word))).toEqual([])

    const bin = mkdtempSync(join(tmpdir(), "wcat-reach-"))
    const program = (name: string, body: string) =>
      writeFileSync(join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 })
    program("wcat-wirecat", `printf "%s" "$1" > ${JSON.stringify(join(bin, "first"))}`)
    let said = ""
    const io = { write: (text: string) => (said += text) }
    for (const word of words) {
      program(`wcat-${word}`, "exit 9")
      expect(await runWcat([word, "--help"], { env: { PATH: bin }, platform: "linux", stdout: io, stderr: io })).toBe(0)
      expect(readFileSync(join(bin, "first"), "utf8")).toBe(word)
    }
    expect(said).toBe("")
  },
)

// pnpm 10 and later and npm 12 skip a package's install scripts unless the owner approves them, and warn.
it("declares no install script, so a global install runs nothing and warns about nothing", () => {
  const { scripts } = JSON.parse(readFileSync(new URL("package.json", root), "utf8"))
  expect(Object.keys(scripts).filter((name) => /^(pre|post)?install$/.test(name))).toEqual([])
})
