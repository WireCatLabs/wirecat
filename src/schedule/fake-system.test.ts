import { readFileSync } from "node:fs"
import { join } from "node:path"
import { thisMachine } from "@wirecat/cli-core"
import { expect, it } from "vitest"

it.skipIf(process.platform === "win32")(
  "runs cli-core's systemctl from the test sandbox, never the machine's",
  async () => {
    const log = join(process.env.WCAT_FAKE_BIN ?? "", "calls.log")
    const env: NodeJS.ProcessEnv = { ...process.env, WCAT_SYSTEMCTL_LOG: log }
    const ran = await thisMachine().run(["systemctl", "--user", "enable", "--now", "wcat-schedule-x.timer"], env)
    expect(ran.code).toBe(0)
    expect(readFileSync(log, "utf8")).toBe("--user enable --now wcat-schedule-x.timer\n")
    expect((env.PATH ?? "").split(":")[0]).toBe(process.env.WCAT_FAKE_BIN)
  },
)
