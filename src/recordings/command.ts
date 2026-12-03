import type { Streams } from "@wirecat/cli-base"
import { overrideSharedContract, recordingsCommand as sharedRecordingsCommand } from "@wirecat/cli-core"
import type { Command } from "commander"
import { answers } from "../answer.js"
import { APP } from "../app.js"

const leaves = (command: Command): Command[] =>
  command.commands.length === 0 ? [command] : command.commands.flatMap(leaves)

/** cli-core's `recordings`: the owner's rules for recorded calls and meetings, in the shared store; changes are his. */
export const recordingsCommand = (program: Command, streams: Streams, env: NodeJS.ProcessEnv): void => {
  const { print } = answers(program, streams, env)
  const recordings = sharedRecordingsCommand(APP, {
    env: () => env,
    output: (body, command) => print(command.optsWithGlobals<{ json?: boolean }>().json, body),
    diagnostic: (line) => streams.diagnostic(line),
  })
  for (const one of leaves(recordings))
    overrideSharedContract(
      one,
      "wcat's output flag is command-local because this provider does not use the messenger program shell.",
      (command) => {
        command.option("--json", "print JSON")
      },
    )
  program.addCommand(recordings)
}
