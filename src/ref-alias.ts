import { CliError } from "@wirecat/cli-base"
import type { Command } from "commander"
import * as v from "valibot"

/**
 * Commands whose one argument is a reference under its own name; a plain id (`actions show <id>`) is not one. Agents call them with `ref`, as `show` names it (55
 * calls of `documents show` and 6 of `messages show` in one evaluation run), so over MCP `ref` means the same.
 * The command line keeps the argument alone, as cli-core's own show commands do; cli-core's MCP catalogue gives `ref`
 * to those it knows (`documents show`, `messages show`, `people show`, `organizations show`), and this to the rest.
 */
export const REF_ALIASED = [
  "documents show",
  "messages show",
  "messages list",
  "people show",
  "bots show",
  "organizations show",
  "projects annotations show",
  "pipelines show",
  "products show",
  "contracts show",
  "subscriptions show",
  "wallets show",
  "transactions show",
  "records show",
  "review show",
] as const

type Input = v.StrictObjectSchema<v.ObjectEntries, undefined>
type Args = Record<string, unknown>

const commandAt = (program: Command, path: readonly string[]) => {
  let at: Command | undefined = program
  for (const word of path) at = at?.commands.find((one) => one.name() === word)
  if (!at) throw new Error(`no command ${path.join(" ")} to give ref`)
  return at
}

/** A command's MCP input with `ref` beside its reference argument, and the arguments mapped back to that argument. */
export const refAliased = (program: Command, path: readonly string[], input: Input) => {
  const same = { input, args: (given: Args) => given }
  if (!(REF_ALIASED as readonly string[]).includes(path.join(" ")) || "ref" in input.entries) return same
  const [argument] = commandAt(program, path).registeredArguments
  if (!argument) throw new Error(`${path.join(" ")} takes no argument to alias`)
  const name = argument.name().replaceAll("-", "_")
  // The catalogue leaves out every field named like a shared flag it omits (`--record`), `records show <record>` too.
  const own = input.entries[name] ?? v.pipe(v.string(), v.description(argument.description))
  const ref = v.pipe(v.string(), v.description(`the ref an answer gave, in place of ${name}; one of the two is needed`))
  return {
    input: v.strictObject({ ...input.entries, [name]: v.optional(own), ref: v.optional(ref) }),
    args: ({ ref: alias, ...given }: Args) => {
      const named = given[name]
      if (alias !== undefined && named !== undefined && alias !== named)
        throw new CliError("validation_error", `${path.join(" ")}: give "${name}" or "ref", not both`, { param: "ref" })
      if (alias === undefined && named === undefined)
        throw new CliError("validation_error", `${path.join(" ")}: "${name}" or "ref" is required`, { param: name })
      return named === undefined ? { ...given, [name]: alias } : given
    },
  }
}
