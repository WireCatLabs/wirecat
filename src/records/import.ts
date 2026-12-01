import { CliError, type Streams } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import { defineQuery } from "@wirecat/cli-base/query"
import {
  environmentOf,
  type IngestError,
  LOCAL_READ,
  LOCAL_WRITE,
  listQuery,
  nativeTerms,
  recordColumns,
  recordTemplate,
  TABLE_RECORD_TYPES,
  type TablePlace,
  termField,
  typedQuery,
  withQuery,
} from "@wirecat/cli-core"
import type { Command } from "commander"
import { answers, itemAnswer, withStore } from "../answer.js"
import { importRecords, placeText, type Receipt } from "./input.js"
import { recordMappingCommands, sourceOf } from "./mapping.js"
import { recordCommands } from "./record-commands.js"

/** The review kinds of what the import proposed, as `wcat review kind:` takes them: each ref's prefix. */
const kindsOf = (proposed: readonly string[]) => [...new Set(proposed.map((ref) => ref.slice(0, ref.indexOf(":"))))]

const LOCALES = ["en", "ru", "es"]

const TEMPLATES_QUERY = defineQuery({
  entity: "records_templates",
  backend: "native",
  fields: [termField("type", "kw", "type:invoice")],
})

/** The envelope's root is `/`: an empty JSON pointer would break the answer's issue shape. */
const pointerOf = (pointer: string) => pointer || "/"

const refusedLine = (one: IngestError & { place?: TablePlace }) =>
  `refused ${one.place ? placeText(one.place) : pointerOf(one.pointer)}: ${one.message} (${one.code})`

export const receiptText = (receipt: Receipt): string =>
  [
    `${receipt.dryRun ? "would import" : "imported"} ${receipt.source?.batchId ?? "nothing"}: ` +
      `${receipt.created} created, ${receipt.updated} updated, ${receipt.unchanged} unchanged, ` +
      `${receipt.deleted} deleted, ${receipt.refused} refused`,
    ...(receipt.proposed.length
      ? [
          `proposed for your review (wcat review list kind:${kindsOf(receipt.proposed).join(",")}): ` +
            receipt.proposed.join(" "),
        ]
      : []),
    ...receipt.waiting.map((one) => `waiting ${one.key}: no entity yet for ${one.missing.join(", ")}`),
    ...receipt.unmatched.map(
      (one) =>
        `unmatched ${one.key}: ${one.candidates.length ? `could be ${one.candidates.join(" or ")}` : one.reason}; ` +
        "you say which with wcat records link",
    ),
    ...receipt.flagged.map((one) => `changed at the source ${one.key}: ${one.entity} kept as it was`),
    ...receipt.ignored.map((one) => `kept as data only ${one.key} ${one.pointer} (${one.reason})`),
    ...(receipt.vcard ?? []).map((one) => `notice card ${one.card}: ${one.message}`),
    ...receipt.errors.map(refusedLine),
    ...(receipt.truncated ? ["the lists stop at 1000 entries each; the counts are exact"] : []),
  ].join("\n")

const HOLDS_LOCK = "a dry run holds the store's write lock and grows the write-ahead log for its length"

export const recordsCommand = (program: Command, streams: Streams, env: NodeJS.ProcessEnv): void => {
  const answered = answers(program, streams, env)
  const { print } = answered
  const records = program
    .command("records")
    .description("what a source said, kept per account; what it says about money waits for your review")
    .summary("what a source said, kept per account")

  const importing = (command: Command, dryRun: boolean | undefined) =>
    command
      .argument(
        "<path>",
        "a records envelope as JSON or JSONL (a header line, then a record per line, read as it streams); a table of " +
          "one --type: a CSV sheet or a JSON array of rows; a folder of tables (people.csv, companies.csv, " +
          "messages.csv, events.csv: each file's name gives its type), imported in one run; a vCard address book " +
          "(.vcf); - for stdin",
      )
      .option(
        "--type <type>",
        `the one type a CSV sheet or JSON rows file holds, not for a folder: ${TABLE_RECORD_TYPES.join(", ")}`,
      )
      .option(
        "--account <account>",
        "the source the records are for: <provider>:<account> (sheet:rentals) or its source.account alone; " +
          "messages and events go to import:<name>; a vCard file to phone:<device> or import:<name>",
      )
      .option(
        "--region <country>",
        "the country for phone numbers without + in a vCard or a table, such as ru or gb; without it they are " +
          "kept, not matched",
      )
      .option("--json", "print JSON; --json=created,errors keeps only those fields")
      .action(
        async (
          path: string,
          given: { account?: string; dryRun?: boolean; json?: boolean; region?: string; type?: string },
        ) => {
          const account = given.account?.trim()
          if (!account)
            throw new CliError("validation_error", "name the source account the envelope is for: --account <account>", {
              param: "--account",
            })
          const receipt = await withStore(env, (store) =>
            importRecords(store, {
              file: path,
              stdin: environmentOf(program).stdin ?? process.stdin,
              account,
              dryRun: dryRun ?? given.dryRun === true,
              onIssue: (issue) => streams.diagnostic(`${refusedLine(issue)}\n`),
              ...(given.region === undefined ? {} : { region: given.region }),
              ...(given.type === undefined ? {} : { type: given.type }),
            }),
          )
          const issues = receipt.errors.map((one) => ({
            code: "validation_error" as const,
            source: one.place ? placeText(one.place) : pointerOf(one.pointer),
            reason: one.code,
          }))
          print(
            given.json,
            itemAnswer(receipt, issues.length ? { meta: { complete: false, issues } } : undefined),
            receiptText(receipt),
          )
        },
      )

  importing(
    annotate(records.command("import"), { effects: LOCAL_WRITE, output: { entity: "records_receipt" } })
      .description(
        "bring a source's records into the store, once: an envelope, a table, a folder of tables or a vCard. The " +
          "same file twice changes nothing, a lower revision is " +
          "refused, and anything that feeds money totals becomes a proposal for you, never confirmed money. Each " +
          "refusal is also printed on stderr as it happens, one line each, past the receipt's 1000",
      )
      .summary("import a source's records; money waits for your review")
      .option("--dry-run", `check and plan the import; write nothing. ${HOLDS_LOCK}`),
    undefined,
  )
  importing(
    // A dry run holds the write lock for its length, so MCP gates it as a write.
    annotate(records.command("check"), { effects: LOCAL_WRITE, output: { entity: "records_receipt" } })
      .description(
        `what records import would do with the file or folder, as its receipt, writing nothing; a folder is checked ` +
          `in one run, so a relation between its files resolves; ${HOLDS_LOCK}`,
      )
      .summary("check a records file or folder against the store; write nothing"),
    true,
  )
  const templates = records
    .command("templates")
    .description(
      "files to fill for records import: a CSV header row or a JSON envelope, one type each, messages and events " +
        "among them",
    )
    .summary("files to fill for records import")
  withQuery(
    annotate(templates.command("list"), { effects: LOCAL_READ, output: { entity: "records_templates" } }),
    TEMPLATES_QUERY,
  )
    .description("the types a sheet can hold, and their columns: whether each is required, its shape and its values")
    .summary("the types a sheet can hold, with their columns")
    .option("--json", "print JSON; --json=types keeps only those fields")
    .action((words: string[], given: { json?: boolean }) => {
      const terms = nativeTerms(
        listQuery(typedQuery(words), TEMPLATES_QUERY, "records templates list"),
        "records templates list",
      )
      const wanted = terms.get("type")?.value
      const types = TABLE_RECORD_TYPES.filter((one) => wanted === undefined || one === wanted).map((one) => ({
        type: one,
        columns: recordColumns(one),
      }))
      return print(given.json, itemAnswer({ types }), types.map((one) => one.type).join("\n"))
    })
  annotate(templates.command("show"), { effects: LOCAL_READ, output: { entity: "records_template" } })
    .description(
      "the file to fill for one type: the CSV header row (with a byte-order mark, so Excel reads it as UTF-8) or a " +
        "JSON envelope of one example record",
    )
    .summary("the CSV or JSON file to fill for one type")
    .argument("<type>", `one of ${TABLE_RECORD_TYPES.join(", ")}`)
    .option("--format <format>", "csv or json", "csv")
    // Excel in Russian or Spanish writes and expects ; between cells, because , is their decimal mark.
    .option("--locale <code>", "the language of the Excel that opens it: en takes , and ru or es take ;", "en")
    .option("--account <account>", "the source a JSON template names: <provider>:<account>, such as sheet:rentals")
    .option("--json", "print JSON; --json=text keeps only those fields")
    .action((type: string, given: { format: string; locale: string; account?: string; json?: boolean }) => {
      if (!TABLE_RECORD_TYPES.includes(type))
        throw new CliError("validation_error", `no template for ${type}: use one of ${TABLE_RECORD_TYPES.join(", ")}`, {
          param: "type",
        })
      if (given.format !== "csv" && given.format !== "json")
        throw new CliError("validation_error", "--format is csv or json", { param: "--format" })
      if (!LOCALES.includes(given.locale))
        throw new CliError("validation_error", `--locale is one of ${LOCALES.join(", ")}`, { param: "--locale" })
      const source = given.account === undefined ? undefined : sourceOf(given.account)
      const text = recordTemplate(type, given.format, {
        separator: given.locale === "en" ? "," : ";",
        ...(source ? { source } : {}),
      })
      if (given.json) return print(true, itemAnswer({ type, format: given.format, columns: recordColumns(type), text }))
      streams.data(text)
    })
  recordMappingCommands(records, program, streams, env)
  recordCommands(records, answered, (work) => withStore(env, work))
}
