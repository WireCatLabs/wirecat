import { CliError, createRenderer, type Streams } from "@wirecat/cli-base"
import {
  annotate,
  type CommandInfo,
  commandsDocument,
  customizeSharedCommand,
  flatten,
  hasSharedContract,
} from "@wirecat/cli-base/commands"
import { writes } from "@wirecat/cli-base/standards"
import {
  addContractInfo,
  commandsText,
  DISCOVERY_DESCRIPTIONS,
  type DiscoveredCommand,
  environmentOf,
  type HelpSection,
  inSection,
  NO_EFFECTS,
  notLocalPaths,
  sharedCommandTemplate,
} from "@wirecat/cli-core"
import type { Command } from "commander"
import { APP } from "../app.js"
import { SHELL_OVERRIDES } from "../contract-overrides.js"
import { VERSION } from "../version.js"

/** The major version of the JSON wcat's commands print; raise it when a field is removed or renamed. */
export const CONTRACT = 4

const commandsCommandDefinition = (program: Command, streams: Streams): void => {
  notLocalPaths(annotate(program.command("commands"), { effects: NO_EFFECTS }), "path")
    .argument("[path...]", "one command, such as tags add")
    .description(DISCOVERY_DESCRIPTIONS.commands)
    .option("--json", "print JSON; --json=id,title keeps only those fields")
    .action((path: string[], options: { json?: boolean }) => {
      const annotateAvailability = (commands: readonly CommandInfo[], parent: Command): DiscoveredCommand[] =>
        commands.map((info) => {
          const own = parent.commands.find((child) => child.name() === info.name)
          return {
            ...info,
            availability: environmentOf(program).discoveryAvailability?.(info),
            ...(own && hasSharedContract(own) && info.origin !== "generated" ? { origin: "cli-core" as const } : {}),
            commands: own ? annotateAvailability(info.commands, own) : [...info.commands],
          }
        })
      const plain = commandsDocument(program, { cli: "wcat", version: VERSION, contract: CONTRACT })
      const document = { ...plain, commands: annotateAvailability(plain.commands, program) }
      const answer = path.length ? scoped(document, path) : document
      if (options.json) createRenderer({ format: "json", color: false, streams }).result(answer)
      else {
        const found = path.length ? flatten(document.commands).find((item) => same(item.path, answer.scope)) : undefined
        // Every command at once is some 37,000 characters; the top level points to each group's own list.
        const shown = found ? [found] : document.commands.map(groupLine)
        streams.data(`${commandsText(program, shown, found?.path)}${found ? "" : `\n${GROUPS_HINT}\n`}`)
      }
    })
}

const writesAny = (info: DiscoveredCommand): boolean =>
  (info.commands.length === 0 || info.runnable === true) && (info.effects === undefined || writes(info.effects))
    ? true
    : info.commands.some(writesAny)

/** A group as one line, marked (writes) only when one of its commands changes something. */
const groupLine = (info: DiscoveredCommand): DiscoveredCommand => ({
  ...info,
  commands: [],
  ...(info.commands.length > 0 && !writesAny(info) ? { effects: NO_EFFECTS } : {}),
})

const GROUPS_HINT = "A group's commands: wcat commands <group>, such as wcat commands search."

const scoped = (document: ReturnType<typeof commandsDocument>, path: string[]) => {
  const all = flatten(document.commands)
  const found = all.find((item) => item.path.join(" ") === path.join(" "))
  if (!found) throw new CliError("not_found", "command path was not found")
  const inheritedOptions = all
    .filter((item) => item.path.length < path.length && item.path.every((word, index) => word === path[index]))
    .filter((item) => item.options.length > 0)
    .map((item) => ({ path: item.path, options: item.options }))
  return { ...document, scope: found.path, inherited_options: inheritedOptions, commands: [found] }
}

const same = (a: readonly string[], b: readonly string[] | undefined) => a.join(" ") === b?.join(" ")

// cli-core places its own groups (search, tags, tasks, meetings, mcp, skill…); these are wcat's.
const SECTIONS: [string, HelpSection][] = [
  ["context", "read"],
  ["show", "read"],
  ["documents", "read"],
  ["events", "read"],
  ["agents", "read"],
  ["answers", "read"],
  ["memories", "write"],
  ["facts", "write"],
  ["actions", "write"],
  ["review", "write"],
  ["organizations", "organise"],
  ["owner", "organise"],
  ["invoices", "organise"],
  ["orders", "organise"],
  ["deals", "organise"],
  ["leads", "organise"],
  ["pipelines", "organise"],
  ["stages", "organise"],
  ["payments", "organise"],
  ["products", "organise"],
  ["contracts", "organise"],
  ["subscriptions", "organise"],
  ["wallets", "organise"],
  ["transactions", "organise"],
  ["records", "organise"],
  ["projects", "organise"],
  ["people", "organise"],
  ["bots", "organise"],
  ["relationships", "organise"],
  ["reminders", "organise"],
  ["vocabulary", "organise"],
  ["sync", "automate"],
  ["jobs", "automate"],
  ["digest", "automate"],
  ["recordings", "automate"],
  ["setup", "setup"],
  ["groups", "setup"],
  ["config", "setup"],
  ["domain-lists", "setup"],
]

/** Where `wcat commands` lists each group; run after every command is added. */
export const placeInSections = (program: Command): void => {
  for (const [path, section] of SECTIONS) {
    let command: Command | undefined = program
    for (const name of path.split(" ")) command = command?.commands.find((child) => child.name() === name)
    if (!command) throw new Error(`no command to place in a section: ${path}`)
    inSection(command, section)
  }
}

export const commandsCommand = (program: Command, streams: Streams): void => {
  customizeSharedCommand(
    sharedCommandTemplate(APP, "commands"),
    "wcat binds discovery to its command-local JSON renderer and scoped stored-data document format.",
    () => {
      commandsCommandDefinition(program, streams)
      addContractInfo(program, (value) => streams.data(JSON.stringify(value)))
      const command = program.commands.find((command) => command.name() === "commands")
      if (!command) throw new Error("discovery builder did not install its command")
      return command
    },
    SHELL_OVERRIDES.commands,
  )
}
