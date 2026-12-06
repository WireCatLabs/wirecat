import { CliError, type Streams } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import { defineQuery } from "@wirecat/cli-base/query"
import {
  environmentOf,
  type IngestError,
  LOCAL_READ,
  LOCAL_WRITE,
  listQuery,
  type MessageStore,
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
import { FORMATS, type Format, importRecords, placeText, type Receipt } from "./input.js"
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

/** cli-core's issue for LinkedIn's Connections.csv without companies, as written from 2026-12-20. */
const SHORT_CONNECTIONS = "LinkedIn's form from 2026-12-20"

const exportLines = (receipt: Receipt) => [
  ...(receipt.timeZone ? [`times read in ${receipt.timeZone}; --timezone reads them in another zone`] : []),
  ...(receipt.export ?? []).map((one) => `notice ${one.file}${one.line ? `:${one.line}` : ""}: ${one.message}`),
  ...((receipt.export ?? []).some((one) => one.message.includes(SHORT_CONNECTIONS))
    ? [
        "hint: to keep the companies an earlier LinkedIn export gave, import this one into a separate account, " +
          "such as --account import:linkedin-2026-12",
      ]
    : []),
]

const refusedLine = (one: IngestError & { place?: TablePlace }) =>
  `refused ${one.place ? placeText(one.place) : pointerOf(one.pointer)}: ${one.message} (${one.code})`

/** An import may bring a company another source holds: the organization matcher (NEED-2964) runs after it. */
const matchedAfter = async <T extends object>(store: MessageStore, dryRun: boolean, receipt: T) => {
  if (dryRun) return receipt
  const { merged, proposed } = await store.knowledge.matchOrganizations()
  return { ...receipt, organizations: { merged: merged.length, proposed: proposed.length } }
}

export const receiptText = (receipt: Receipt): string =>
  [
    `${receipt.dryRun ? "would import" : "imported"} ${receipt.source?.batchId ?? "nothing"}: ` +
      `${receipt.created} created, ${receipt.updated} updated, ${receipt.unchanged} unchanged, ` +
      `${receipt.deleted} deleted, ${receipt.refused} refused`,
    ...(receipt.organizations?.merged || receipt.organizations?.proposed
      ? [
          `organizations: ${receipt.organizations.merged} merged as one company (wcat organizations show lists why, ` +
            `wcat organizations unmerge undoes), ${receipt.organizations.proposed} merges for your review ` +
            "(wcat review list kind:organization_merge)",
        ]
      : []),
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
    ...exportLines(receipt),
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
          "(.vcf); an export of another app, told by its files: a LinkedIn archive (zip or folder), a Google " +
          "Contacts CSV, an .ics calendar, a WhatsApp chat (.txt or zip), a phone's call log (SMS Backup & " +
          "Restore's calls .xml, or a call log CSV) or bank statements (OFX, QFX, QBO or a statement CSV); - for stdin",
      )
      .option(
        "--format <format>",
        `what the path holds, instead of telling it from its files: ${FORMATS.join(", ")}; needed for an export ` +
          "on stdin",
      )
      .option(
        "--type <type>",
        `the one type a CSV sheet or JSON rows file holds, not for a folder: ${TABLE_RECORD_TYPES.join(", ")}`,
      )
      .option(
        "--account <account>",
        "the source the records are for: <provider>:<account> (sheet:rentals) or its source.account alone; " +
          "messages and events go to import:<name>; an export of another app to import:<name>; a vCard file to " +
          "phone:<device> or import:<name>",
      )
      .option(
        "--region <country>",
        "the country for phone numbers without + in a vCard, a Google Contacts CSV, a WhatsApp chat, a call log or " +
          "a table, such as ru or gb; without it they are kept, not matched",
      )
      .option("--me <name>", "a WhatsApp chat: your name as the chat writes it, so your messages are outgoing")
      .option(
        "--date-order <order>",
        "a WhatsApp chat, a call log CSV or a statement CSV whose dates cannot tell: dmy (day first) or mdy (month " +
          "first); never guessed",
      )
      .option(
        "--timezone <zone>",
        "a WhatsApp chat or a call log CSV: the zone its times were written in, such as Europe/Madrid; this " +
          "machine's by default",
      )
      .option(
        "--currency <code>",
        "a statement CSV with no currency column: its currency, such as EUR; OFX names its own",
      )
      .option("--json", "print JSON; --json=created,errors keeps only those fields")
      .action(
        async (
          path: string,
          given: {
            account?: string
            dryRun?: boolean
            json?: boolean
            region?: string
            type?: string
            format?: string
            me?: string
            dateOrder?: string
            timezone?: string
            currency?: string
          },
        ) => {
          const account = given.account?.trim()
          if (!account)
            throw new CliError(
              "validation_error",
              "name the account the records go into: --account import:<name> for an export of another app or a " +
                "folder of tables, phone:<device> for a phone's vCard, <provider>:<account> for an envelope or sheet",
              { param: "--account" },
            )
          if (given.format !== undefined && !FORMATS.includes(given.format as Format))
            throw new CliError("validation_error", `--format is one of ${FORMATS.join(", ")}`, { param: "--format" })
          const receipt = await withStore(env, async (store) =>
            matchedAfter(
              store,
              dryRun ?? given.dryRun === true,
              await importRecords(store, {
                file: path,
                stdin: environmentOf(program).stdin ?? process.stdin,
                account,
                dryRun: dryRun ?? given.dryRun === true,
                onIssue: (issue) => streams.diagnostic(`${refusedLine(issue)}\n`),
                ...(given.region === undefined ? {} : { region: given.region }),
                ...(given.type === undefined ? {} : { type: given.type }),
                ...(given.format === undefined ? {} : { format: given.format as Format }),
                ...(given.me === undefined ? {} : { me: given.me }),
                ...(given.dateOrder === undefined ? {} : { dateOrder: given.dateOrder }),
                ...(given.timezone === undefined ? {} : { timeZone: given.timezone }),
                ...(given.currency === undefined ? {} : { currency: given.currency }),
              }),
            ),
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
        "bring a source's records into the store, once: an envelope, a table, a folder of tables, a vCard or an " +
          "export of LinkedIn, Google Contacts, a calendar, WhatsApp, a phone's call log or a bank. The " +
          "same file twice changes nothing, a lower revision is " +
          "refused, and anything that feeds money totals becomes a proposal for you, never confirmed money. Each " +
          "refusal is also printed on stderr as it happens, one line each, past the receipt's 1000. After it, " +
          "organizations that turn out to be one company are merged across the whole store, each undoable with wcat " +
          "organizations unmerge; a shared name alone waits for your review",
      )
      .summary("import a source's records; money waits for your review")
      .option("--dry-run", `check and plan the import; write nothing. ${HOLDS_LOCK}`),
    undefined,
  )
  importing(
    // A dry run holds the write lock for its length, so MCP gates it as a write.
    annotate(records.command("check"), { effects: LOCAL_WRITE, output: { entity: "records_receipt" } })
      .description(
        `what records import would do with the file, folder or export, as its receipt, writing nothing; a folder ` +
          `or an export is checked ` +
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
