import { open, readdir, readFile, stat } from "node:fs/promises"
import { basename, join, resolve } from "node:path"
import { text as streamText } from "node:stream/consumers"
import { CliError } from "@wirecat/cli-base"
import {
  type EnvelopeOptions,
  type EnvelopeSource,
  envelopeOfCsv,
  envelopeOfFolder,
  envelopeOfJsonRows,
  envelopeOfText,
  type IngestError,
  type IngestReceipt,
  type IngestVcardOptions,
  ingest,
  ingestLines,
  ingestVcard,
  isJsonRows,
  isVcard,
  jsonlLines,
  type MessageStore,
  TABLE_RECORD_TYPES,
  type TableEnvelope,
  TableError,
  type TableFile,
  type TablePlace,
  type VcardIssue,
} from "@wirecat/cli-core"
import { sourceOf } from "./mapping.js"

/** `vcard` holds the converter's notices, each `card` counted from 1; a table's refusal names its place. */
export type Receipt = Omit<IngestReceipt, "errors"> & {
  errors: (IngestError & { place?: TablePlace })[]
  vcard?: VcardIssue[]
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
    return jsonlLines(handle.createReadStream({ encoding: "utf8" }))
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

/** A folder's own files, by name; any other extension is passed without its text, so the import refuses it by name. */
const folderFiles = async (folder: string): Promise<TableFile[]> => {
  const read = async <T>(path: string, work: () => Promise<T>) => {
    try {
      return await work()
    } catch {
      throw new CliError("validation_error", `the records file ${path} cannot be read`, {
        reason: "records.file-unreadable",
        path,
      })
    }
  }
  const names = (await read(folder, () => readdir(folder, { withFileTypes: true })))
    .filter((entry) => (entry.isFile() || entry.isSymbolicLink()) && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .sort()
  return Promise.all(
    names.map(async (name) => {
      const path = join(folder, name)
      return { name, text: TABLE_FILE.test(name) ? await read(path, () => readFile(path, "utf8")) : "" }
    }),
  )
}

/** A table read as an envelope of the source it is given; `batch` names it in the batch id. */
type Table = { batch: string; read: (source: EnvelopeSource, options?: EnvelopeOptions) => TableEnvelope }

/** What a path holds, decided in one place: W1b's export formats are read here too. */
type Input =
  | { kind: "table"; table: Table }
  | { kind: "vcard"; text: string }
  | { kind: "lines"; header: Record<string, unknown>; lines: AsyncIterable<string> }
  | { kind: "envelope"; envelope: ReturnType<typeof envelopeOfText> }

/**
 * A folder of sheets and JSON rows, each typed by its name; one file of `--type`, a JSON array read as rows and
 * anything else as a CSV sheet; else by the first line that is not blank: a vCard, a JSONL header that streams, or a
 * JSON envelope read whole.
 */
const inputOf = async (file: string, stdin: NodeJS.ReadableStream, type: string | undefined): Promise<Input> => {
  if (file !== "-" && (await isFolder(file))) {
    if (type !== undefined)
      throw new CliError("validation_error", "--type is for one file; a folder's files are typed by their names", {
        param: "--type",
      })
    const files = await folderFiles(file)
    const table: Table = {
      batch: basename(resolve(file)),
      read: (source, options) => envelopeOfFolder(files, { source, ...(options ? { options } : {}) }),
    }
    return { kind: "table", table }
  }
  const name = file.toLowerCase()
  if (type !== undefined || name.endsWith(".csv")) {
    if (!type || !TABLE_RECORD_TYPES.includes(type))
      throw new CliError("validation_error", `a table holds one type: --type ${TABLE_RECORD_TYPES.join("|")}`, {
        param: "--type",
      })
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
  if (isVcard(first)) return { kind: "vcard", text: await whole(first) }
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

/**
 * Imports a records file, a folder of tables or stdin. JSONL streams, a record at a time, so a file of any length fits
 * in memory; a JSON envelope, a table and a vCard address book are read whole, as one envelope each. `onIssue` hears
 * every refusal as it happens, also those past the receipt's capped lists.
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
  }: {
    file: string
    stdin: NodeJS.ReadableStream
    account: string
    dryRun: boolean
    onIssue: (issue: IngestError) => void
    /** A vCard's or a table's country for numbers without `+`, in any case. */
    region?: string
    /** The one type a table file holds: a `.csv` file and JSON rows need it; a folder names it by its files. */
    type?: string
  },
): Promise<Receipt> => {
  const input = await inputOf(file, stdin, type)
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
  if (region !== undefined) {
    if (input.kind === "lines") for await (const _ of input.lines) break
    throw new CliError(
      "validation_error",
      "--region is for a vCard file or a table; an envelope names options.phone_region",
      { param: "--region" },
    )
  }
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
  if (file === "-") return streamText(stdin)
  try {
    return await readFile(file, "utf8")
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
