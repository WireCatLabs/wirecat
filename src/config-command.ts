import { CliError, createRenderer, type Streams } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import {
  changeWrites,
  environmentOf,
  grantsAuthority,
  isWritesSetting,
  LOCAL_READ,
  LOCAL_WRITE,
  settingRows,
  WRITES_SETTINGS,
  writesRows,
} from "@wirecat/cli-core"
import type { Command } from "commander"
import { answers, itemAnswer } from "./answer.js"
import { APP } from "./app.js"
import { configPath, migrateConfig, rawConfig, unsetConfigKey, WCAT_SETTINGS } from "./config.js"
import { terminalOf } from "./terminal.js"

export const configCommand = (program: Command, streams: Streams, env: NodeJS.ProcessEnv): void => {
  const { print } = answers(program, streams, env)
  const config = program.command("config").description("wcat's settings file")

  // The write switches belong to the computer, in the shared config every WireCat tool reads; changeWrites decides
  // who may turn one on.
  const switchWrites = (command: Command, setting: string, value: string | undefined, json: boolean | undefined) => {
    const changed = changeWrites(APP, env, setting, value, {
      agent: environmentOf(command).agent !== undefined || env.AI_AGENT === "wcat-mcp",
      terminal: terminalOf(command).present,
    })
    print(json, itemAnswer(changed.result), `${setting} ${changed.result.value}`)
    createRenderer({ format: json ? "json" : "pretty", color: false, streams }).note(changed.note)
  }

  annotate(config.command("show"), { effects: LOCAL_READ })
    .description("every setting, its value, its default and whether the file sets it")
    .option("--json", "print JSON; --json=id,title keeps only those fields")
    .action((options: { json?: boolean }) => {
      const raw = rawConfig(env)
      const settings = settingRows(raw, WCAT_SETTINGS)
      const switches = writesRows(APP, env)
      const rows = [
        ...settings,
        ...switches.map((row) => ({
          ...row,
          description: `${row.setting === "writes" ? "wcat's writes" : "every WireCat tool's writes"}, in ${
            row.from === "default" ? "the shared config" : row.from
          }`,
        })),
      ]
      const values = rows.map((row) => `${JSON.stringify(row.value)}${row.from === "default" ? " (default)" : ""}`)
      const wide = (texts: string[]) => texts.reduce((most, text) => Math.max(most, text.length), 0)
      const [settingWidth, valueWidth] = [wide(rows.map((row) => row.setting)), wide(values)]
      const lines = rows.map(
        (row, at) => `${row.setting.padEnd(settingWidth)}  ${values[at]?.padEnd(valueWidth)}  ${row.description}`,
      )
      print(
        options.json,
        itemAnswer({ path: configPath(env), found: raw !== undefined, settings, storeSettings: switches }),
        [configPath(env), ...lines].join("\n"),
      )
    })

  grantsAuthority(annotate(config.command("set"), { effects: LOCAL_WRITE }))
    .description("turn WireCat writes on or off, for wcat or for every tool")
    .argument("<setting>", `one of: ${WRITES_SETTINGS.join(", ")}`)
    .argument("<value>", "on or off")
    .option("--json", "print JSON; --json=id,title keeps only those fields")
    .addHelpText(
      "after",
      "\nOff is always allowed. On lifts a limit, so only the owner turns it on: at a terminal or with the switch in " +
        "WireCat Desktop, never from an agent's run.",
    )
    .action(function (this: Command, setting: string, value: string, options: { json?: boolean }) {
      if (!isWritesSetting(setting))
        throw new CliError(
          "validation_error",
          `wcat config set takes ${WRITES_SETTINGS.join(" or ")}; other settings are edited in ${configPath(env)}`,
          { param: "setting" },
        )
      switchWrites(this, setting, value, options.json)
    })

  annotate(config.command("migrate"), { effects: LOCAL_WRITE })
    .description("write each setting the file lacks at its default, keeping yours")
    .option("--json", "print JSON; --json=id,title keeps only those fields")
    .action((options: { json?: boolean }) => {
      const added = migrateConfig(env)
      print(
        options.json,
        itemAnswer({ path: configPath(env), added }),
        added.length > 0
          ? `added ${added.join(", ")} to ${configPath(env)}`
          : `${configPath(env)} already has every setting`,
      )
    })

  annotate(config.command("unset"), { effects: LOCAL_WRITE })
    .description("remove one setting from the config file, even one wcat does not know")
    .argument(
      "<key>",
      "the setting's dotted path, as wcat doctor names it, e.g. permissions.memories.add; writes or writes.all turns " +
        "that switch on",
    )
    .option("--json", "print JSON; --json=id,title keeps only those fields")
    .addHelpText(
      "after",
      "\nRuns on a file with problems, so the fix wcat doctor prints works; a file that is not valid JSON is edited by hand.",
    )
    .action(function (this: Command, key: string, options: { json?: boolean }) {
      if (isWritesSetting(key)) return switchWrites(this, key, undefined, options.json)
      const removed = unsetConfigKey(key, env)
      print(
        options.json,
        itemAnswer({ key, removed, path: configPath(env) }),
        removed ? `removed ${key} from ${configPath(env)}` : `${key} is not in ${configPath(env)}`,
      )
    })
}
