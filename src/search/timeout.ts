import { CliError } from "@wirecat/cli-base"

export const SEARCH_TIMEOUT_ENV = "WCAT_SEARCH_TIMEOUT"

// startCli reads the value from the arguments before commander parses them, so the option needs no parser.
export const SEARCH_TIMEOUT_HELP = `give up on the search after this — 90s, 2m; 0 for no limit (default: ${SEARCH_TIMEOUT_ENV}, else 60s)`

const DURATION = /^(\d+)(ms|s|m|h)$/
const UNIT_MS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 }

/**
 * cli-core's parseDuration, plus zero for no limit. A copy: the deadline is read before the program loads, and
 * cli-core's root would load its whole command tree before the SQLite swap.
 */
export const searchTimeoutMs = (value: string, source: string): number | undefined => {
  const match = DURATION.exec(value.trim())
  if (value.trim() === "0") return undefined
  if (!match?.[1] || !match[2])
    throw new CliError(
      "validation_error",
      `${source} takes a duration with a unit — 90s, 2m or 1h — or 0 for no limit, not "${value}"`,
      { param: source },
    )
  const ms = Number(match[1]) * (UNIT_MS[match[2]] ?? 0)
  return ms === 0 ? undefined : ms
}
