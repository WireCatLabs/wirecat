import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { openStore } from "@wirecat/cli-core"
import { sampleMeeting } from "@wirecat/cli-core/testing"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { envelopeOf } from "../../test/answer.js"
import { storeMail } from "../../test/mail-store.js"
import { addFolderNotes, addNote } from "../../test/notes.js"
import { createProgram } from "../program.js"

const TELEGRAM = { provider: "telegram", account: "1" }

const message = (id: string, text: string, timestamp: string) => ({
  id,
  chatId: "-100",
  senderId: "9",
  senderName: "Kai Sample",
  timestamp,
  editedAt: null,
  text,
  outgoing: false,
  attachments: [],
  replyTo: null,
  forwardedFrom: null,
  reactions: null,
})

// tg, max and wa are not installed, none is signed in, and the keyring is out of reach: wcat answers from its store.
let empty: string
beforeEach(() => {
  empty = mkdtempSync(join(tmpdir(), "wcat-no-tools-"))
  vi.stubEnv("PATH", empty)
  vi.stubEnv("DBUS_SESSION_BUS_ADDRESS", "disabled:")
})
afterEach(() => vi.unstubAllEnvs())

const setUp = async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-read-store-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "store.db"), WCTG_STATE_DIR: join(root, "tg-state") }
  const store = await openStore({ env })
  await store.messages.saveMessages(
    TELEGRAM,
    "-100",
    [
      message("6", "Morning all", "2026-10-01T09:00:00.000Z"),
      message("7", "The budget for the harbour plan is ready", "2026-10-01T10:00:00.000Z"),
      message("8", "Thanks Kai", "2026-10-01T11:00:00.000Z"),
    ],
    { via: "test" },
  )
  await store.messages.saveMessages(
    TELEGRAM,
    "-200",
    [
      message(
        "1",
        `The long brief: ${"dock row ".repeat(80)}and the berth fee is 40 euros`,
        "2026-10-02T09:00:00.000Z",
      ),
    ],
    { via: "test" },
  )
  await store.messages.saveMessages(
    TELEGRAM,
    "-300",
    Array.from({ length: 45 }, (_, n) =>
      message(String(n + 1), `ok ${n + 1}`, new Date(Date.UTC(2026, 9, 3, 9, n)).toISOString()),
    ),
    { via: "test" },
  )
  await storeMail(store, "me@example.test", [
    {
      uid: "1",
      messageId: "<a@example.test>",
      threadId: "t1",
      receivedAt: "2026-10-02T10:00:00Z",
      subject: "Harbour budget",
      from: ["Kai Sample", "kai@example.test"],
      to: [[null, "me@example.test"]],
      text: "The dock row is in the sheet",
    },
  ])
  await store.accounts.registerProvider({ name: "google-calendar", kind: "events", aliases: ["gcal"], command: "gcal" })
  const calendarAccount = await store.accounts.saveAccount(
    { provider: "google-calendar", account: "me@example.test" },
    { name: null },
  )
  const [calendar] = await store.calendar.saveCalendars(
    calendarAccount,
    [
      {
        externalId: "primary",
        title: "Main",
        timezone: "UTC",
        accessRole: "owner",
        primary: true,
        syncByDefault: true,
      },
    ],
    1,
  )
  await store.calendar.saveEntries(
    calendar?.id as number,
    [
      {
        externalId: "e1",
        kind: "single",
        status: "confirmed",
        title: "Harbour review",
        startsAt: Date.UTC(2026, 9, 5, 9),
        endsAt: Date.UTC(2026, 9, 5, 10),
        participants: [],
      },
    ],
    1,
  )
  const meetingAccount = await store.accounts.saveAccount({ provider: "zoom", account: "z1" }, { name: "Zoom" })
  const meeting = sampleMeeting()
  meeting.meeting.accountId = meetingAccount
  const saved = await store.meetings.saveMeeting(meeting)
  const linear = { provider: "linear", account: "acme" }
  await store.accounts.saveAccount(linear, { name: "Acme" })
  await store.tracker.save(
    linear,
    "issue",
    [{ externalId: "i1", title: "Harbour budget sheet", description: "The dock row is missing" }],
    Date.now(),
  )
  const dialog = (id: string, title: string) => ({
    id,
    title,
    kind: "dialog" as const,
    unreadCount: 0,
    lastMessageAt: null,
    participantsCount: null,
  })
  await store.chats.saveChats(TELEGRAM, [dialog("77", "Valery Sample"), dialog("88", "Digest Bot")])
  await store.messages.saveMessages(
    TELEGRAM,
    "77",
    ["Any news on the report?", "Ping"].map((text, n) => ({
      ...message(String(n + 1), text, `2026-10-0${n + 4}T09:00:00.000Z`),
      chatId: "77",
      senderId: "1",
      senderName: "Owner Sample",
      outgoing: true,
    })),
    { via: "test" },
  )
  await store.messages.saveMessages(
    TELEGRAM,
    "88",
    [
      {
        ...message("1", "Valery Sample · reports moved to a new folder", "2026-10-06T09:00:00.000Z"),
        chatId: "88",
        senderId: "88",
        senderName: "Digest Bot",
      },
    ],
    { via: "test" },
  )
  await store.close()
  const note = await addNote(env, "Harbour plan draft", { title: "Harbour plan" })
  const { notes } = await addFolderNotes(env, { "Shared/brief.md": "Dock budget brief.\n" })
  const run = async (...args: string[]) => {
    const streams = captureStreams()
    process.exitCode = 0
    await createProgram({ streams, env }).exitOverride().parseAsync(args, { from: "user" })
    return { stdout: streams.stdout.join(""), stderr: streams.stderr.join(""), code: process.exitCode }
  }
  const json = async (...args: string[]) => envelopeOf((await run(...args, "--json")).stdout)
  const fact = (await json("facts", "add", "Releases go out on Fridays", "--kind", "decision")).item
  const project = (await json("projects", "add", "Synthetic Harbour", "--key", "SYH")).item
  const organization = (await json("organizations", "add", "Example Org", "--kind", "company")).item
  const memory = (
    await json(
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
  ).item
  const { task } = (await json("tasks", "add", "msg:telegram/1/-100/7", "--type", "request")).item
  const email = "msg:email/me%40example.test/t1/%3Ca%40example.test%3E"
  return {
    run,
    json,
    refs: {
      message: "msg:telegram/1/-100/7",
      chat: "chat:telegram/1/-100",
      contact: "contact:telegram/9",
      email,
      email_thread: "chat:email/me%40example.test/t1",
      note: note.ref,
      document: notes[0]?.ref as string,
      event: "event:1",
      meeting: `meeting:${meetingAccount}/${saved.meeting.id}`,
      tracker: "tracker:linear/acme/issue/i1",
      person: "person:2",
      organization: organization.ref,
      project: project.ref,
      task: `task:${task.id}`,
      fact: fact.ref,
      memory: memory.ref,
    },
  }
}

const TEXTS: Record<string, string> = {
  message: "The budget for the harbour plan is ready",
  email: "The dock row is in the sheet",
  note: "Harbour plan draft",
  document: "Dock budget brief.",
  tracker: "The dock row is missing",
}

it("shows every kind of reference from the store, with no messenger CLI installed or signed in", async () => {
  const { run, refs } = await setUp()

  const { stdout, code } = await run("show", ...Object.values(refs), "--json")
  expect(code).toBe(0)
  const items = envelopeOf(stdout).items as { ref: string; kind: string; state: string; tool: string; text?: string }[]
  expect(items.map(({ kind }) => kind)).toEqual(Object.keys(refs))
  for (const item of items) {
    expect(item, item.kind).toMatchObject({ state: "available", tool: "wcat" })
    if (TEXTS[item.kind]) expect(item.text, item.kind).toContain(TEXTS[item.kind])
  }

  const text = await run("show", refs.message)
  expect(text.stdout).toContain("The budget for the harbour plan is ready")
  expect(text.stdout).toContain(`open: wcat messages show ${refs.message}`)
})

it("opens every reference with a wcat command that reads it, never another CLI", async () => {
  const { run, json, refs } = await setUp()
  const items = (await json("show", ...Object.values(refs))).items as { kind: string; open: { argv: string[] } }[]
  for (const { kind, open } of items) {
    expect(open.argv[0], kind).toBe("wcat")
    const opened = await run(...open.argv.slice(1), "--json")
    expect(opened.code, `${kind}: ${open.argv.join(" ")}`).toBe(0)
  }
  const chat = await json("messages", "list", refs.chat)
  expect(chat.items.map(({ text }: { text: string }) => text)).toEqual([
    "Morning all",
    "The budget for the harbour plan is ready",
    "Thanks Kai",
  ])
  const thread = await json("messages", "list", refs.email_thread)
  expect(thread.items[0].text).toContain("The dock row is in the sheet")
})

it("reads a found message with its neighbours, and a chat page by page", async () => {
  const { json, refs, run } = await setUp()
  const around = await json("messages", "show", refs.message, "--before-n", "1", "--after-n", "1")
  expect(around.items.map(({ ref }: { ref: string }) => ref)).toEqual([
    "msg:telegram/1/-100/6",
    refs.message,
    "msg:telegram/1/-100/8",
  ])

  const talk = await json("messages", "show", refs.message)
  const opened = talk.items.filter(({ opened }: { opened?: boolean }) => opened)
  expect(opened.map(({ ref }: { ref: string }) => ref)).toEqual([refs.message])
  expect(talk.items.length).toBeGreaterThan(1)
  const long = await run("messages", "show", "msg:telegram/1/-200/1", "--compact")
  expect(long.stdout).toContain("and the berth fee is 40 euros")
  const busy = await json("messages", "show", "msg:telegram/1/-300/1")
  expect(busy.items).toHaveLength(41)
  expect(JSON.stringify(busy.next)).toContain("msg:telegram/1/-300/42")

  const newest = await json("messages", "list", refs.chat, "--limit", "2")
  expect(newest.items.map(({ id }: { id: string }) => id)).toEqual(["7", "8"])
  expect(newest.page).toMatchObject({ has_more: true, next_cursor: "7" })
  const older = await json("messages", "list", refs.chat, "--limit", "2", "--cursor", newest.page.next_cursor)
  expect(older.items.map(({ id }: { id: string }) => id)).toEqual(["6"])
  expect(older.page.has_more).toBe(false)

  const since = await json("messages", "list", refs.chat, 'date>="2026-10-01T10:30:00Z"')
  expect(since.items.map(({ id }: { id: string }) => id)).toEqual(["8"])
  await expect(json("messages", "list", refs.message)).rejects.toMatchObject({ code: "validation_error" })
})

// A private chat holding only the owner's asks, then a bot's digest naming that person, were read as the person's
// latest message (benchmark miss U9, 2026-12-11).
it("says when a private chat holds none of the other side's messages, and marks a bot's message", async () => {
  const { run } = await setUp()

  const mine = await run("messages", "list", "chat:telegram/1/77", "--compact")
  expect(mine.stdout).toContain("Valery Sample wrote none of the 2 messages shown: all are the owner's")
  const talk = await run("messages", "show", "msg:telegram/1/77/1", "--after-n", "1", "--compact")
  expect(talk.stdout).toContain("Valery Sample wrote none of the 2 messages shown")
  const digest = await run("messages", "show", "msg:telegram/1/88/1", "--compact")
  expect(digest.stdout).toMatch(/Digest Bot → me · bot · /)
  const other = await run("messages", "list", "chat:telegram/1/-100", "--compact")
  expect(other.stdout).not.toContain("wrote none")
})
