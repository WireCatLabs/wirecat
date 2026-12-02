import { DEAL_KINDS, type DealKind, deniedKindsOf, environmentOf, type LeftOut } from "@wirecat/cli-core"
import type { Command } from "commander"
import { memoLevels } from "../mcp/permissions.js"

/**
 * The CRM kinds wcat's permissions deny, an MCP server's `--permission` included: what `search all`, the contexts
 * and `relationships list` leave out (SEC-151).
 */
export const deniedCrm = (command: Command, env: NodeJS.ProcessEnv): LeftOut<DealKind>[] =>
  deniedKindsOf(memoLevels(env, environmentOf(command).agent?.overrides ?? []), DEAL_KINDS, "wcat's permissions")

export const deniedCrmKinds = (command: Command, env: NodeJS.ProcessEnv): DealKind[] =>
  deniedCrm(command, env).map(({ kind }) => kind)

/** The CRM files' and activities' text wcat's permissions deny, under the keys the CRM CLIs use. */
export const deniedCrmText = (command: Command, env: NodeJS.ProcessEnv): LeftOut<"crm_file" | "crm_activity">[] =>
  deniedKindsOf(
    memoLevels(env, environmentOf(command).agent?.overrides ?? []),
    ["crm_file", "crm_activity"],
    "wcat's permissions",
  )
