import { notificationsCommand, overrideSharedContract, runsCommand, systemEventsCommand } from "@wirecat/cli-core"
import type { Command } from "commander"
import { APP } from "./app.js"

const REASON = "wcat's output flag is command-local because this provider does not use the messenger program shell."

const leaves = (command: Command): Command[] =>
  command.commands.length === 0 ? [command] : command.commands.flatMap(leaves)

/** cli-core's runs, system-events and notifications, with the output flag on each command, as wcat has it. */
export const addSharedUpkeep = (program: Command) => {
  for (const shared of [runsCommand(APP), systemEventsCommand(APP), notificationsCommand(APP)]) {
    program.addCommand(shared)
    for (const one of leaves(shared))
      overrideSharedContract(one, REASON, (command) => {
        // A stream has no single JSON answer: `system-events watch` refuses --json and prints one event per line.
        if (command.name() === "watch") command.option("--jsonl", "print one JSON object per line")
        else command.option("--json", "print JSON")
      })
  }
}
