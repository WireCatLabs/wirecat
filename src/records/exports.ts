import { readdir, readFile, stat } from "node:fs/promises"
import { basename, join, relative, resolve, sep } from "node:path"
import { buffer } from "node:stream/consumers"
import { CliError } from "@wirecat/cli-base"
import {
  type DateOrder,
  type ExportFile,
  type ExportKind,
  envelopeOfCallLog,
  envelopeOfStatements,
  envelopeOfWhatsapp,
  type ImportIssue,
  type IngestError,
  type IngestReceipt,
  type IngestVcardOptions,
  ingest,
  ingestGoogleContacts,
  ingestIcs,
  ingestLinkedin,
  type MessageStore,
} from "@wirecat/cli-core"

/**
 * The exports `records import` reads. cli-core may read more kinds before wcat wires them in, so wcat's own list is
 * named here rather than taken from cli-core's union.
 */
export type RecordsKind = Extract<
  ExportKind,
  "linkedin" | "google-contacts" | "vcard" | "ics" | "whatsapp" | "calls" | "statement"
>

/** The exports of other apps `--format` names; vCard is read on its own path, as before. */
export type NativeKind = Exclude<RecordsKind, "vcard">

export const EXPORT_KINDS: readonly RecordsKind[] = [
  "linkedin",
  "google-contacts",
  "vcard",
  "ics",
  "whatsapp",
  "calls",
  "statement",
]

export const LABELS: Record<NativeKind, string> = {
  linkedin: "a LinkedIn archive",
  "google-contacts": "a Google Contacts CSV",
  ics: "an .ics calendar",
  whatsapp: "a WhatsApp chat",
  calls: "a call log",
  statement: "a bank statement",
}

/** What cli-core's readers read as text; any other file is passed by its name only, so photos are never read. */
const TEXT = /\.(csv|vcf|ics|txt|json|xml|ofx|qfx|qbo)$/i
const ZIP = /\.zip$/i

const isZipBytes = (bytes: Uint8Array) => bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03

/**
 * stdin has no name, and a reader that is not given a zip finds its file by name. WhatsApp is left out: its thread id
 * comes from the file's name, so a chat sent on stdin would never meet the same chat imported from its file.
 */
const STDIN_NAMES: Record<Exclude<RecordsKind, "whatsapp">, string> = {
  linkedin: "Connections.csv",
  "google-contacts": "contacts.csv",
  vcard: "contacts.vcf",
  ics: "calendar.ics",
  calls: "calls.xml",
  statement: "statement.csv",
}

const reading = async <T>(path: string, work: () => Promise<T>) => {
  try {
    return await work()
  } catch (error) {
    if ((error as { code?: unknown }).code === "ENOENT")
      throw new CliError("not_found", `no records file ${path}: give a file that exists, or - for stdin`, {
        reason: "records.file-missing",
        path,
      })
    throw new CliError("validation_error", `the records file ${path} cannot be read`, {
      reason: "records.file-unreadable",
      path,
    })
  }
}

/**
 * A zip as its bytes, a text file as its text whatever its extension when `--format` names it, else its name. A zip
 * is named without `.zip`, as its unzipped folder is: WhatsApp names a chat by it, so both give the same thread.
 */
export const exportFileOf = async (path: string, name: string, anyText = false): Promise<ExportFile> => {
  if (!anyText && !ZIP.test(name) && !TEXT.test(name)) return { name }
  const bytes: Uint8Array = await reading(path, () => readFile(path))
  return isZipBytes(bytes) ? { name: name.replace(ZIP, ""), bytes } : { name, text: new TextDecoder().decode(bytes) }
}

/** A link to a folder is no file of the export. */
const isFileAt = async (path: string) => {
  try {
    return (await stat(path)).isFile()
  } catch {
    return false
  }
}

const visible = (name: string) => !name.split(/[\\/]/).some((part) => part.startsWith("."))

/** A folder's own files, hidden ones left out: enough to tell what it is, and a folder of tables. */
export const topFilesOf = async (folder: string): Promise<ExportFile[]> => {
  const entries = await reading(folder, () => readdir(folder, { withFileTypes: true }))
  const names = entries.filter((entry) => (entry.isFile() || entry.isSymbolicLink()) && visible(entry.name))
  const files = []
  for (const entry of names.sort((a, b) => (a.name < b.name ? -1 : 1)))
    if (entry.isFile() || (await isFileAt(join(folder, entry.name))))
      files.push(await exportFileOf(join(folder, entry.name), entry.name))
  return files
}

/** Every file under the folder, named `<folder>/<path>`: LinkedIn keeps tables in subfolders. */
export const allFilesOf = async (folder: string): Promise<ExportFile[]> => {
  const top = basename(resolve(folder))
  const entries = await reading(folder, () => readdir(folder, { withFileTypes: true, recursive: true }))
  const paths = entries
    .filter((entry) => entry.isFile() || entry.isSymbolicLink())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .filter(visible)
    .sort()
  const files = []
  for (const path of paths)
    if (await isFileAt(join(folder, path)))
      files.push(await exportFileOf(join(folder, path), `${top}/${path.split(sep).join("/")}`))
  return files
}

/**
 * A folder of the kind's files, named `<folder>/<name>`: WhatsApp's `_chat.txt` is named after the folder that holds
 * it. Only LinkedIn's archive is read below its top.
 */
export const kindFilesOf = async (folder: string, kind: RecordsKind): Promise<ExportFile[]> => {
  if (kind === "linkedin") return allFilesOf(folder)
  const top = basename(resolve(folder))
  return (await topFilesOf(folder)).map((file) => ({ ...file, name: `${top}/${file.name}` }))
}

/** stdin as one file of the kind `--format` names: a zip as its bytes, anything else as text. */
export const stdinFileOf = async (stdin: NodeJS.ReadableStream, kind: RecordsKind): Promise<ExportFile> => {
  if (kind === "whatsapp")
    throw new CliError("validation_error", "a WhatsApp chat is imported from its file or zip, not from stdin", {
      param: "path",
    })
  const bytes: Uint8Array = await buffer(stdin)
  return isZipBytes(bytes)
    ? { name: "stdin", bytes }
    : { name: STDIN_NAMES[kind], text: new TextDecoder().decode(bytes) }
}

export const textOf = (file: ExportFile) => file.text ?? new TextDecoder().decode(file.bytes ?? new Uint8Array())

/** A kind read from one file's text: a folder or zip of several is refused by name, never guessed between. */
export const oneTextOf = (files: ExportFile[], what: string): ExportFile & { text: string } => {
  const [file] = files
  if (files.length !== 1 || file === undefined || file.bytes !== undefined)
    throw new CliError("validation_error", `${what} is one file: give the file, not a folder or a zip`, {
      param: "path",
    })
  return { ...file, text: textOf(file) }
}

/** Native exports hold messages and documents, which only an import-only account takes; never a default one. */
const importAccountOf = (given: string, kind: NativeKind) => {
  const at = given.indexOf(":")
  const account = given.slice(at + 1)
  if (at < 0 || given.slice(0, at) !== "import" || !account)
    throw new CliError(
      "validation_error",
      `${LABELS[kind]} goes into an import account of its own: --account import:<name>, such as import:${kind}`,
      { param: "--account" },
    )
  return account
}

export type ExportReceipt = IngestReceipt & { export: ImportIssue[]; timeZone?: string }

export interface ExportOptions {
  account: string
  dryRun: boolean
  onIssue: (issue: IngestError) => void
  region?: NonNullable<IngestVcardOptions["region"]>
  me?: string
  dateOrder?: DateOrder
  timeZone?: string
  currency?: string
}

/** cli-core names its own options; the owner types the flags. */
const flagged = (issue: ImportIssue): ImportIssue => ({
  ...issue,
  message: issue.message
    .replace(/pass dateOrder "dmy" or "mdy"/, "pass --date-order dmy or mdy")
    .replace(/^dateOrder is /, "--date-order is ")
    .replace(/^no me was given/, "no --me was given")
    .replace(/pass currency "EUR"/, "pass --currency EUR"),
})

/**
 * A file whose day and month order is unknown or contradicts `--date-order`, or a statement with no currency, is
 * refused before anything is written: the run would otherwise import the other files and report this one only as a
 * notice.
 */
const refuseUnread = (issues: ImportIssue[]) => {
  for (const param of ["--date-order", "--currency"]) {
    const unknown = issues.find((one) => one.message.includes(param))
    if (unknown)
      throw new CliError("validation_error", `${unknown.file}: ${unknown.message}; nothing was imported`, {
        param,
        path: unknown.file,
      })
  }
}

/**
 * The receipt of a reader whose files may be refused whole, checked before `ingest` writes: its envelope and issues,
 * converted only once the issues allow it.
 */
const ingestChecked = async (
  store: MessageStore,
  read: { envelope: Parameters<typeof ingest>[1]; issues: ImportIssue[]; timeZone?: string },
  options: { account: string; dryRun: boolean; onIssue: (issue: IngestError) => void },
): Promise<ExportReceipt> => {
  const issues = read.issues.map(flagged)
  refuseUnread(issues)
  return {
    ...(await ingest(store, read.envelope, options)),
    export: issues,
    ...(read.timeZone === undefined ? {} : { timeZone: read.timeZone }),
  }
}

export const importExport = async (
  store: MessageStore,
  kind: NativeKind,
  files: ExportFile[],
  { account: given, dryRun, onIssue, region, me, dateOrder, timeZone, currency }: ExportOptions,
): Promise<ExportReceipt> => {
  const account = importAccountOf(given, kind)
  const batchId = `${kind}-${new Date().toISOString()}`
  const common = { provider: "import", account, batchId, dryRun, onIssue }
  const phone = region === undefined ? {} : { region }
  const order = dateOrder === undefined ? {} : { dateOrder }
  const zone = timeZone === undefined ? {} : { timeZone }
  const source = { provider: "import", account, batchId }
  const writes = { account, dryRun, onIssue }
  switch (kind) {
    case "linkedin":
      return ingestLinkedin(store, files, common)
    case "ics":
      return ingestIcs(store, files, common)
    case "google-contacts": {
      const file = oneTextOf(files, LABELS[kind])
      return ingestGoogleContacts(store, file.text, { ...common, file: file.name, ...phone })
    }
    case "calls":
      return ingestChecked(store, envelopeOfCallLog(files, { ...source, ...phone, ...order, ...zone }), writes)
    case "statement":
      return ingestChecked(
        store,
        envelopeOfStatements(files, { ...source, ...order, ...(currency === undefined ? {} : { currency }) }),
        writes,
      )
    case "whatsapp":
      return ingestChecked(
        store,
        envelopeOfWhatsapp(files, { ...source, ...phone, ...order, ...zone, ...(me === undefined ? {} : { me }) }),
        writes,
      )
    default: {
      const never: never = kind
      throw new Error(`no reader for ${never}`)
    }
  }
}
