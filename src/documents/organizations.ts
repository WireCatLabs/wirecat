import type { MessageStore } from "@wirecat/cli-core"

/** `knowledge.organizations()` answers at most this many; a store with more is not matched whole. */
export const LISTED_ORGANIZATIONS = 500

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

const folded = (text: string) => text.normalize("NFC").toLocaleLowerCase()

/**
 * The known organizations whose whole name appears in a document's title or text, read whole whatever part of the
 * text was shown. No mention kind finds an organization, so the name is matched as `files sources mentions` does.
 */
export const organizationsNamedIn = async (
  store: MessageStore,
  { ref, title, textLength }: { ref: string; title: string | null; textLength: number },
) => {
  const id = Number(ref.slice("document:".length))
  const whole = await store.listings.document(id, { offset: 0, limit: Math.max(1, textLength) })
  const text = folded(`${title ?? ""}\n${whole?.text ?? ""}`)
  const listed = await store.knowledge.organizations()
  const items = listed.flatMap(({ ref, name }) => {
    const trimmed = name.trim()
    if (trimmed.length < 3) return []
    const at = new RegExp(`(?<![\\p{L}\\p{N}])${escaped(folded(trimmed))}(?![\\p{L}\\p{N}])`, "u")
    return at.test(text) ? [{ ref, name }] : []
  })
  return { items, complete: listed.length < LISTED_ORGANIZATIONS }
}
