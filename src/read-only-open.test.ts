import { createHash } from "node:crypto"
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { captureStreams, memoryKeyring } from "@wirecat/cli-base"
import { metaOf } from "@wirecat/cli-base/commands"
import { applyTaskRulesToStored, openStore } from "@wirecat/cli-core"
import type { Command } from "commander"
import { beforeAll, expect, it } from "vitest"
import { answerOf } from "../test/answer.js"
import { addNote } from "../test/notes.js"
import { createProgram } from "./program.js"

// cli-core's own roll-back of version 82 (src/testing/older-store.ts), which it does not export. Version 83 (cli-core
// 3.8.7) adds tables, so a read-only open migrates a store behind it: from then on the store is read at the latest.
const UNDO_82 =
  "DROP INDEX messages_by_sender_identity_id_outgoing_chat_id; " +
  "DROP INDEX messages_by_chat_id_outgoing_sender_identity_id; " +
  "DROP INDEX messages_by_sent_at; DROP INDEX emails_by_sent_or_received; " +
  "DROP INDEX messages_by_id_scope; DROP INDEX emails_by_id_scope; " +
  "CREATE INDEX messages_by_sender_identity_id ON messages (sender_identity_id); " +
  "DELETE FROM schema_migrations WHERE version = 82;"

const root = mkdtempSync(join(tmpdir(), "wcat-read-as-is-"))
const env = {
  ...process.env,
  AI_AGENT: "",
  CLAUDECODE: "",
  MESSAGING_STORE: join(root, "store.db"),
  WCAT_CONFIG_DIR: join(root, "config"),
  WCAT_STATE_DIR: join(root, "state"),
}
const file = env.MESSAGING_STORE
const pristine = `${file}.pristine`
let readAsIs = 0
const account = { provider: "telegram", account: "500" }
const source = ["--source", "telegram:500"]

const restore = () => {
  for (const extra of ["-wal", "-shm"]) rmSync(`${file}${extra}`, { force: true })
  copyFileSync(pristine, file)
}

const hash = () => createHash("sha256").update(readFileSync(file)).digest("hex")

const version = () => {
  const db = new DatabaseSync(file, { readOnly: true })
  try {
    return (db.prepare("SELECT max(version) AS version FROM schema_migrations").get() as { version: number }).version
  } finally {
    db.close()
  }
}

const run = async (args: string[]) => {
  const streams = captureStreams()
  await createProgram({ streams, env, keyring: memoryKeyring() })
    .exitOverride()
    .parseAsync([...args, "--json"], { from: "user" })
  return answerOf(streams.stdout.join(""))
}

const refs = { note: "", memory: "", task: "" }

beforeAll(async () => {
  const store = await openStore({ env })
  await store.accounts.saveAccount(account, { name: null })
  await store.chats.saveChats(account, [
    { id: "7", title: null, kind: "dialog", unreadCount: 0, lastMessageAt: null, participantsCount: null },
  ])
  const message = {
    chatId: "7",
    senderId: "9",
    senderName: "Alice Example",
    editedAt: null,
    outgoing: false,
    attachments: [],
    replyTo: null,
    forwardedFrom: null,
    reactions: null,
  }
  await store.messages.saveMessages(
    account,
    "7",
    [
      { ...message, id: "1", timestamp: new Date(Date.now() - 3_600_000).toISOString(), text: "morning" },
      { ...message, id: "2", timestamp: new Date(Date.now() - 3_000_000).toISOString(), text: "who has the keys?" },
    ],
    { via: "test" },
  )
  await store.people.savePeople(account, [{ id: "9", name: "Alice Example" }])
  await applyTaskRulesToStored(store, account)
  await store.close()
  const note = await addNote(env, "Kai Sample buys coffee beans at Kestrel Roasters", { title: "Coffee" })
  refs.note = note.ref
  refs.memory = (
    await run([
      "memories",
      "add",
      "Kai Sample buys coffee beans at Kestrel Roasters",
      "--kind",
      "preference",
      "--scope",
      "personal",
      "--evidence",
      note.ref,
    ])
  ).ref
  refs.task = (await run(["tasks", "agenda", ...source])).tasks[0].key
  const latest = version()
  const db = new DatabaseSync(file)
  if (latest === 82) db.exec(UNDO_82)
  db.exec("PRAGMA journal_mode=DELETE")
  db.close()
  copyFileSync(file, pristine)
  readAsIs = version()
})

type Word = string | (() => string)

const READS: Word[][] = [
  ["search", "memories", "where do I buy coffee beans?"],
  ["memories", "list"],
  ["memories", "show", () => refs.memory],
  ["search", "all", "coffee"],
  ["search", "notes", "coffee"],
  ["search", "people", "Alice"],
  ["show", () => refs.note],
  ["context", "telegram:Alice Example"],
  ["tasks", "list"],
  ["tasks", "agenda", ...source],
  ["tasks", "show", () => refs.task, ...source],
  ["stats", "tasks", "show", ...source],
  ["projects", "list"],
  ["people", "list"],
  ["events", "list"],
  ["meetings", "list"],
  ["documents", "list"],
  ["tags", "list"],
  ["templates", "list"],
  ["models", "consents", "show"],
]

it.each(READS.map((words) => [words.map((word) => (typeof word === "string" ? word : "<ref>")).join(" "), words]))(
  "%s answers and leaves a store it reads as it is unchanged, byte for byte",
  async (_, words) => {
    restore()
    const before = hash()
    await run(words.map((word) => (typeof word === "string" ? word : word())))
    expect(version()).toBe(readAsIs)
    expect(hash()).toBe(before)
  },
)

const readCommands = (command: Command, path: string[] = []): { path: string[]; args: string[] }[] =>
  command.commands.flatMap((child) => {
    const at = [...path, child.name()]
    if (child.commands.length > 0) return readCommands(child, at)
    const effects = metaOf(child).effects
    if (effects?.local !== "read" || effects.remote !== "none") return []
    return [{ path: at, args: child.registeredArguments.filter((one) => one.required).map(() => "x") }]
  })

// With made-up arguments most of these refuse, which is fine; a write refused by the read-only store is not.
it("every other local read leaves a store it reads as it is unchanged", async () => {
  const changed: string[] = []
  const program = createProgram({ streams: captureStreams(), env, keyring: memoryKeyring() })
  for (const { path, args } of readCommands(program)) {
    restore()
    const before = hash()
    const error = await run([...path, ...args]).then(
      () => undefined,
      (thrown: unknown) => thrown,
    )
    if (/readonly database|SQLITE_READONLY/i.test(String(error))) changed.push(`${path.join(" ")}: ${String(error)}`)
    if (version() !== readAsIs || hash() !== before) changed.push(path.join(" "))
  }
  expect(changed).toEqual([])
}, 60_000)
