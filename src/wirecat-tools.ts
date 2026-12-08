import { WIRECAT_TOOLS } from "@wirecat/cli-core"

/** Another WireCat tool's folder name and variable prefix, as cli-core lists them, so a renamed prefix follows core. */
export const wirecatTool = (command: string): { command: string; appName: string; envPrefix: string } => {
  const tool = WIRECAT_TOOLS.find((one) => one.command === command)
  if (!tool) throw new Error(`${command} is not in cli-core's WIRECAT_TOOLS`)
  return { command, appName: tool.appName, envPrefix: tool.envPrefix }
}

/**
 * A schedule saved before its tool moved to the `WC` prefix still names `TG_PROFILE`; the tool now reads only
 * `WCTG_PROFILE`. The same per-tool move cli-core makes when it runs the schedule (`withCurrentEnvNames`, not
 * exported), so a catch-up run and the sync health see what the timer runs. A new name already there wins.
 */
export const withCurrentEnvNames = (environment: Record<string, string>, envPrefix: string): Record<string, string> => {
  const legacy = WIRECAT_TOOLS.find((one) => one.envPrefix === envPrefix)?.legacyEnvPrefix
  if (!legacy) return environment
  const renamed = (name: string) => (name.startsWith(`${legacy}_`) ? `${envPrefix}${name.slice(legacy.length)}` : name)
  return Object.fromEntries(
    Object.entries(environment).flatMap(([name, value]) => {
      const now = renamed(name)
      return now !== name && environment[now] !== undefined ? [] : [[now, value]]
    }),
  )
}
