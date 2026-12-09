import { CliError } from "@wirecat/cli-base"
import { metaOf } from "@wirecat/cli-base/commands"
import {
  changesAuthority,
  isStoreChange,
  isWritesSetting,
  readOnlyLockOf,
  readOnlyRefusal,
  setupWritesSwitches,
} from "@wirecat/cli-core"
import type { Command } from "commander"
import { APP } from "./app.js"

// cli-core 2.0.0's closed propose tier (PROPOSE_COMMANDS) still names memo's `mail findings add`; the cli-core
// release of the split names `review findings add`, and this line goes.
export const PROPOSES_HERE = "review findings add"

const pathOf = (command: Command): string => {
  const words: string[] = []
  for (let at: Command | null = command; at?.parent; at = at.parent) words.unshift(at.name())
  return words.join(" ")
}

const refusalOf = (command: Command): string | undefined => {
  const { effects, lifetime } = metaOf(command)
  // `mcp` keeps serving reads; writes remain discoverable but are refused.
  if (lifetime === "persistent") return undefined
  if (changesAuthority(command) && command.opts().check !== true) return "change what later runs may access"
  if (command.opts().allowRemote === true) return "send evidence to a model off this machine"
  if (effects?.remote === "write") return "change mail at the provider"
  if (isStoreChange(command) && pathOf(command) !== PROPOSES_HERE) return "change wcat's store or files"
  return undefined
}

/** The owner's write switches, for every tool and for wcat: off, the setting that turns them back on. */
const switchedOff = (env: NodeJS.ProcessEnv) => {
  const { all, tool } = setupWritesSwitches(env, APP.command)
  if (all && tool) return undefined
  const setting = all ? "writes" : "writes.all"
  return {
    setting,
    lock:
      `WireCat writes are off ${all ? `for ${APP.command}` : "for every tool"}; the owner turns them on with the ` +
      `switch in WireCat Desktop, or with \`${APP.command} config set ${setting} on\` at a terminal`,
  }
}

// A switch that is off must not stop the command that turns it back on; changeWrites judges who may.
const switchesWrites = (command: Command): boolean =>
  pathOf(command) === "config set" ||
  (pathOf(command) === "config unset" && command.args[0] !== undefined && isWritesSetting(command.args[0]))

/**
 * WC-PERM-12: under WCAT_READ_ONLY, or a write switch that is off, every change is refused with permission_error
 * (exit 5) before the action runs. A sync still receives, and a local write fails closed: nothing here marks one as
 * harmless.
 */
const lockOf = (env: NodeJS.ProcessEnv): string | undefined => readOnlyLockOf(APP, env) ?? switchedOff(env)?.lock

export const refuseWritesUnderLock = (program: Command, env: NodeJS.ProcessEnv): void => {
  program.hook("preAction", (_root, command) => {
    const lock = readOnlyLockOf(APP, env)
    const off = lock === undefined && !switchesWrites(command) ? switchedOff(env) : undefined
    if (lock === undefined && off === undefined) return
    const refusal = refusalOf(command)
    if (refusal === undefined) return
    if (lock !== undefined) throw readOnlyRefusal(lock, refusal)
    throw new CliError("permission_error", `${off?.lock}; it cannot ${refusal}`, {
      reason: "permission.ceiling",
      setting: off?.setting,
    })
  })
}

export const readOnly = (env: NodeJS.ProcessEnv): boolean => lockOf(env) !== undefined

export const readOnlyAvailability = (command: Command, env: NodeJS.ProcessEnv) => {
  const lock = readOnlyLockOf(APP, env) ?? (pathOf(command) === "config set" ? undefined : switchedOff(env)?.lock)
  const refusal = lock === undefined ? undefined : refusalOf(command)
  return refusal === undefined ? { available: true } : { available: false, reason: `${lock}: cannot ${refusal}` }
}
