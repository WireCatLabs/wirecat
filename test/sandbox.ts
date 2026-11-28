import { existsSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { delimiter, join } from "node:path"
import { assumeTerminal } from "../src/terminal.js"

// Runs after @wirecat/cli-base/testing/setup, which already points TMPDIR, HOME, XDG and the store into a sandbox.
process.env.WCAT_SYSTEMCTL = join(import.meta.dirname, "fake-systemctl.mjs")
delete process.env.WCAT_AUTO
// Set when the suite runs inside an agent's terminal; it would make every write the agent's.
delete process.env.AI_AGENT
delete process.env.CLAUDECODE
assumeTerminal({ present: true })
// An installed files CLI on the developer's PATH must never run under a test; tests that need one put test/fake-files first.
process.env.PATH = (process.env.PATH ?? "")
  .split(delimiter)
  .filter((dir) => !existsSync(join(dir, "wcat-files")))
  .join(delimiter)
// cli-core's schedules run `systemctl` (and `launchctl`) from PATH, not WCAT_SYSTEMCTL. A unit a test enables by name is
// found in the developer's own ~/.config/systemd/user: on 2026-11-28 a digest test enabled the owner's real
// wcat-schedule-morning-digest.timer. The fake comes first on PATH, so no test reaches the real one.
const fakes = mkdtempSync(join(tmpdir(), "wcat-fake-bin-"))
for (const program of ["systemctl", "launchctl"])
  writeFileSync(
    join(fakes, program),
    `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(join(import.meta.dirname, "fake-systemctl.mjs"))} "$@"\n`,
    { mode: 0o755 },
  )
process.env.WCAT_FAKE_BIN = fakes
process.env.PATH = [fakes, process.env.PATH].join(delimiter)
