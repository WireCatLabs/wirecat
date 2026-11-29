import { CliError } from "@wirecat/cli-base"
import type { Command } from "commander"

/**
 * Commands whose one argument is a reference under its own name; a plain id (`actions show <id>`) is not one. Agents call them with `ref`, as `show` names it (55
 * calls of `documents show` and 6 of `messages show` in one evaluation run), so `ref` and `--ref` mean the same.
 * cli-core's shared commands (`tasks show`, `meetings show`, `meetings passage`) take it from cli-core.
 */
export const REF_ALIASED = [
  "documents show",
  "messages show",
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

const commandAt = (program: Command, path: string) => {
  let at: Command | undefined = program
  for (const word of path.split(" ")) at = at?.commands.find((one) => one.name() === word)
  if (!at) throw new Error(`no command ${path} to give --ref`)
  return at
}

export const aliasRefs = (program: Command): void => {
  for (const path of REF_ALIASED) {
    const command = commandAt(program, path)
    const [argument] = command.registeredArguments
    if (!argument) throw new Error(`${path} takes no argument to alias`)
    const name = argument.name()
    argument.argOptional()
    argument.description = `${argument.description}; give it here or as --ref`
    command.option("--ref <ref>", `the same as <${name}>`)
    command.hook("preAction", (_, run) => {
      const ref = run.getOptionValue("ref") as string | undefined
      const given = run.processedArgs[0] as string | undefined
      if (ref !== undefined && given !== undefined && ref !== given)
        throw new CliError("validation_error", `give <${name}> or --ref, not both`, { param: "--ref" })
      if (ref === undefined && given === undefined)
        throw new CliError("validation_error", `missing required argument '${name}'`, { param: name })
      if (given === undefined) run.processedArgs[0] = ref
    })
  }
}
