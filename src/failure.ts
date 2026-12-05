import {
  CliError,
  errorObjectOf,
  errorRecordOf,
  exitCodeOfError,
  type FailureContext,
  mcpErrorResult,
  renderError,
  type Streams,
} from "@wirecat/cli-base"
import { metaOf } from "@wirecat/cli-base/commands"
import type { NextStep } from "@wirecat/cli-base/standards"
import {
  agentResult,
  commandWords,
  failureContext,
  judgedEffects,
  liftProfile,
  storeBusy,
  storeDamaged,
} from "@wirecat/cli-core"
import { type Command, CommanderError } from "commander"
import { ValiError } from "valibot"
import { APP } from "./app.js"
import { interactiveOf, optionsOf } from "./terminal.js"

const context: FailureContext = failureContext(APP.errors)

export const recognisable = (error: unknown): unknown => {
  if (error instanceof CommanderError)
    return new CliError("validation_error", error.message.replace(/^error: /, ""), { reason: "input.invalid" })
  if (error instanceof ValiError) {
    const [issue] = error.issues
    const param = issue?.path?.map((item: { key: unknown }) => String(item.key)).join(".")
    return new CliError("validation_error", issue?.message ?? "the input is not valid", {
      reason: "input.invalid",
      ...(param ? { param } : {}),
    })
  }
  return storeBusy(storeDamaged(error, `${APP.command} store recover`))
}

export const errorObject = (error: unknown) => errorObjectOf(recognisable(error), context)

/** The same object as `--json` prints on stderr, as MCP's `isError` answer, with hidden characters shown. */
export const mcpFailure = (error: unknown) => agentResult(mcpErrorResult(errorObject(error)))

const commandOf = (program: Command | undefined, args: readonly string[]) => {
  const path: string[] = []
  let at = program
  for (const arg of args) {
    if (arg.startsWith("-")) continue
    const child: Command | undefined = at?.commands.find((command) => command.name() === arg)
    if (!child) break
    path.push(child.name())
    at = child
  }
  return { name: path.join(" ") || "wcat", command: path.length ? at : undefined }
}

/** Parse failures reach the handler as `CommanderError` instead of Commander's own text and exit. */
export const throwParseFailures = (program: Command): void => {
  program.exitOverride().configureOutput({ outputError: () => undefined })
  for (const command of program.commands) throwParseFailures(command)
}

const shellQuoted = (text: string) => `'${text.replaceAll("'", `'\\''`)}'`

/**
 * An unknown word right after a command group: the group's commands, and when it has `all <query...>`, the search
 * an agent most likely meant (`wcat search MBA` → `wcat search all 'MBA'`). Never run, only told.
 */
const unknownSubcommand = (error: unknown, program: Command | undefined, args: readonly string[]) => {
  if (!(error instanceof CommanderError) || error.code !== "commander.unknownCommand" || !program) return undefined
  const message = recognisable(error) as CliError
  const { profile: group, rest } = liftProfile([...args], commandWords(program))
  const { name: path, command } = commandOf(program, rest)
  const commands = command
    ? program
        .createHelp()
        .visibleCommands(command)
        .filter((one) => one.name() !== "help")
    : []
  if (!command || commands.length === 0) return undefined
  const listed = `${message.message.replace(/\s*\n\s*/g, " ")} — ${path} has ${commands.map((one) => one.name()).join(", ")}`
  const all = commands.find((one) => one.name() === "all")
  const query = all?.registeredArguments.at(-1)
  const unknown = /unknown command '([^']+)'/.exec(message.message)?.[1]
  const from = unknown === undefined ? [] : rest.slice(Math.max(0, rest.indexOf(unknown)))
  const end = from.findIndex((token) => token.startsWith("-"))
  const words = (end === -1 ? from : from.slice(0, end)).join(" ")
  const failure = (text: string) => new CliError("validation_error", text, { reason: "input.invalid" })
  if (!all || !query?.variadic || words === "" || listed.includes("(Did you mean"))
    return { failure: failure(listed), next: [] }
  const line = [APP.command, group, path, "all", shellQuoted(words)].filter(Boolean).join(" ")
  const next: NextStep = {
    kind: "command",
    step: "command.group-all",
    command: `${path} all`,
    args: { [query.name()]: words },
    line,
    why: `${path} is a group; ${path} all searches`,
    safe_to_auto_execute: false,
  }
  return { failure: failure(`${listed}; to search: ${line}`), next: [next] }
}

export interface ReportOptions {
  /** The arguments after the program name. */
  args: readonly string[]
  /** Names the failed command in the `--debug` record. */
  program?: Command
  streams: Streams
  tty: boolean
}

/** One error object on stderr, `✗ message` at a terminal; returns the exit code. */
export const reportFailure = (error: unknown, { args, program, streams, tty }: ReportOptions) => {
  const hinted = unknownSubcommand(error, program, args)
  const failure = hinted?.failure ?? recognisable(error)
  const flags = optionsOf(args)
  const failed = commandOf(program, flags)
  const effects = judgedEffects(failed.command && metaOf(failed.command).effects)
  const built = errorObjectOf(failure, { ...context, ...(effects ? { effects } : {}) })
  const object = hinted?.next.length ? { ...built, error: { ...built.error, next: hinted.next } } : built
  const record = flags.includes("--debug")
    ? errorRecordOf(failure, object, { command: failed.name, service: APP.command, version: APP.version })
    : undefined
  streams.diagnostic(
    renderError(object, { cli: APP.command, interactive: interactiveOf(args, tty), ...(record ? { record } : {}) }),
  )
  return exitCodeOfError(object)
}
