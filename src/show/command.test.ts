import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { openStore } from "@wirecat/cli-core"
import type { Command } from "commander"
import { expect, it } from "vitest"
import { answerOf, envelopeOf } from "../../test/answer.js"
import { addFolderNotes, addNote } from "../../test/notes.js"
import { createProgram } from "../program.js"
import { SHOWN_CHARS } from "./command.js"

const setUp = async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-show-"))
  const accounts = join(root, "tg-state", "accounts")
  mkdirSync(accounts, { recursive: true })
  writeFileSync(join(accounts, "work.json"), JSON.stringify({ account: "1" }))
  const env = { ...process.env, MESSAGING_STORE: join(root, "store.db"), WCTG_STATE_DIR: join(root, "tg-state") }
  const store = await openStore({ env })
  await store.messages.saveMessages(
    { provider: "telegram", account: "1" },
    "-100",
    [
      {
        id: "7",
        chatId: "-100",
        senderId: "9",
        senderName: "Kai Sample",
        timestamp: "2026-10-01T10:00:00.000Z",
        editedAt: null,
        text: "The budget for the harbour plan is ready",
        outgoing: false,
        attachments: [],
        replyTo: null,
        forwardedFrom: null,
        reactions: null,
      },
    ],
    { via: "test" },
  )
  await store.close()
  const run = async (...args: string[]) => {
    const streams = captureStreams()
    process.exitCode = 0
    await createProgram({ streams, env }).exitOverride().parseAsync(args, { from: "user" })
    return { stdout: streams.stdout.join(""), stderr: streams.stderr.join(""), code: process.exitCode }
  }
  const json = async (...args: string[]) => answerOf((await run(...args, "--json")).stdout)
  return { env, root, run, json }
}

const commandAt = (program: Command, words: readonly string[]) => {
  let at: Command | undefined = program
  for (const word of words) at = at?.commands.find((one) => one.name() === word)
  return at
}

it("says what each reference names and the command that opens it, in the order given", async () => {
  const { json, run, env } = await setUp()
  const note = await addNote(env, "Harbour plan draft", { title: "Harbour plan" })
  const fact = await json("facts", "add", "Releases go out on Fridays", "--kind", "decision")
  const project = await json("projects", "add", "Synthetic Harbour", "--key", "SYH")
  const organization = await json("organizations", "add", "Example Org", "--kind", "company")
  const memory = await json(
    "memories",
    "add",
    "Kai prefers calls in the morning",
    "--kind",
    "preference",
    "--scope",
    "work",
    "--evidence",
    "msg:telegram/1/-100/7",
  )
  const { task } = await json("tasks", "add", "msg:telegram/1/-100/7", "--type", "request")
  const gone = await addNote(env, "Scratch")
  const store = await openStore({ env })
  await store.notes.removeNote(gone.id)
  await store.close()
  const refs = [
    "chat:telegram/1/-100",
    "msg:telegram/1/-100/7",
    note.ref,
    fact.ref,
    project.ref,
    organization.ref,
    "person:2",
    memory.ref,
    `task:${task.id}`,
    gone.ref,
  ]

  const { stdout, code } = await run("show", ...refs, "--json")
  expect(code).toBe(0)
  const answer = envelopeOf(stdout)
  expect(answer.meta.complete).toBe(false)
  expect(answer.items.map((one: { ref: string }) => one.ref)).toEqual(refs)
  const [chat, message, shownNote, ...rest] = answer.items
  expect(chat).toMatchObject({
    kind: "chat",
    in: "Telegram",
    tool: "wcat",
    state: "available",
    open: { argv: ["wcat", "messages", "list", "chat:telegram/1/-100"], profiles: [], why: null },
    untrusted: ["title", "in"],
  })
  expect(message).toMatchObject({
    kind: "message",
    open: { argv: ["wcat", "messages", "show", refs[1]] },
    text: "The budget for the harbour plan is ready",
    untrusted: ["title", "in", "text"],
  })
  expect(shownNote).toMatchObject({
    kind: "note",
    title: "Harbour plan",
    state: "available",
    open: { argv: ["wcat", "show", note.ref] },
  })
  expect(shownNote.untrusted).toBeUndefined()
  expect(rest.map((one: { kind: string; state: string }) => [one.kind, one.state])).toEqual([
    ["fact", "available"],
    ["project", "available"],
    ["organization", "available"],
    ["person", "available"],
    ["memory", "available"],
    ["task", "available"],
    ["note", "unavailable"],
  ])

  const program = createProgram({ streams: captureStreams() })
  for (const one of answer.items.filter((item: { tool: string }) => item.tool === "wcat")) {
    const words = one.open.argv.slice(1).filter((word: string) => /^[a-z]+$/.test(word))
    expect(commandAt(program, words), `wcat ${words.join(" ")}`).toBeDefined()
  }
  expect(answer.items.at(-2).open.argv).toEqual(["wcat", "tasks", "show", task.id, "--source", "telegram:1"])
  for (const one of answer.items.slice(3, -1)) expect((await run(...one.open.argv.slice(1))).code).toBe(0)
})

it("names the messenger only for what the store lacks, and never picks its profile", async () => {
  const { root, run } = await setUp()
  writeFileSync(join(root, "tg-state", "accounts", "spare.json"), JSON.stringify({ account: "1" }))
  const missing = "msg:telegram/1/-100/99"
  const { stdout } = await run("show", missing)
  expect(stdout).toContain(`open: tg <profile> messages show ${missing}`)
  expect(stdout).toContain("2 tg profiles are signed in to account 1: spare, work")
  const [item] = envelopeOf((await run("show", missing, "--json")).stdout).items
  expect(item).toMatchObject({ state: "unavailable", tool: "tg" })
  expect(item.open).toMatchObject({ argv: ["tg", "<profile>", "messages", "show", missing] })
  expect(item.open.profiles).toEqual(["spare", "work"])
  const [stored] = envelopeOf((await run("show", "chat:telegram/1/-100", "--json")).stdout).items
  expect(stored.open.argv).toEqual(["wcat", "messages", "list", "chat:telegram/1/-100"])
})

it("refuses a bare number with the references that exist, and a typo with the kind it meant", async () => {
  const { json, run, env } = await setUp()
  const note = await addNote(env, "Harbour plan draft")
  const id = note.ref.slice("note:".length)
  await expect(run("show", id)).rejects.toMatchObject({
    code: "validation_error",
    message: expect.stringContaining(`did you mean ${note.ref}`),
    details: { reason: "ref.bare-number" },
  })
  await json("projects", "add", "Synthetic Harbour", "--key", "SYH")
  await expect(run("projects", "key-documents", "add", "SYH", id, "--reason", "plan")).rejects.toThrow(
    `did you mean ${note.ref}`,
  )
  await expect(run("tasks", "add", id)).rejects.toThrow(`did you mean ${note.ref}`)
  await expect(run("show", "doc:413")).rejects.toMatchObject({ details: { reason: "ref.unknown-kind" } })
})

it("prints one line per item with --compact, keeping each reference, and refuses it with --json", async () => {
  const { json, run, env } = await setUp()
  await addNote(env, "Harbour plan draft", { title: "Harbour plan" })
  await json("facts", "add", "Releases go out on Fridays", "--kind", "decision")

  const facts = await run("facts", "list", "--compact")
  expect(facts.stdout).toMatch(/^fact:1 · decision · accepted · \d{4}-\d\d-\d\d · Releases go out on Fridays$/m)
  const found = await run("search", "all", "budget", "--compact")
  expect(found.stdout).toContain("msg:telegram/1/-100/7 · message · 2026-10-01 ")
  expect(found.stdout).toContain("· Kai Sample · The budget for the harbour plan is ready")
  expect(found.stdout).not.toMatch(/^# (complete|missing)/m)
  await json("projects", "add", "Harbour", "--key", "HBR")
  const evidence = await run(
    "projects",
    "evidence",
    "HBR",
    "--source",
    "telegram:1",
    "--since-time",
    "2026-09-01",
    "--compact",
  )
  expect(evidence.stdout).toContain(
    "msg:telegram/1/-100/7 · project · message · The budget for the harbour plan is ready",
  )
  expect(evidence.stdout).toContain("person:2 · Kai Sample · 1 items")
  const show = await run("show", "chat:telegram/1/-100", "--compact")
  expect(show.stdout).toContain("chat:telegram/1/-100 · chat · available · wcat messages list chat:telegram/1/-100")

  await expect(run("facts", "list", "--compact", "--json")).rejects.toMatchObject({ code: "validation_error" })
  await expect(run("search", "messages", "budget", "--brief", "--compact")).rejects.toThrow(/pick one/)
})

it("gives a note's text with it and cuts a long one, with the step that reads the rest", async () => {
  const { json, env } = await setUp()
  const short = await addNote(env, "Harbour plan draft", { title: "Harbour plan" })
  const long = await addNote(env, `${"é".repeat(SHOWN_CHARS)}tail`, { title: "Long plan" })

  const shown = await json("show", short.ref, long.ref)
  expect(shown.items[0]).toMatchObject({ ref: short.ref, text: "Harbour plan draft", text_length: 18, has_more: false })
  expect(shown.items[1]).toMatchObject({ text_length: SHOWN_CHARS + 4, has_more: true, page: 1, pages: 2 })
  expect(shown.items[1].text).toBe("é".repeat(SHOWN_CHARS - 18))
  expect(shown.next).toEqual([
    expect.objectContaining({ step: "show.page", args: { ref: long.ref, page: 2, max_chars: SHOWN_CHARS - 18 } }),
  ])

  const whole = await json("show", long.ref, "--max-chars", String(SHOWN_CHARS + 4))
  expect(whole.items[0]).toMatchObject({ text: `${"é".repeat(SHOWN_CHARS)}tail`, has_more: false })
  expect(whole.next).toBeUndefined()
})

it("marks a document's text as written by someone else, and prints the text to a person", async () => {
  const { json, run, env } = await setUp()
  const { notes } = await addFolderNotes(env, { "Shared/brief.md": "Dock budget brief.\n" })
  const ref = notes[0]?.ref as string
  expect(ref).toMatch(/^document:/)
  const [item] = (await json("show", ref)).items
  expect(item.text).toBe("Dock budget brief.")
  expect(item.untrusted).toContain("text")
  expect((await run("show", ref)).stdout).toContain("Dock budget brief.")
})

it("reads a 9,000-character document whole in one call, and two long ones share what one call prints", async () => {
  const { json, run, env } = await setUp()
  const paragraph = "Quay crane rota for the winter season, shift by shift. "
  const memo = `${paragraph.repeat(170)}Signed off by the harbour master.`
  const report = `${"Dredging survey line ".repeat(1000)}end of survey`
  const { notes } = await addFolderNotes(env, { "Shared/rota.md": memo, "Shared/survey.md": report })
  const [rota, survey] = notes.map(({ ref }) => ref) as [string, string]
  expect(Array.from(memo).length).toBeGreaterThan(9000)

  const text = (await run("show", rota)).stdout
  expect(text).toContain("Signed off by the harbour master.")
  expect(text).not.toContain("page 1 of")
  expect((await run("show", rota, "--compact")).stdout).toContain("Signed off by the harbour master.")
  const one = await json("show", rota)
  expect(one.items[0]).toMatchObject({ has_more: false, page: 1, pages: 1 })
  expect(one.next).toBeUndefined()

  const both = await json("show", rota, survey)
  const [first, second] = both.items as { text: string; text_length: number; has_more: boolean }[]
  expect(Array.from(first?.text ?? "").length + Array.from(second?.text ?? "").length).toBe(SHOWN_CHARS)
  expect(second).toMatchObject({ has_more: true, text_length: Array.from(report).length })
  expect(both.next).toContainEqual(
    expect.objectContaining({ step: "show.page", args: { ref: survey, page: 2, max_chars: SHOWN_CHARS / 2 } }),
  )
})

it("pages a huge document: says which page of how many, the command for the next, and the last page", async () => {
  const { json, run, env } = await setUp()
  const lines = Array.from({ length: 1500 }, (_, at) => `Line ${String(at + 1).padStart(4, "0")} of the dock log.`)
  const log = `${lines.join("\n")}\nEnd of the dock log.`
  const { notes } = await addFolderNotes(env, { "Shared/dock-log.md": log })
  const ref = notes[0]?.ref as string
  const length = Array.from(log).length
  const pages = Math.ceil(length / SHOWN_CHARS)
  expect(pages).toBeGreaterThan(2)

  const first = (await run("show", ref)).stdout
  expect(first).toContain("Line 0001 of the dock log.")
  expect(first).not.toContain("End of the dock log.")
  expect(first).toContain(`page 1 of ${pages}, ${length} characters in all; next: wcat show ${ref} --page 2`)
  const firstJson = await json("show", ref)
  expect(firstJson.items[0]).toMatchObject({
    page: 1,
    pages,
    page_chars: SHOWN_CHARS,
    has_more: true,
    next_page: `wcat show ${ref} --page 2`,
  })
  expect(firstJson.next).toContainEqual(expect.objectContaining({ step: "show.page", args: { ref, page: 2 } }))

  const second = await json("show", ref, "--page", "2")
  expect(second.items[0].text).toBe(
    Array.from(log)
      .slice(SHOWN_CHARS, 2 * SHOWN_CHARS)
      .join(""),
  )

  const last = (await run("show", ref, "--page", String(pages))).stdout
  expect(last).toContain("End of the dock log.")
  expect(last).toContain(`page ${pages} of ${pages}, ${length} characters in all; this is the last page`)
  const lastJson = await json("show", ref, "--page", String(pages))
  expect(lastJson.items[0]).toMatchObject({ page: pages, pages, has_more: false })
  expect(lastJson.items[0].next_page).toBeUndefined()
  expect(lastJson.next).toBeUndefined()
})

it("answers a pipe in JSON as every CLI does, and a terminal in text", async () => {
  const { env } = await setUp()
  const note = await addNote(env, "Harbour plan draft", { title: "Harbour plan" })
  const at = async (present: boolean, ...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env, terminal: { present } }).exitOverride().parseAsync(args, { from: "user" })
    return { stdout: streams.stdout.join(""), stderr: streams.stderr.join("") }
  }
  const piped = await at(false, "show", note.ref)
  expect(envelopeOf(piped.stdout).items[0]).toMatchObject({ ref: note.ref, text: "Harbour plan draft" })
  const found = await at(false, "search", "all", "harbour")
  const all = envelopeOf(found.stdout)
  expect(all.meta.accounts).toContain("telegram:1")
  expect(all.meta.issues).toContainEqual({ code: "not_found", source: "mail" })
  expect(all.missing).toContainEqual({ field: "items", why: expect.stringMatching(/^mail not searched: no mail/) })
  expect(found.stderr).not.toMatch(/searched:|by words only/)
  expect((await at(false, "show", note.ref, "--compact")).stdout).toMatch(new RegExp(`^${note.ref} · `, "m"))

  const typed = await at(true, "search", "all", "harbour")
  expect(typed.stdout).not.toMatch(/^\{/)
  expect(typed.stderr).toMatch(/^searched: telegram:1/m)
})
