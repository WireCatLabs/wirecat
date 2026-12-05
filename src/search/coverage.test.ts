import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { type CrmActivity, openStore, syncCrm } from "@wirecat/cli-core"
import {
  exampleDeal,
  exampleOrganization,
  examplePerson,
  fakeCrmSource,
  sampleMeeting,
} from "@wirecat/cli-core/testing"
import type { Command } from "commander"
import { beforeAll, expect, it } from "vitest"
import { envelopeOf } from "../../test/answer.js"
import { storeMail } from "../../test/mail-store.js"
import { addFolderNotes, addNote } from "../../test/notes.js"
import { createProgram } from "../program.js"

const TELEGRAM = { provider: "telegram", account: "1" }
const PORTAL = { provider: "example-crm", account: "portal-a" }
const LINEAR = { provider: "linear", account: "acme" }

const message = (id: string, text: string, attachments: { kind: string; name: string }[] = []) => ({
  id,
  chatId: "-100",
  senderId: "9",
  senderName: "Kai Sample",
  timestamp: `2026-10-01T0${id}:00:00.000Z`,
  editedAt: null,
  text,
  outgoing: false,
  attachments,
  replyTo: null,
  forwardedFrom: null,
  reactions: null,
})

let run: (...args: string[]) => Promise<Record<string, unknown>>

beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-coverage-"))
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    MESSAGING_STORE: join(root, "store.db"),
    WCAT_CONFIG_DIR: join(root, "config"),
  }
  delete env.AI_AGENT
  delete env.CLAUDECODE
  const store = await openStore({ env })
  await store.messages.saveMessages(
    TELEGRAM,
    "-100",
    [
      message("1", "Plain words then quillon"),
      message("2", "see attached", [{ kind: "file", name: "a.pdf" }]),
      message("3", "", [{ kind: "voice", name: "v.ogg" }]),
    ],
    { via: "test" },
  )
  const [file] = await store.attachments.fileAttachments(TELEGRAM, { messageId: "2", limit: 10 })
  await store.attachments.keepAttachmentText(file?.pk as number, {
    text: "Scanned page with attaquil inside",
    origin: "agent",
    extractor: "agent",
  })
  await store.messages.keepTranscript(TELEGRAM, "-100", "3", "Spoken words voxadle here", "test")
  await storeMail(store, "me@example.test", [
    {
      uid: "1",
      messageId: "<a@example.test>",
      threadId: "t1",
      receivedAt: "2026-10-02T10:00:00Z",
      subject: "Plain subject",
      from: ["Kai Sample", "kai@example.test"],
      to: [[null, "me@example.test"]],
      text: "The body says marzipel",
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
        title: "Plain review",
        description: "Agenda: calvetto",
        startsAt: Date.UTC(2026, 9, 5, 9),
        endsAt: Date.UTC(2026, 9, 5, 10),
        participants: [],
      },
    ],
    1,
  )
  const meetingAccount = await store.accounts.saveAccount({ provider: "zoom", account: "z1" }, { name: "Zoom" })
  await store.accounts.registerProvider({ name: "asterisk", kind: "meetings", aliases: [], command: "pbx" })
  const callAccount = await store.accounts.saveAccount({ provider: "asterisk", account: "pbx" }, { name: "PBX" })
  for (const [accountId, externalId, text] of [
    [meetingAccount, "m1", "We agreed on meetrona"],
    [callAccount, "c1", "The caller asked about callostra"],
  ] as const) {
    const sample = sampleMeeting()
    await store.meetings.saveMeeting({
      ...sample,
      meeting: { ...sample.meeting, accountId, externalId, startedAt: Date.parse("2026-10-05T12:00:00Z") },
      transcripts: [
        {
          ...sample.transcripts[0],
          rows: [{ ...sample.transcripts[0].rows[0], speakerParticipantPosition: null, speakerName: "Kai", text }],
        },
      ],
      chat: [],
      summaries: [],
    })
    let left: { remaining: number }
    do left = await store.meetings.indexSearch({ accountId, limit: 50 })
    while (left.remaining)
  }
  await store.accounts.saveAccount(LINEAR, { name: "Acme" })
  await store.tracker.save(
    LINEAR,
    "issue",
    [{ externalId: "i1", title: "Plain issue", description: "Steps: trackovy" }],
    1,
  )
  await store.tracker.save(LINEAR, "comment", [{ externalId: "k1", issue: "i1", body: "A comment on commentaro" }], 1)

  await store.accounts.registerProvider({ name: PORTAL.provider, kind: "crm", aliases: [], command: "crm" })
  const crm = fakeCrmSource()
  const activities: CrmActivity[] = [
    {
      externalId: "a1",
      kind: "comment",
      subject: "Call notes",
      body: "The client wants actovine",
      done: true,
      createdAt: 1,
      updatedAt: 1,
      on: [{ kind: "deal", externalId: "d1" }],
    },
  ]

  crm.put("organization", exampleOrganization("c1", { name: "Orgaplume Ltd" }))
  crm.put("person", examplePerson("p1", { name: "Ann Contactelli" }))
  crm.put(
    "deal",
    exampleDeal("d1", {
      title: "Plain deal",
      organization: "c1",
      people: [{ externalId: "p1", role: "contact", primary: true }],
    }),
  )
  await syncCrm(crm, store, PORTAL)
  await store.crm.saveActivities(PORTAL, activities)
  await store.crmFiles.save(PORTAL, {
    externalId: "f1",
    ownerKind: "deal",
    ownerId: "d1",
    ownerAssignee: null,
    source: "record",
    name: "offer.pdf",
    mime: "application/pdf",
    size: 10,
    externalCreatedAt: null,
    localPath: null,
    contentSha256: null,
    text: "The offer lists filomeno",
    extraction: "done",
    extractionError: null,
    downloadedBy: null,
    downloadedAt: 1,
  })
  await store.close()

  await addNote(env, "A note that says notarby", { title: "Plain note" })
  await addFolderNotes(env, { "Shared/brief.md": "The brief names docrumble.\n" })

  run = async (...args: string[]) => {
    const streams = captureStreams()
    const program = createProgram({ streams, env, terminal: { present: true } })
    const quiet = (command: Command) => {
      command.exitOverride()
      for (const child of command.commands) quiet(child)
    }
    quiet(program)
    await program.parseAsync([...args, "--json"], { from: "user" })
    return envelopeOf(streams.stdout.join(""))
  }
  await run("projects", "add", "Plain", "--key", "PLN")
  await run("tasks", "add", "--project", "PLN", "--title", "Plain task", "--description", "Remember taskuvo")
  await run("payments", "add", "10.00", "EUR", "--kind", "in", "--title", "Invoice payrello")
})

// Each kind the store holds, the word only its text (never its title) holds, the search that reads it on its own, and
// what search all answers. `null`: the store holds the text, and no wcat search reads it yet.
const KINDS: [kind: string, word: string, own: string[], all: string | null][] = [
  ["message", "quillon", ["search", "messages"], "message msg:telegram/1/-100/1"],
  ["attachment text", "attaquil", ["search", "messages"], "message msg:telegram/1/-100/2"],
  ["voice transcript", "voxadle", ["search", "messages"], "message msg:telegram/1/-100/3"],
  ["mail", "marzipel", ["search", "mail"], "mail msg:email/me%40example.test/t1/%3Ca%40example.test%3E"],
  ["calendar event", "calvetto", ["search", "all", "--only", "events"], "event event:1"],
  ["meeting transcript", "meetrona", ["search", "meetings", "--source", "zoom:z1"], "meeting meeting:8/1"],
  ["call transcript", "callostra", ["search", "meetings", "--source", "asterisk:pbx"], "meeting meeting:9/2"],
  ["note", "notarby", ["search", "notes"], "note note:1"],
  ["document text", "docrumble", ["search", "notes"], "note document:1"],
  ["tracker issue", "trackovy", ["search", "all", "--only", "tracker"], "issue tracker:linear/acme/issue/i1"],
  [
    "tracker comment",
    "commentaro",
    ["search", "all", "--only", "tracker"],
    "issue_comment tracker:linear/acme/comment/k1",
  ],
  ["CRM deal activity", "actovine", ["search", "all", "--only", "crm"], "deal deal:1"],
  ["CRM file text", "filomeno", ["search", "all", "--only", "crm"], "crm_file crmfile:f1"],
  ["CRM company", "orgaplume", ["search", "all", "--only", "organizations"], "organization organization:1"],
  ["CRM contact", "contactelli", ["search", "people"], "person person:6"],
  ["payment", "payrello", ["search", "all", "--only", "business"], "payment payment:1"],
]

const hitsOf = (answer: Record<string, unknown>) =>
  (answer.items as { kind?: string; ref?: string; locator?: string; type?: string }[]).map(({ kind, ref, locator }) =>
    `${kind ?? ""} ${ref ?? locator ?? ""}`.trim(),
  )

it.each(KINDS)("search all and its own search find %s by a word of its text", async (_, word, own, hit) => {
  expect(hitsOf(await run("search", "all", word))).toContain(hit)
  expect(hitsOf(await run(...own, word)).join("\n")).toContain((hit as string).split(" ")[1])
})

it("search all finds a task by its description and points at the open tasks that hold the words", async () => {
  const answer = await run("search", "all", "taskuvo")
  expect(answer.items).toMatchObject([{ kind: "task", ref: "task:PLN-1", title: "Plain task" }])
  expect(answer.next).toContainEqual(
    expect.objectContaining({ step: "search.tasks", command: "tasks list", args: { query: "taskuvo" } }),
  )
  expect((await run("tasks", "list", "taskuvo")).items).toMatchObject([{ title: "Plain task" }])
})
