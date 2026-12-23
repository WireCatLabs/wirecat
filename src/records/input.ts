import { open, readFile, stat } from "node:fs/promises"
import { basename, resolve } from "node:path"
import { buffer } from "node:stream/consumers"
import { CliError } from "@wirecat/cli-base"
import {
  type DateOrder,
  detectExport,
  type EnvelopeOptions,
  type EnvelopeSource,
  type ExportFile,
  envelopeOfCsv,
  envelopeOfFolder,
  envelopeOfJsonRows,
  envelopeOfText,
  fileTextOf,
  type ImportIssue,
  type IngestError,
  type IngestReceipt,
  type IngestVcardOptions,
  ingest,
  ingestLines,
  ingestVcard,
  isCallLogCsv,
  isJsonRows,
  isStatementCsv,
  isVcard,
  isWhatsappChat,
  jsonlLines,
  type MessageStore,
  TABLE_RECORD_TYPES,
  type TableEnvelope,
  TableError,
  type TablePlace,
  textsOf,
  type VcardIssue,
} from "@wirecat/cli-core"
import {
  EXPORT_KINDS,
  exportFileOf,
  importExport,
  kindFilesOf,
  LABELS,
  type NativeKind,
  oneTextOf,
  type RecordsKind,
  stdinFileOf,
  topFilesOf,
} from "./exports.js"
import { sourceOf } from "./mapping.js"

/**
 * `vcard` holds the converter's notices, each `card` counted from 1; `export` an export reader's, by file and line;
 * a table's refusal names its place. `timeZone` is the zone a WhatsApp chat's times were read in.
 */
export type Receipt = Omit<IngestReceipt, "errors"> & {
  errors: (IngestError & { place?: TablePlace })[]
  vcard?: VcardIssue[]
  export?: ImportIssue[]
  timeZone?: string
  organizations?: { merged: number; proposed: number }
}

/** What `--format` names: an export of another app, a folder or sheet of tables, or a records envelope. */
export const FORMATS = [...EXPORT_KINDS, "tables", "envelope"] as const
export type Format = (typeof FORMATS)[number]

const isExportKind = (format: string | undefined): format is RecordsKind => EXPORT_KINDS.includes(format as RecordsKind)

/** An export cli-core detects that wcat does not import yet is read as tables, as before cli-core knew it. */
const detectedKind = (files: ExportFile[]): RecordsKind | undefined => {
  const kind = detectExport(files)
  return isExportKind(kind) ? kind : undefined
}

/** A sheet's line (the header is 1) and column, beside each pointer of a receipt read from CSV. */
type Placed = { pointer: string; place?: TablePlace }

/** A vCard address book goes under one of these import-only providers: a phone's contacts or a named import. */
const VCARD_PROVIDERS = ["phone", "import"]

const BOM = /^\uFEFF/

const errnoOf = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error ? String(error.code) : undefined

/** A file opened now, so a missing one fails before anything is read; its errors come as answers, not as errno. */
const linesOf = async (file: string, stdin: NodeJS.ReadableStream): Promise<AsyncIterable<string>> => {
  if (file === "-") return jsonlLines(stdin)
  try {
    const handle = await open(file)
    if (!(await handle.stat()).isFile()) {
      await handle.close()
      throw Object.assign(new Error(`${file} is a folder`), { code: "EISDIR" })
    }
    return jsonlLines(handle.createReadStream())
  } catch (error) {
    if (errnoOf(error) === "ENOENT")
      throw new CliError("not_found", `no records file ${file}: give a file that exists, or - for stdin`, {
        reason: "records.file-missing",
        path: file,
      })
    const why =
      errnoOf(error) === "EISDIR" ? "it is a folder" : errnoOf(error) === "EACCES" ? "no permission" : "unreadable"
    throw new CliError("validation_error", `the records file ${file} cannot be read: ${why}`, {
      reason: "records.file-unreadable",
      path: file,
      why,
    })
  }
}

/** A JSONL file's first line: an object holding no `records`. */
const headerOf = (line: string): Record<string, unknown> | undefined => {
  try {
    const value = JSON.parse(line) as unknown
    return value && typeof value === "object" && !Array.isArray(value) && !("records" in value)
      ? (value as Record<string, unknown>)
      : undefined
  } catch {
    return undefined
  }
}

/** `sheet:rentals` names the envelope's provider and account, as records list and link take it. */
const accountIn = (envelope: unknown, given: string): string => {
  const provider = (envelope as { source?: { provider?: unknown } } | null)?.source?.provider
  return typeof provider === "string" && given.startsWith(`${provider}:`) ? given.slice(provider.length + 1) : given
}

/** `phone:pixel` or `import:contacts`; a bare name is a phone's, as before an import could take a vCard. */
const vcardAccountOf = (given: string) => {
  const at = given.indexOf(":")
  if (at < 0) return { provider: "phone", account: given }
  const provider = given.slice(0, at)
  if (!VCARD_PROVIDERS.includes(provider))
    throw new CliError(
      "validation_error",
      "a vCard file goes into a phone's or an import's account: --account phone:<device> or import:<name>",
      { param: "--account" },
    )
  return { provider, account: given.slice(at + 1) }
}

/** cli-core checks the code against its phone plans; its list is lower case. */
const regionOf = (region: string | undefined) =>
  region === undefined ? undefined : (region.trim().toLowerCase() as NonNullable<IngestVcardOptions["region"]>)

/** A country cli-core has no phone plan for is the option's fault, not a record's. */
const refuseRegion = (receipt: IngestReceipt) => {
  const bad = receipt.errors.find((one) => one.pointer === "/options/phone_region")
  if (bad)
    throw new CliError("validation_error", bad.message.replace("options.phone_region", "--region"), {
      param: "--region",
      reason: bad.code,
    })
}

const isFolder = async (path: string) => {
  try {
    return (await stat(path)).isDirectory()
  } catch {
    return false
  }
}

const TABLE_FILE = /\.(csv|json)$/i

/** A table read as an envelope of the source it is given; `batch` names it in the batch id. */
type Table = { batch: string; read: (source: EnvelopeSource, options?: EnvelopeOptions) => TableEnvelope }

/** What a path holds, decided in one place. */
type Input =
  | { kind: "export"; format: NativeKind; files: ExportFile[] }
  | { kind: "table"; table: Table }
  | { kind: "vcard"; text: string }
  | { kind: "lines"; header: Record<string, unknown>; lines: AsyncIterable<string> }
  | { kind: "envelope"; envelope: ReturnType<typeof envelopeOfText> }

/** A single file read to tell whether it is an export; JSON and JSONL are never read whole for it. */
const SNIFFED = /\.(zip|csv|vcf|ics|txt|xml|ofx|qfx|qbo)$/i
/** A file of these that is no export is refused; a `.txt` may still hold an envelope, a `.csv` a table. */
const EXPORT_ONLY = /\.(zip|vcf|ics|xml|ofx|qfx|qbo)$/i

/**
 * Whether the file starts as JSON does: an envelope or rows, read on their own path, never whole to tell. An iOS
 * WhatsApp chat starts with `[` too, at its first message's date.
 */
const startsAsJson = async (path: string) => {
  try {
    const handle = await open(path)
    try {
      const { buffer, bytesRead } = await handle.read({ buffer: Buffer.alloc(256) })
      const head = buffer.subarray(0, bytesRead).toString("utf8")
      return /^\uFEFF?\s*[[{]/.test(head) && !isWhatsappChat(head)
    } finally {
      await handle.close()
    }
  } catch {
    return false
  }
}

const TABLE_HINT = `a table holds one type: --type ${TABLE_RECORD_TYPES.join("|")}`
const FORMAT_HINT = `an export of another app: --format ${EXPORT_KINDS.join("|")}, or envelope`

/** A detected or named export: a vCard keeps its own path; the others go to their reader. */
const exportInput = (format: RecordsKind, files: ExportFile[]): Input =>
  format === "vcard"
    ? { kind: "vcard", text: oneTextOf(files, "a vCard address book").text }
    : { kind: "export", format, files }

const tableOfFolder = (folder: string, files: ExportFile[]): Input => {
  const tables = files.map(({ name, text }) => ({ name, text: TABLE_FILE.test(name) ? (text ?? "") : "" }))
  const table: Table = {
    batch: basename(resolve(folder)),
    read: (source, options) => envelopeOfFolder(tables, { source, ...(options ? { options } : {}) }),
  }
  return { kind: "table", table }
}

/**
 * `--format` first. A folder, a zip or a `.csv`, `.vcf`, `.ics` or `.txt` file is an export of another app when cli-core
 * tells one by its files' names and shape; else a folder of sheets and JSON rows, each typed by its name. Then one file
 * of `--type`, a JSON array read as rows and anything else as a CSV sheet; else by the first line that is not blank: a
 * vCard, a JSONL header that streams, or a JSON envelope read whole.
 */
const inputOf = async (
  file: string,
  stdin: NodeJS.ReadableStream,
  type: string | undefined,
  format: Format | undefined,
): Promise<Input> => {
  if (type !== undefined && format !== undefined && format !== "tables")
    throw new CliError("validation_error", "--type is for a table: leave it out, or use --format tables", {
      param: "--type",
    })
  const folder = file !== "-" && (await isFolder(file))
  if (isExportKind(format)) {
    if (file === "-") return exportInput(format, [await stdinFileOf(stdin, format)])
    return exportInput(
      format,
      folder ? await kindFilesOf(file, format) : [await exportFileOf(file, basename(file), true)],
    )
  }
  if (folder) {
    if (format === "envelope")
      throw new CliError("validation_error", "a records envelope is one file, not a folder", { param: "--format" })
    if (type !== undefined)
      throw new CliError("validation_error", "--type is for one file; a folder's files are typed by their names", {
        param: "--type",
      })
    const top = await topFilesOf(file)
    const kind = format === undefined ? detectedKind(top) : undefined
    if (kind === undefined) return tableOfFolder(file, top)
    // LinkedIn's archive holds messages.csv, a table's name too; another export beside tables is no export. A call
    // log's or a statement's own CSVs are no tables.
    const isTable = (one: ExportFile) => TABLE_FILE.test(one.name) && detectedKind([one]) !== kind
    if (kind !== "linkedin" && top.length > 1 && top.some(isTable))
      throw new CliError(
        "validation_error",
        `${file} holds tables and ${kind === "vcard" ? "a vCard address book" : LABELS[kind]}: import each on its ` +
          "own, or name the " +
          "folder's kind with --format",
        { param: "--format", path: file },
      )
    return exportInput(kind, kind === "vcard" || kind === "google-contacts" ? top : await kindFilesOf(file, kind))
  }
  if (format === undefined && type === undefined && file !== "-" && SNIFFED.test(file) && !(await startsAsJson(file))) {
    const one = await exportFileOf(file, basename(file))
    const kind = detectedKind([one])
    if (kind !== undefined) return exportInput(kind, [one])
    if (EXPORT_ONLY.test(file))
      throw new CliError("validation_error", `${file} is no export wcat knows; name it with ${FORMAT_HINT}`, {
        param: "--format",
        path: file,
      })
  }
  if (format === "tables" && type === undefined) throw new CliError("validation_error", TABLE_HINT, { param: "--type" })
  const name = file.toLowerCase()
  if (type !== undefined || (format !== "envelope" && name.endsWith(".csv"))) {
    if (!type || !TABLE_RECORD_TYPES.includes(type))
      throw new CliError("validation_error", `${TABLE_HINT}; ${FORMAT_HINT}`, { param: "--type" })
    const text = await sheetText(file, stdin)
    const rows = name.endsWith(".json") || (!name.endsWith(".csv") && isJsonRows(text))
    const table: Table = {
      batch: file === "-" ? "stdin" : basename(file),
      read: (source, options) =>
        (rows ? envelopeOfJsonRows : envelopeOfCsv)(text, { type, source, ...(options ? { options } : {}) }),
    }
    return { kind: "table", table }
  }
  const iterator = (await linesOf(file, stdin))[Symbol.asyncIterator]()
  const before: string[] = []
  let next = await iterator.next()
  while (!next.done && next.value.replace(BOM, "").trim() === "") {
    before.push(next.value)
    next = await iterator.next()
  }
  async function* rest(): AsyncIterable<string> {
    for (let line = await iterator.next(); !line.done; line = await iterator.next()) yield line.value
  }
  const whole = async (first: string) => {
    const lines = [...before, first]
    for await (const line of rest()) lines.push(line)
    return lines.join("\n")
  }
  if (next.done) return { kind: "envelope", envelope: envelopeOfText(before.join("\n")) }
  const first = next.value.replace(BOM, "")
  if (format !== "envelope" && isVcard(first)) return { kind: "vcard", text: await whole(first) }
  if (isJsonRows(first)) {
    await iterator.return?.()
    throw new CliError("validation_error", `JSON rows hold one type: --type ${TABLE_RECORD_TYPES.join("|")}`, {
      param: "--type",
    })
  }
  const header = headerOf(first)
  if (header === undefined) return { kind: "envelope", envelope: envelopeOfText(await whole(first)) }
  async function* lines(): AsyncIterable<string> {
    // A refused header stops the stream at its first line; the file is closed here, not when it is collected.
    try {
      yield first
      yield* rest()
    } finally {
      await iterator.return?.()
    }
  }
  return { kind: "lines", header, lines: lines() }
}

const DATE_ORDERS: readonly DateOrder[] = ["dmy", "mdy"]

const isTimeZone = (zone: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/** The exports each reading option is for, named in its refusal elsewhere. */
const OPTION_KINDS = {
  me: { flag: "--me", kinds: ["whatsapp"], what: "a WhatsApp chat" },
  dateOrder: {
    flag: "--date-order",
    kinds: ["whatsapp", "calls", "statement"],
    what: "a WhatsApp chat, a call log or a bank statement",
  },
  timeZone: { flag: "--timezone", kinds: ["whatsapp", "calls"], what: "a WhatsApp chat or a call log" },
  currency: { flag: "--currency", kinds: ["statement"], what: "a bank statement" },
} as const satisfies Record<string, { flag: string; kinds: readonly NativeKind[]; what: string }>

/** XML calls and OFX carry their own dates, zone and currency, so these options would be dropped without a word. */
const CSV_ONLY = {
  calls: "is for a call log CSV: an XML call log keeps its own times",
  statement: "is for a statement CSV: OFX names its own dates and currency",
} as const

const hasCsvOf = (format: "calls" | "statement", files: ExportFile[]) =>
  textsOf(files, "", (name) => TABLE_FILE.test(name)).files.some(({ text }) =>
    format === "calls" ? isCallLogCsv(text) : isStatementCsv(text),
  )

/** Options an export's reader takes, refused before anything is read when their value is wrong. */
const chatOptions = ({
  me,
  dateOrder,
  timeZone,
  currency,
}: {
  me?: string
  dateOrder?: string
  timeZone?: string
  currency?: string
}) => {
  if (currency !== undefined && !/^[A-Za-z]{3}$/.test(currency.trim()))
    throw new CliError("validation_error", "--currency is an ISO 4217 code, such as EUR or GBP", {
      param: "--currency",
    })
  if (dateOrder !== undefined && !DATE_ORDERS.includes(dateOrder as DateOrder))
    throw new CliError("validation_error", "--date-order is dmy (day first) or mdy (month first)", {
      param: "--date-order",
    })
  if (timeZone !== undefined && !isTimeZone(timeZone))
    throw new CliError(
      "validation_error",
      `${timeZone} is not a time zone: --timezone takes one such as Europe/Madrid`,
      {
        param: "--timezone",
      },
    )
  return {
    ...(me === undefined ? {} : { me }),
    ...(dateOrder === undefined ? {} : { dateOrder: dateOrder as DateOrder }),
    ...(timeZone === undefined ? {} : { timeZone }),
    ...(currency === undefined ? {} : { currency: currency.trim().toUpperCase() }),
  }
}

/** A refused option closes a streaming file first, so it is not left open until it is collected. */
const refuse = async (input: Input, message: string, param: string): Promise<never> => {
  if (input.kind === "lines") for await (const _ of input.lines) break
  throw new CliError("validation_error", message, { param })
}

/**
 * Imports a records file, a folder of tables, an export of another app or stdin. JSONL streams, a record at a time, so
 * a file of any length fits in memory; a JSON envelope, a table, a vCard address book and an export are read whole, as
 * one envelope each. `onIssue` hears every refusal as it happens, also those past the receipt's capped lists.
 */
export const importRecords = async (
  store: MessageStore,
  {
    file,
    stdin,
    account,
    dryRun,
    onIssue,
    region,
    type,
    format,
    me,
    dateOrder,
    timeZone,
    currency,
  }: {
    file: string
    stdin: NodeJS.ReadableStream
    account: string
    dryRun: boolean
    onIssue: (issue: IngestError) => void
    /** A vCard's, a Google Contacts CSV's, a WhatsApp chat's or a table's country for numbers without `+`. */
    region?: string
    /** The one type a table file holds: a `.csv` file and JSON rows need it; a folder names it by its files. */
    type?: string
    /** What the path holds, instead of telling it from its files. */
    format?: Format
    /**
     * A WhatsApp chat's owner as the export names them; a chat's, a call log's or a statement's day and month order;
     * the zone a chat's or a call log's times were written in; a statement's currency when it names none.
     */
    me?: string
    dateOrder?: string
    timeZone?: string
    currency?: string
  },
): Promise<Receipt> => {
  const chat = chatOptions({
    ...(me === undefined ? {} : { me }),
    ...(dateOrder === undefined ? {} : { dateOrder }),
    ...(timeZone === undefined ? {} : { timeZone }),
    ...(currency === undefined ? {} : { currency }),
  })
  const input = await inputOf(file, stdin, type, format)
  for (const given of Object.keys(chat) as (keyof typeof OPTION_KINDS)[]) {
    const { flag, kinds, what } = OPTION_KINDS[given]
    if (input.kind !== "export" || !(kinds as readonly NativeKind[]).includes(input.format))
      await refuse(input, `${flag} is for ${what}`, flag)
  }
  if (input.kind === "export" && (input.format === "calls" || input.format === "statement")) {
    const csvOnly =
      input.format === "calls" ? (["dateOrder", "timeZone"] as const) : (["dateOrder", "currency"] as const)
    const given = csvOnly.find((option) => option in chat)
    if (given !== undefined && !hasCsvOf(input.format, input.files))
      await refuse(input, `${OPTION_KINDS[given].flag} ${CSV_ONLY[input.format]}`, OPTION_KINDS[given].flag)
  }
  if (input.kind === "export") {
    if (region !== undefined && (input.format === "linkedin" || input.format === "ics" || input.format === "statement"))
      await refuse(
        input,
        input.format === "statement"
          ? "--region is not for a bank statement: it holds no phone numbers"
          : `--region is not for ${input.format}: its people are found by their addresses`,
        "--region",
      )
    const receipt = await importExport(store, input.format, input.files, {
      account,
      dryRun,
      onIssue,
      ...(region === undefined ? {} : { region: regionOf(region) }),
      ...chat,
    })
    refuseRegion(receipt)
    return receipt
  }
  if (input.kind === "table") return importTable(store, { table: input.table, account, dryRun, onIssue, region })
  if (input.kind === "vcard") {
    const { vcard, ...receipt } = await ingestVcard(store, input.text, {
      ...vcardAccountOf(account),
      batchId: `vcard-${new Date().toISOString()}`,
      dryRun,
      onIssue,
      ...(region === undefined ? {} : { region: regionOf(region) }),
    })
    refuseRegion(receipt)
    return { ...receipt, vcard: vcard.map((one) => ({ ...one, card: one.card + 1 })) }
  }
  if (region !== undefined)
    await refuse(
      input,
      "--region is for a vCard file, an export or a table; an envelope names options.phone_region",
      "--region",
    )
  if (input.kind === "lines")
    return ingestLines(store, input.lines, { account: accountIn(input.header, account), dryRun, onIssue })
  return ingest(store, input.envelope, { account: accountIn(input.envelope, account), dryRun, onIssue })
}

const placed = <T extends Placed>(items: T[], placeOf: (pointer: string) => TablePlace | undefined): T[] =>
  items.map((item) => {
    const place = placeOf(item.pointer)
    return place ? { ...item, place } : item
  })

const sheetText = async (file: string, stdin: NodeJS.ReadableStream) => {
  if (file === "-") return fileTextOf(await buffer(stdin), "stdin")
  let bytes: Uint8Array
  try {
    bytes = await readFile(file)
  } catch (error) {
    if (errnoOf(error) === "ENOENT")
      throw new CliError("not_found", `no records file ${file}: give a file that exists, or - for stdin`, {
        reason: "records.file-missing",
        path: file,
      })
    throw new CliError("validation_error", `the records file ${file} cannot be read`, {
      reason: "records.file-unreadable",
      path: file,
    })
  }
  return fileTextOf(bytes, file)
}

/**
 * Where a table's refusal is, as the owner finds it: `people.csv:14 email` in a folder, `line 3, column total` in the
 * one sheet given.
 */
export const placeText = (place: TablePlace | undefined) => {
  if (!place) return ""
  if (place.file) return `${place.file}:${place.line}${place.column ? ` ${place.column}` : ""}`
  return `line ${place.line}${place.column ? `, column ${place.column}` : ""}`
}

/** A sheet that cannot be read as records is refused whole, as an envelope is: nothing is written. */
const refusedSheet = (dryRun: boolean, source: Receipt["source"], errors: Receipt["errors"]): Receipt => ({
  dryRun,
  source,
  created: 0,
  updated: 0,
  unchanged: 0,
  deleted: 0,
  refused: errors.length,
  proposed: [],
  waiting: [],
  flagged: [],
  unmatched: [],
  ignored: [],
  relationships: { added: 0, kept: 0, restored: 0, withdrawn: 0, proposed: 0, skippedOwnerRejected: 0 },
  notices: [],
  errors,
  truncated: false,
})

/**
 * A table read whole as an envelope of `<provider>:<account>`; every pointer of the receipt also names its file, line
 * and column.
 */
const importTable = async (
  store: MessageStore,
  {
    table,
    account,
    dryRun,
    onIssue,
    region,
  }: {
    table: Table
    account: string
    dryRun: boolean
    onIssue: (issue: IngestError & { place?: TablePlace }) => void
    region: string | undefined
  },
): Promise<Receipt> => {
  const source = sourceOf(account)
  const batch = `${table.batch}-${new Date().toISOString()}`
  const phoneRegion = regionOf(region)
  let read: TableEnvelope
  try {
    read = table.read({ ...source, batch_id: batch }, phoneRegion ? { phone_region: phoneRegion } : undefined)
  } catch (error) {
    if (!(error instanceof TableError)) throw error
    for (const one of error.errors) onIssue(one)
    return refusedSheet(dryRun, { ...source, batchId: batch }, error.errors)
  }
  const receipt = await ingest(store, read.envelope, {
    account: source.account,
    dryRun,
    onIssue: (issue) =>
      onIssue({ ...issue, ...(read.placeOf(issue.pointer) ? { place: read.placeOf(issue.pointer) } : {}) }),
  })
  refuseRegion(receipt)
  return {
    ...receipt,
    waiting: placed(receipt.waiting, read.placeOf),
    flagged: placed(receipt.flagged, read.placeOf),
    unmatched: placed(receipt.unmatched, read.placeOf),
    ignored: placed(receipt.ignored, read.placeOf),
    errors: placed(receipt.errors, read.placeOf),
  }
}
