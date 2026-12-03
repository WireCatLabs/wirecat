import type { MessageStore } from "@wirecat/cli-core"

/** cli-core's people scan joins one first and last name without asking (the owner's ruling, 2026-12-03). */
const BY_NAME = new Set(["same-name", "same-name-namesakes"])

export interface NameMerge {
  merge: string
  from: string
  /** More than two people had the name when they were joined. */
  namesakes: boolean
  undo: string
}

/** The merges into this person that only a name made, each with the command that takes it back. */
export const nameMerges = async (store: MessageStore, uid: string): Promise<NameMerge[]> =>
  (await store.people.merges(uid))
    .filter(({ method }) => BY_NAME.has(method))
    .map(({ id, from, method }) => ({
      merge: id,
      from: `person:${from}`,
      namesakes: method === "same-name-namesakes",
      undo: `wcat people unmerge ${id}`,
    }))

export const nameMergeLine = ({ from, namesakes, undo }: NameMerge): string =>
  `  joined by name only${namesakes ? ", one of several people with this name" : ""}: ${from} ` +
  `may be someone else — undo: ${undo}`
