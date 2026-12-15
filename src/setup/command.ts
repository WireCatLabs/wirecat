import { CliError, type Streams } from "@wirecat/cli-base"
import { annotate, customizeSharedCommand } from "@wirecat/cli-base/commands"
import { installSkill, type SkillTarget } from "@wirecat/cli-base/skill"
import { findOnPath } from "@wirecat/cli-base/wcat"
import {
  AGENTS,
  type Agent,
  DEFAULT_TEXT_MODEL,
  downloadTextModel,
  FETCH,
  sharedCommandTemplate,
  textModels,
} from "@wirecat/cli-core"
import { type Command, Option } from "commander"
import { answers, itemAnswer } from "../answer.js"
import { APP } from "../app.js"
import { askPerson } from "../author.js"
import { SHELL_OVERRIDES } from "../contract-overrides.js"
import { removeMemoSkills } from "../migrate/skill.js"
import { FILES_PROGRAM } from "../run/files.js"
import { terminalOf } from "../terminal.js"

const SKILL = new URL("../../skills/wcat/SKILL.md", import.meta.url)
const FILES_INSTALL = "npm install -g @wirecat/files-cli"
const RERANKER = { id: "mmarco", megabytes: 136 }
const NONE = "none"

type Options = { model?: string; agent?: Agent; json?: boolean }

const megabytes = (model: { files: readonly { bytes: number }[] }) =>
  Math.round(model.files.reduce((sum, file) => sum + file.bytes, 0) / 1_000_000)

/** A person at a terminal who did not ask for JSON; anyone else is never asked, so a run never waits on a question. */
const asks = (command: Command, json: boolean | undefined) => terminalOf(command).present && json !== true

const modelFor = async (command: Command, options: Options, env: NodeJS.ProcessEnv, say: (line: string) => void) => {
  const id = options.model ?? DEFAULT_TEXT_MODEL
  if (id === NONE) return undefined
  const model = textModels(env).find((known) => known.id === id)
  if (!model)
    throw new CliError(
      "validation_error",
      `unknown model ${id} — one of ${[...textModels(env).map((known) => known.id), NONE].join(", ")}`,
    )
  const size = `${model.id} (${megabytes(model)} MB) and the reranker ${RERANKER.id} (${RERANKER.megabytes} MB)`
  if (options.model !== undefined || !asks(command, options.json)) {
    say(`      downloading ${size}; \`wcat setup --model none\` skips it`)
    return model.id
  }
  const answer = (await askPerson(command, `      Download ${size} now? [Y/n] `)) ?? ""
  return /^\s*(y(es)?)?\s*$/i.test(answer) ? model.id : undefined
}

const agentFor = async (command: Command, options: Options): Promise<Agent> => {
  if (options.agent) return options.agent
  if (!asks(command, options.json)) return NONE
  const answer =
    ((await askPerson(command, `      Agent skill for [codex/cursor/claude/gemini/all/none] (none): `)) ?? "")
      .trim()
      .toLowerCase() || NONE
  const agent = AGENTS.find((known) => known === answer)
  if (agent === undefined)
    throw new CliError("validation_error", `unknown agent — choose ${AGENTS.join(", ")} with --agent`)
  return agent
}

const setupDefinition = (program: Command, streams: Streams, env: NodeJS.ProcessEnv) =>
  annotate(program.createCommand("setup"), {
    effects: FETCH,
    lifetime: "interactive",
    mcp: false,
    examples: ["wcat setup", "wcat setup --agent claude", "wcat setup --model none --agent codex"],
  })
    .description("download the search models and connect your agent")
    .addHelpText(
      "after",
      "\nAt a terminal it asks before each step. Without one it downloads the search models, printing progress on " +
        "stderr, and installs no skill unless --agent names one.\n",
    )
    .addOption(
      new Option(
        "--model <model>",
        `the search model to download with the reranker; asks at a terminal, otherwise ${DEFAULT_TEXT_MODEL}; none downloads nothing`,
      ),
    )
    .addOption(
      new Option("--agent <agent>", "install the skill for this agent; asks at a terminal, otherwise none").choices(
        AGENTS,
      ),
    )
    .option("--json", "print JSON")
    .action(async function (this: Command) {
      const options = this.opts<Options>()
      const say = (line: string) => streams.diagnostic(line)
      say("wcat setup — search models, then your agent's skill. Your notes and chats come in with sync.")

      say("\n[1/2] Search models")
      const chosen = await modelFor(this, options, env, say)
      if (chosen === undefined) say("      skipped — `wcat setup` or `wcat models download <model>` fetches them later")
      else {
        await downloadTextModel(chosen, { env, progress: (line) => say(`      ${line}`) })
        say(`      ✓ ${chosen} and ${RERANKER.id}`)
      }

      say("\n[2/2] Agent skill")
      const agent = await agentFor(this, options)
      const targets: readonly SkillTarget[] =
        agent === "all" ? ["claude", "agents"] : [agent === "claude" ? "claude" : "agents"]
      const written = agent === NONE ? [] : installSkill(APP, SKILL, { targets, env })
      if (agent !== NONE) removeMemoSkills(env)
      say(agent === NONE ? "      skipped — `wcat skill install` adds it later" : `      ✓ ${agent}`)

      // Notes folders belong to the files CLI, a package of its own: name its install when it is not there.
      const files =
        findOnPath(FILES_PROGRAM, { env, platform: process.platform })[0] === undefined ? { files: FILES_INSTALL } : {}
      const answer = {
        models: chosen === undefined ? null : { model: chosen, reranker: RERANKER.id },
        agent: { name: agent, written },
        next: {
          ...files,
          folder: "files folders add <notes folder>",
          notes: "wcat sync --only notes",
          search: 'wcat search all "<question>"',
        },
      }
      const steps = [...Object.values(files), answer.next.folder, answer.next.notes].map((step) => `\`${step}\``)
      answers(program, streams, env).print(
        options.json,
        itemAnswer(answer),
        `✓ wcat is ready${chosen === undefined ? "" : ` — ${chosen} searches by meaning`}\n` +
          `Next: ${steps.join(", ")}, then \`${answer.next.search}\``,
      )
    })

export const setupCommand = (program: Command, streams: Streams, env: NodeJS.ProcessEnv): void => {
  program.addCommand(
    customizeSharedCommand(
      sharedCommandTemplate(APP, "setup"),
      "wcat has no account to link: its setup downloads the search models and installs the agent skill.",
      () => setupDefinition(program, streams, env),
      SHELL_OVERRIDES.setup,
    ),
  )
}
