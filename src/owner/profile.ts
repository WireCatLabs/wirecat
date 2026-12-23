import { readFile } from "node:fs/promises"
import { buffer } from "node:stream/consumers"
import { CliError } from "@wirecat/cli-base"
import {
  ADDED_ACCOUNT,
  ADDED_PROVIDER,
  fileTextOf,
  isFolderProvider,
  type MessageStore,
  PROFILE_ROLE,
  type ProfileCompany,
  type ProfileFile,
  type ProfileFolder,
  type ProfileText,
} from "@wirecat/cli-core"
import { holdsFolder } from "../knowledge/notes-about.js"
import { groupScopeOf } from "../store/group.js"

/** Past this an about text is cut; `wcat show` reads it whole. */
export const ABOUT_LIMIT = 20_000

interface About {
  ref: string
  text: string
  revision: number
  updatedAt: string
  truncated?: true
}

const aboutOf = (about: ProfileText | null): About | null => {
  if (about === null) return null
  if (about.text.length <= ABOUT_LIMIT) return about
  // One less when the cut would split a surrogate pair.
  const end = /[\uD800-\uDBFF]/.test(about.text[ABOUT_LIMIT - 1] ?? "") ? ABOUT_LIMIT - 1 : ABOUT_LIMIT
  return { ...about, text: about.text.slice(0, end), truncated: true }
}

/**
 * Under a group lock a file or folder shows only when the group holds its account (WC-ACCT-13): by its own key, or as
 * cli-core's list reader names a documents account, `notes:<id>`.
 */
const inScope = async (store: MessageStore, env: NodeJS.ProcessEnv) => {
  const scope = await groupScopeOf(store, env)
  if (scope === undefined) return async () => true
  const held = holdsFolder(scope.accounts)
  return async (source: string) => {
    const at = source.indexOf(":")
    const key = { provider: source.slice(0, at), account: source.slice(at + 1) }
    if (scope.has(key)) return true
    const folder = isFolderProvider(key.provider) ? await store.notes.documentsAccount(key) : undefined
    return folder !== undefined && held(folder.id)
  }
}

/**
 * `wcat owner show`: who the owner is, the text about him, and each own company by id, with the files and folders
 * the group may read. `next` names the reads an agent takes after it.
 */
export const ownerProfile = async (store: MessageStore, env: NodeJS.ProcessEnv) => {
  const profile = await store.knowledge.ownerProfile()
  const keep = await inScope(store, env)
  const filesKept = await keep(`${ADDED_PROVIDER}:${ADDED_ACCOUNT}`)
  const files = (all: ProfileFile[]) => (filesKept ? all : [])
  const folders = async (all: ProfileFolder[]) => {
    const kept: ProfileFolder[] = []
    for (const one of all) if (await keep(one.source)) kept.push(one)
    return kept
  }
  const companies = await Promise.all(
    profile.companies.map(async (company: ProfileCompany) => ({
      ref: company.ref,
      name: company.name,
      ownBy: company.ownBy,
      domains: company.domains,
      role: company.role,
      position: company.position,
      about: aboutOf(company.about),
      files: files(company.files),
      folders: await folders(company.folders),
    })),
  )
  const about = aboutOf(profile.about)
  const cut = [about, ...companies.map((one) => one.about)].filter((one) => one?.truncated)
  return {
    person: {
      ref: profile.person.ref,
      name: profile.person.name,
      identities: profile.person.identities.map((one) => `${one.provider}:${one.id}`),
    },
    about,
    files: files(profile.files),
    folders: await folders(profile.folders),
    companies,
    next: [
      ...cut.map((one) => `wcat show ${one?.ref}`),
      ...companies.map((one) => `wcat organizations context ${one.ref}`),
      ...companies.flatMap((one) => one.folders.map(({ source }) => `wcat search all "<words>" --source ${source}`)),
    ],
  }
}

export type OwnerProfileAnswer = Awaited<ReturnType<typeof ownerProfile>>

/** `--text` or `--text-file` (`-` reads stdin); neither leaves the text as it is. */
export const textOf = async (
  options: { text?: string; textFile?: string },
  stdin: NodeJS.ReadableStream,
): Promise<string | undefined> => {
  if (options.text !== undefined && options.textFile !== undefined)
    throw new CliError("validation_error", "give --text or --text-file, not both", {
      reason: "input.invalid",
      param: "--text-file",
    })
  if (options.textFile === undefined) return options.text
  if (options.textFile === "-") return fileTextOf(await buffer(stdin), "stdin")
  let bytes: Uint8Array
  try {
    bytes = await readFile(options.textFile)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error
    throw new CliError("not_found", `no file ${options.textFile}: give a file that exists, or - for stdin`, {
      reason: "input.invalid",
      param: "--text-file",
    })
  }
  return fileTextOf(bytes, options.textFile)
}

/** Refuses an edit made from an older read: `--revision` must be the text's current one. */
export const currentRevision = (current: ProfileText | null, revision: number | undefined): void => {
  if (revision === undefined || current === null || current.revision === revision) return
  throw new CliError(
    "validation_error",
    `the text changed: it is at revision ${current.revision}, not ${revision}; read it again before editing`,
    { reason: "input.invalid", param: "--revision" },
  )
}

/** The one about text of a person or company: a new note of role `profile`, else the newest one edited by revision. */
export const saveAbout = async (
  store: MessageStore,
  subject: string,
  current: ProfileText | null,
  text: string,
  revision: number | undefined,
) => {
  if (current === null) return store.notes.addNote({ text, about: [subject], role: PROFILE_ROLE })
  return store.notes.editNote(current.ref, text, revision ?? current.revision)
}
