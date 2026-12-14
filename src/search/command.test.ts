import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { openStore } from "@wirecat/cli-core"
import type { Command } from "commander"
import { expect, it, vi } from "vitest"
import { answerOf } from "../../test/answer.js"
import { storeMail } from "../../test/mail-store.js"
import { addNote } from "../../test/notes.js"
import { createProgram } from "../program.js"

it("searches three typed resources together, separates mail and messages, and filters native note/message types", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-resources-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  const message = {
    id: "1",
    chatId: "7",
    senderId: "9",
    senderName: null,
    timestamp: "2026-10-09T00:00:00Z",
    editedAt: null,
    text: "Sharedsignal synthetic",
    outgoing: false,
    attachments: [],
    replyTo: null,
    forwardedFrom: null,
    reactions: null,
  }
  await store.messages.saveMessages({ provider: "telegram", account: "1" }, "7", [message], { via: "test" })
  await store.messages.saveMessages({ provider: "email", account: "mailbox" }, "7", [message], { via: "test" })
  const internal = await store.notes.addNote({ text: "Sharedsignal internal" })
  const folder = await store.notes.addFolder({ name: "Unbound synthetic folder" })
  const file = await store.notes.saveFileNote({
    folderId: folder.id,
    path: "plan.md",
    title: "Plan",
    text: "Sharedsignal file",
  })
  await store.accounts.saveAccount({ provider: "notes", account: "synthetic-legacy" }, { name: null })
  await store.tasks.insert({
    id: "legacy-note-task",
    source: file.note.ref,
    sourceKind: "note",
    account: "notes:synthetic-legacy",
    group: file.note.ref,
    kind: "request",
    state: "open",
    origin: "owner",
    createdAt: new Date("2026-10-09T00:00:00Z"),
  })
  await store.close()
  const run = async (...args: string[]) => {
    const streams = captureStreams()
    const program = createProgram({ streams, env })
    const override = (command: Command) => {
      command.exitOverride()
      command.configureOutput({ writeErr: () => {} })
      for (const child of command.commands) override(child)
    }
    override(program)
    await program.parseAsync([...args, "--json"], { from: "user" })
    return answerOf(streams.stdout.join(""))
  }
  const all = await run("search", "all", "Sharedsignal", "--exact")
  expect(all.next.map(({ args }: { args: { query: string } }) => args.query)).toEqual([`source:"${file.note.ref}"`])
  expect(all.items.map((item: { kind: string }) => item.kind).sort()).toEqual(["mail", "message", "note", "note"])
  expect(all.items.map((item: { ref: string }) => item.ref)).toEqual(
    expect.arrayContaining([internal.ref, file.note.ref]),
  )
  expect((await run("search", "messages", "Sharedsignal")).items.map((item: { ref: string }) => item.ref)).toEqual([
    "msg:telegram/1/7/1",
  ])
  await expect(run("search", "messages", "Sharedsignal AND in:email")).rejects.toMatchObject({
    code: "validation_error",
    message: expect.stringContaining("search mail"),
  })
  expect((await run("search", "mail", "Sharedsignal")).items.map((item: { ref: string }) => item.ref)).toEqual([
    "msg:email/mailbox/7/1",
  ])
  expect((await run("search", "messages", "Sharedsignal NOT has:attachment")).items).toHaveLength(1)
  expect((await run("search", "messages", "Sharedsignal has:file")).items).toEqual([])
  expect(
    (await run("search", "notes", "Sharedsignal source:internal", "--limit", "5", "--page", "1")).items.map(
      (hit: { ref: string }) => hit.ref,
    ),
  ).toEqual([internal.ref])
  expect(
    (await run("search", "notes", "Sharedsignal", "--source", `notes:${folder.id}`)).items.map(
      (hit: { ref: string }) => hit.ref,
    ),
  ).toEqual([file.note.ref])
  for (const args of [
    ["search", "Sharedsignal"],
    ["notes", "search", "Sharedsignal"],
    ["search", "all", "Sharedsignal", "--all"],
    ["search", "notes", "Sharedsignal", "--source", "file"],
  ])
    await expect(run(...args)).rejects.toHaveProperty("code")
})

it("searches every mail account, or with --source only that address", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-mail-accounts-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  const message = {
    id: "1",
    chatId: "7",
    senderId: "9",
    senderName: null,
    timestamp: "2026-10-09T00:00:00Z",
    editedAt: null,
    text: "Lighthouse synthetic",
    outgoing: false,
    attachments: [],
    replyTo: null,
    forwardedFrom: null,
    reactions: null,
  }
  for (const account of ["alice@example.com", "bob@example.com"])
    await store.messages.saveMessages({ provider: "email", account }, "7", [message], { via: "test" })
  await store.close()
  const run = async (...args: string[]) => {
    const streams = captureStreams()
    const program = createProgram({ streams, env })
    const override = (command: Command) => {
      command.exitOverride()
      command.configureOutput({ writeErr: () => {} })
      for (const child of command.commands) override(child)
    }
    override(program)
    await program.parseAsync([...args, "--json"], { from: "user" })
    return answerOf(streams.stdout.join(""))
      .items.map((item: { ref: string }) => item.ref)
      .sort()
  }

  expect(await run("search", "mail", "Lighthouse")).toEqual([
    "msg:email/alice%40example.com/7/1",
    "msg:email/bob%40example.com/7/1",
  ])
  expect(await run("search", "mail", "Lighthouse", "--source", "email:bob@example.com")).toEqual([
    "msg:email/bob%40example.com/7/1",
  ])
  await expect(run("search", "mail", "Lighthouse", "--source", "email:carol@example.com")).rejects.toMatchObject({
    code: "not_found",
    message: expect.stringContaining("alice@example.com, bob@example.com"),
  })
  expect(await run("search", "mail", "Lighthouse", "--source", "email:bob@example.com")).toEqual([
    "msg:email/bob%40example.com/7/1",
  ])
  expect(await run("search", "mail", "Lighthouse", "--source", "email")).toHaveLength(2)
  await expect(run("search", "mail", "Lighthouse", "--source", "notes")).rejects.toMatchObject({
    code: "validation_error",
  })

  const streams = captureStreams()
  await createProgram({ streams, env }).parseAsync(
    ["search", "mail", "Lighthouse", "--source", "email:bob@example.com", "--json"],
    { from: "user" },
  )
  expect(streams.stderr.join("")).toBe("")
})

it("shows each email reference first, with its people, labels, subject and an excerpt, at the detail asked", async () => {
  vi.stubEnv("TZ", "Europe/Madrid")
  const root = mkdtempSync(join(tmpdir(), "wcat-mail-detail-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  const accountId = await store.accounts.saveAccount(
    { provider: "email", account: "owner@example.com" },
    { name: null },
  )
  // Over cli-core's WHOLE_HIT_CHARS (1,200): a shorter mail comes whole, with no excerpt to test.
  const body = `${"Notes from the planning call. ".repeat(45)}The offsite budget is approved.`
  await store.mail.saveThread({
    accountId,
    externalId: "thread-1",
    now: Date.UTC(2026, 9, 1),
    emails: [
      {
        externalId: "<one@example.com>",
        subject: "Offsite",
        from: { address: "alice@example.com", name: "Alice Example" },
        to: [{ address: "bob@example.com", name: "Bob Sample" }],
        cc: [{ address: "kai@example.com", name: "Kai Sample" }],
        sentAt: Date.UTC(2026, 9, 1),
        bodyText: body,
        mailboxes: [{ externalId: "starred", name: "Starred", kind: null }],
      },
    ],
  })
  await store.close()
  const run = async (...args: string[]) => {
    const streams = captureStreams()
    const program = createProgram({ streams, env })
    const override = (command: Command) => {
      command.exitOverride()
      command.configureOutput({ writeErr: () => {} })
      for (const child of command.commands) override(child)
    }
    override(program)
    await program.parseAsync(args, { from: "user" })
    return streams.stdout.join("")
  }

  const shown = await run("search", "mail", "budget")
  vi.unstubAllEnvs()
  expect(shown.split("\n")).toEqual([
    "msg:email/owner%40example.com/thread-1/%3Cone%40example.com%3E",
    "  2026-10-01 02:00 +02:00  Alice Example  to Bob Sample · cc Kai Sample · Starred · personal, direct",
    "  Offsite",
    expect.stringMatching(/^ {2}….*The offsite budget is approved\.$/),
    "showing 1–1 of 1",
    "",
  ])
  expect(shown).not.toContain(body)
  expect(await run("search", "mail", "budget", "--full")).toContain(body)

  const [hit] = answerOf(await run("search", "mail", "budget", "--json")).items
  expect(hit).not.toHaveProperty("text")
  expect(hit.email).toMatchObject({
    to: [{ address: "bob@example.com" }],
    cc: [{ address: "kai@example.com" }],
    labels: ["Starred"],
  })
  expect(Object.keys(answerOf(await run("search", "mail", "budget", "--json", "--brief")).items[0]).sort()).toEqual([
    "chat_title",
    "excerpt",
    "ref",
    "score",
    "sender_name",
    "timestamp",
    "timestamp_local",
  ])
})

it("narrows a search to the text of files with content:, in search messages and search all", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-attachment-text-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const key = { provider: "telegram", account: "1" }
  const store = await openStore({ env })
  await store.messages.saveMessages(
    key,
    "7",
    [
      {
        id: "1",
        chatId: "7",
        senderId: "9",
        senderName: null,
        timestamp: "2026-10-09T00:00:00Z",
        editedAt: null,
        text: "see attached",
        outgoing: false,
        attachments: [{ kind: "file", name: "a.pdf" }],
        replyTo: null,
        forwardedFrom: null,
        reactions: null,
      },
    ],
    { via: "test" },
  )
  const [file] = await store.attachments.fileAttachments(key, { limit: 10 })
  await store.attachments.keepAttachmentText(file?.pk as number, {
    text: "Synthetic invoice 42",
    origin: "agent",
    extractor: "agent",
  })
  await store.close()
  const run = async (...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env }).parseAsync([...args, "--json"], { from: "user" })
    return answerOf(streams.stdout.join("")).items.map(
      (item: { locator?: string; ref?: string }) => item.locator ?? item.ref,
    )
  }
  expect(await run("search", "messages", "content:invoice")).toEqual(["msg:telegram/1/7/1"])
  expect(await run("search", "all", "content:invoice")).toEqual(["msg:telegram/1/7/1"])
})

it("search all runs as no stored account and names every account it read", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-all-accounts-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  const message = {
    id: "1",
    chatId: "7",
    senderId: "9",
    senderName: null,
    timestamp: "2026-10-09T00:00:00Z",
    editedAt: null,
    text: "Beaconword synthetic",
    outgoing: false,
    attachments: [],
    replyTo: null,
    forwardedFrom: null,
    reactions: null,
  }
  for (const key of [
    { provider: "email", account: "a@example.com" },
    { provider: "max", account: "2" },
    { provider: "telegram", account: "1" },
    // No slk entry in the store, as an import of a Slack export leaves it.
    { provider: "slack", account: "U07HD0001" },
  ])
    await store.messages.saveMessages(key, "7", [message], { via: "test" })
  const folder = await store.notes.addFolder({ name: "Synthetic folder" })
  const drive = await store.notes.documentsAccount({ provider: "google-drive", account: "u1" }, true)
  await store.accounts.saveAccount({ provider: "google-sheets", account: "synthetic-sheet" }, { name: null })
  await store.close()
  const streams = captureStreams()
  await createProgram({ streams, env }).parseAsync(["search", "all", "Beaconword", "--json"], { from: "user" })
  const answer = answerOf(streams.stdout.join(""))
  expect(answer.items.map((item: { ref: string }) => item.ref).sort()).toEqual([
    "msg:email/a%40example.com/7/1",
    "msg:max/2/7/1",
    "msg:slack/U07HD0001/7/1",
    "msg:telegram/1/7/1",
  ])
  expect(answer.meta.accounts.sort()).toEqual(
    [
      "business:internal",
      "crm:internal",
      "max:2",
      "slack:U07HD0001",
      "telegram:1",
      "email:a@example.com",
      "notes:internal",
      `notes:${folder.id}`,
      `notes:${drive?.id}`,
      "wirecat:internal",
    ].sort(),
  )

  const text = captureStreams()
  await createProgram({ streams: text, env }).parseAsync(["search", "all", "Beaconword"], { from: "user" })
  expect(text.stderr.join("")).toContain("searched: ")
  expect(text.stderr.join("")).toContain("telegram:1")
  expect(text.stderr.join("")).toContain("google-sheets:synthetic-sheet not searched")
  expect(text.stderr.join("")).not.toContain("undefined")
})

it("search all finds calendar events in every calendar, names each one read, and --only events reads them alone", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-all-events-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  await store.accounts.registerProvider({ name: "google-calendar", kind: "events", aliases: ["gcal"], command: "gcal" })
  for (const account of ["work@example.test", "home@example.test"]) {
    const id = await store.accounts.saveAccount({ provider: "google-calendar", account }, { name: null })
    const [calendar] = await store.calendar.saveCalendars(
      id,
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
          externalId: `quillmark-${account}`,
          kind: "single",
          status: "confirmed",
          title: `Quillmark planning ${account.split("@")[0]}`,
          startsAt: Date.UTC(2099, 0, 5, 9),
          endsAt: Date.UTC(2099, 0, 5, 10),
        },
      ],
      1,
    )
  }
  await store.messages.saveMessages(
    { provider: "telegram", account: "1" },
    "7",
    [
      {
        id: "1",
        chatId: "7",
        senderId: "9",
        senderName: null,
        timestamp: "2026-10-09T00:00:00Z",
        editedAt: null,
        text: "Quillmark notes",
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
  const search = async (...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env }).parseAsync(["search", "all", ...args], { from: "user" })
    return streams
  }

  const answer = answerOf((await search("Quillmark", "--exact", "--json")).stdout.join(""))
  expect(answer.items.map((item: { kind: string }) => item.kind).sort()).toEqual(["event", "event", "message"])
  expect(answer.meta.accounts).toEqual(
    expect.arrayContaining(["google-calendar:work@example.test", "google-calendar:home@example.test", "telegram:1"]),
  )

  const events = answerOf((await search("Quillmark", "--exact", "--only", "events", "--json")).stdout.join(""))
  expect(events.items.map((item: { title: string }) => item.title).sort()).toEqual([
    "Quillmark planning home",
    "Quillmark planning work",
  ])
  expect(events.items[0].ref).toMatch(/^event:\d+$/)
  expect(events.items[0].untrusted).toEqual(["title", "excerpt", "sender_name"])
  expect(answer.items.find((item: { kind: string }) => item.kind === "message")?.untrusted).toEqual([
    "title",
    "excerpt",
    "sender_name",
    "attachments.name",
  ])
  expect(events.meta.accounts.sort()).toEqual([
    "google-calendar:home@example.test",
    "google-calendar:work@example.test",
  ])

  const text = await search("Quillmark", "--only", "events")
  expect(text.stderr.join("")).toContain("google-calendar:work@example.test")
  expect(text.stderr.join("")).toMatch(/Events by words only: /)
  expect(text.stdout.join("")).toMatch(/event {2}event:\d+/)
})

it("search messages names the history gap of a chat held in part; search all only beside a period it does not hold", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-partial-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  const account = { provider: "telegram", account: "1" }
  const message = {
    id: "1",
    chatId: "7",
    senderId: "9",
    senderName: null,
    timestamp: "2026-10-09T00:00:00Z",
    editedAt: null,
    text: "Partialsignal synthetic",
    outgoing: false,
    attachments: [],
    replyTo: null,
    forwardedFrom: null,
    reactions: null,
  }
  await store.messages.saveMessages(account, "7", [message], { via: "test" })
  await store.sync.markRange(account, "7", 1, 1)
  await store.close()
  const run = async (...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env })
      .exitOverride()
      .parseAsync([...args, "--json"], { from: "user" })
    return JSON.parse(streams.stdout.join(""))
  }
  const messages = await run("search", "messages", "Partialsignal")
  expect(messages.meta.complete).toBe(false)
  expect(messages.missing).toEqual(expect.arrayContaining([expect.objectContaining({ step: "messages.sync" })]))
  const inside = await run("search", "all", "Partialsignal", "--exact")
  expect(inside.items).toHaveLength(1)
  expect(inside.missing ?? []).not.toEqual(expect.arrayContaining([expect.objectContaining({ field: "coverage" })]))
  const before = await run("search", "all", "Partialsignal date:2024-03-01", "--exact")
  expect(before.meta.complete).toBe(false)
  expect(before.missing).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        field: "coverage",
        step: "messages.sync",
        why: expect.stringContaining("`tg <profile> messages sync --all --since-time 2024-03-01` fills it"),
      }),
    ]),
  )
  const streams = captureStreams()
  await createProgram({ streams, env })
    .exitOverride()
    .parseAsync(["search", "all", "Partialsignal", "--exact", "--compact"], { from: "user" })
  const compact = streams.stdout.join("")
  expect(compact).toContain("Partialsignal synthetic")
  expect(compact).not.toMatch(/^# (missing|complete)/m)
})

it("search messages finds a reply that does not name its topic when asked a question, and stays strict for words", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-reply-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  const message = (id: string, text: string, extra: object = {}) => ({
    id,
    chatId: "7",
    senderId: "9",
    senderName: null,
    timestamp: `2026-10-0${id}T00:00:00Z`,
    editedAt: null,
    text,
    outgoing: false,
    attachments: [],
    replyTo: null,
    forwardedFrom: null,
    reactions: null,
    ...extra,
  })
  await store.messages.saveMessages(
    { provider: "max", account: "2" },
    "7",
    [
      message("1", "Can you sync the Quillmark price list every night?"),
      message("2", "Let us leave that until summer", { replyToId: "1" }),
    ],
    { via: "test" },
  )
  await store.close()
  const refs = async (...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env }).parseAsync(["search", "messages", ...args, "--json"], { from: "user" })
    return answerOf(streams.stdout.join("")).items.map((item: { ref: string }) => item.ref)
  }
  expect(await refs("when will the Quillmark price sync happen?")).toContain("msg:max/2/7/2")
  expect(await refs("Quillmark")).toEqual(["msg:max/2/7/1"])
})

it("search all finds a time in the words of a question, and names the word no note holds when nothing has them all", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-time-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  for (const day of [1, 2, 3])
    await store.notes.addNote({ text: `Steering committee meeting ${day}: the review moved to 10:30.` })
  await store.close()
  const run = async (query: string) => {
    const streams = captureStreams()
    await createProgram({ streams, env }).parseAsync(["search", "all", query, "--json"], { from: "user" })
    return answerOf(streams.stdout.join(""))
  }

  expect((await run("steering committee 10:30")).items).toHaveLength(3)
  expect((await run("When is the steering committee meeting? Answer as HH:MM.")).items).toHaveLength(3)
  const none = await run("steering committee xyzzy")
  expect(none.items).toEqual([])
  expect(none.missing).toContainEqual({ field: "items", why: expect.stringContaining('holds "xyzzy"') })
})

it("search all --harder without the owner's consent sends nothing and says why, in the plain order", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-harder-"))
  // The shared settings, where the consent lives, stay in the temp folder whatever the shell sets.
  const env = {
    ...process.env,
    MESSAGING_STORE: join(root, "m.db"),
    WCAT_CONFIG_DIR: join(root, "config"),
    WIRECAT_CONFIG_DIR: join(root, "wirecat"),
  }
  const store = await openStore({ env })
  for (const n of ["1", "2"])
    await store.messages.saveMessages(
      { provider: "telegram", account: "1" },
      "7",
      [
        {
          id: n,
          chatId: "7",
          senderId: "9",
          senderName: null,
          timestamp: `2026-10-0${n}T00:00:00Z`,
          editedAt: null,
          text: "Harderword synthetic",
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
  const sent = vi.spyOn(globalThis, "fetch")
  const plain = captureStreams()
  await createProgram({ streams: plain, env }).parseAsync(["search", "all", "Harderword", "--json"], { from: "user" })
  const json = captureStreams()
  await createProgram({ streams: json, env }).parseAsync(["search", "all", "Harderword", "--harder", "--json"], {
    from: "user",
  })
  const text = captureStreams()
  await createProgram({ streams: text, env }).parseAsync(["search", "all", "Harderword", "--harder"], { from: "user" })

  const refs = (streams: typeof plain) =>
    answerOf(streams.stdout.join("")).items.map((item: { ref: string }) => item.ref)
  expect(refs(json)).toEqual(refs(plain))
  expect(answerOf(json.stdout.join("")).missing).toContainEqual({
    field: "order",
    why: expect.stringContaining("wcat models search-consents set "),
  })
  expect(answerOf(json.stdout.join("")).meta.ranking).toEqual({
    applied: false,
    reason_id: "harder.no-consent",
    provider: "anthropic",
    model: "claude-haiku-5-5",
    endpoint: "https://api.anthropic.com",
    sent: 0,
    cost_usd: 0,
    ms: expect.any(Number),
  })
  expect(answerOf(plain.stdout.join("")).meta).not.toHaveProperty("ranking")
  expect(text.stderr.join("")).toContain("not reordered by the model")
  expect(sent).not.toHaveBeenCalled()
  sent.mockRestore()
})

it("reads days in the zone asked, keeps the page to --limit, shows each hit at the detail asked, and keeps fraud in place under --plain-order", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-search-options-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  // Over cli-core's WHOLE_HIT_CHARS (1,200), so --brief has a tail to cut.
  const long = `Zonedword ${"synthetic filler ".repeat(80)}tailword`
  const message = (id: string, timestamp: string) => ({
    id,
    chatId: "7",
    senderId: "9",
    senderName: null,
    timestamp,
    editedAt: null,
    text: long,
    outgoing: false,
    attachments: [],
    replyTo: null,
    forwardedFrom: null,
    reactions: null,
  })
  // 03:00 UTC on the 9th is still the 8th in Los Angeles.
  await store.messages.saveMessages(
    { provider: "telegram", account: "1" },
    "7",
    [message("1", "2026-10-09T03:00:00Z"), message("2", "2026-10-05T12:00:00Z")],
    { via: "test" },
  )
  const folder = await store.notes.addFolder({ name: "Synthetic zone folder" })
  await store.notes.saveFileNote({ folderId: folder.id, path: "late.md", title: "Late", text: "Zonedword note" })
  await store.notes.dateFileNotes(folder.id, [{ path: "late.md", modifiedAt: "2026-10-09T03:00:00Z" }])
  const mail = (uid: string, from: string, text: string) => ({
    uid,
    messageId: `zoned-${uid}`,
    threadId: `t${uid}`,
    receivedAt: "2026-10-09T03:00:00Z",
    subject: "Zonedword invoice",
    from: [null, from] as [null, string],
    to: [[null, "me@example.test"]] as [null, string][],
    text,
  })
  await storeMail(store, "me@example.test", [
    mail("1", "fraud@example.test", "Zonedword Zonedword Zonedword urgent"),
    mail("2", "friend@example.test", "Zonedword"),
  ])
  // As the mail CLI's sender scoring leaves them: on each hit for search mail, in the sync state for search all.
  const mailbox = { provider: "email", account: "me@example.test" }
  const stored = await store.accounts.storedAccount(mailbox)
  const fraud = { address: "fraud@example.test", score: 90, signals: ["synthetic"], demoted: true }
  await store.mail.setSenderScores(stored?.id ?? 0, [fraud], Date.now())
  await store.sync.setSyncState(mailbox, "mail_sender_scores", JSON.stringify({ demoted: [fraud.address] }))
  await store.close()
  const run = async (...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env }).exitOverride().parseAsync(args, { from: "user" })
    return streams.stdout.join("")
  }
  const refs = async (...args: string[]) =>
    answerOf(await run(...args, "--json")).items.map((item: { ref: string }) => item.ref)

  const pacific = ["--timezone", "America/Los_Angeles"]
  expect(await refs("search", "messages", "Zonedword date:2026-10-08", ...pacific)).toEqual(["msg:telegram/1/7/1"])
  expect(await refs("search", "messages", "Zonedword date:2026-10-08", "--timezone", "UTC")).toEqual([])
  expect(await refs("search", "all", "Zonedword date:2026-10-08", "--only", "messages", ...pacific)).toEqual([
    "msg:telegram/1/7/1",
  ])
  expect(await refs("search", "mail", "Zonedword date:2026-10-08", ...pacific)).toHaveLength(2)
  expect(await refs("search", "mail", "Zonedword date:2026-10-08", "--timezone", "UTC")).toEqual([])
  expect(await refs("search", "notes", "Zonedword date:2026-10-08", ...pacific)).toHaveLength(1)
  expect(await refs("search", "notes", "Zonedword date:2026-10-08", "--timezone", "UTC")).toEqual([])

  expect(await refs("search", "messages", "Zonedword", "--limit", "1")).toHaveLength(1)
  expect(await refs("search", "mail", "Zonedword", "--limit", "1")).toHaveLength(1)
  const brief = await run("search", "messages", "Zonedword", "--brief")
  const full = await run("search", "messages", "Zonedword", "--full")
  expect(full).toContain("tailword")
  expect(brief).not.toContain("tailword")

  const fraudLast = await refs("search", "mail", "Zonedword")
  const plain = await refs("search", "mail", "Zonedword", "--plain-order")
  expect(fraudLast).toHaveLength(2)
  expect(plain).toEqual([...fraudLast].reverse())
  const all = await refs("search", "all", "Zonedword", "--only", "mail")
  expect(await refs("search", "all", "Zonedword", "--only", "mail", "--plain-order")).toEqual([...all].reverse())
})

it("search memories keeps the page to --limit", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-search-memories-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const run = async (...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env })
      .exitOverride()
      .parseAsync([...args, "--json"], { from: "user" })
    return answerOf(streams.stdout.join(""))
  }
  const note = await addNote(env, "Synthetic Fridays")
  for (const text of ["Bob Sample prefers Fridays", "Carol Sample also likes Fridays"])
    await run("memories", "add", text, "--kind", "preference", "--scope", "work", "--evidence", note.ref)
  expect((await run("search", "memories", "Fridays")).items).toHaveLength(2)
  expect((await run("search", "memories", "Fridays", "--limit", "1")).items).toHaveLength(1)
  // No memory holds "when" or "meet": a question finds the ones holding some of its words, as every search does.
  expect((await run("search", "memories", "When", "does", "Bob", "meet?")).items).toEqual([
    expect.objectContaining({ text: "Bob Sample prefers Fridays", found_by: ["words"] }),
  ])
  expect((await run("search", "memories", "Fridays -Carol")).items).toHaveLength(1)
  expect((await run("search", "memories", "Friday", "--exact")).items).toEqual([])
})

it.each([["all"], ["messages"], ["mail"], ["notes"], ["memories"], ["people"], ["meetings"]])(
  "search %s takes --timeout, which startCli reads before the program runs",
  async (kind) => {
    const root = mkdtempSync(join(tmpdir(), "wcat-search-timeout-"))
    const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
    await (await openStore({ env })).close()
    const program = createProgram({ streams: captureStreams(), env }).exitOverride()
    // An empty store fails some searches after parsing, which is all this needs.
    await program.parseAsync(["search", kind, "budget", "--timeout", "2m", "--json"], { from: "user" }).catch(() => {})
    const leaf = program.commands
      .find((command) => command.name() === "search")
      ?.commands.find((c) => c.name() === kind)
    expect(leaf?.opts().timeout).toBe("2m")
  },
)

it("search all with a query of dates alone names no lane that reads words only, unless --only asks for it", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-dates-alone-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  await (await openStore({ env })).close()
  const search = async (...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env }).parseAsync(["search", "all", "date:[2024-03-01 TO 2024-04-01}", ...args], {
      from: "user",
    })
    return streams.stderr.join("")
  }
  expect(await search()).not.toMatch(/(people|tags|projects|organizations|memories|posts|crm|business) not searched/)
  expect(await search("--only", "notes,people")).toMatch(/people not searched/)
})

it("search all puts a newer record that may correct the first hit under it, --compact too, and --no-later leaves it out", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-later-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  const message = (chatId: string, id: string, timestamp: string, text: string) => ({
    id,
    chatId,
    senderId: "9",
    senderName: null,
    timestamp,
    editedAt: null,
    text,
    outgoing: false,
    attachments: [],
    replyTo: null,
    forwardedFrom: null,
    reactions: null,
  })
  const account = { provider: "telegram", account: "1" }
  await store.messages.saveMessages(
    account,
    "7",
    [message("7", "1", "2025-05-28T12:40:00Z", "Booked a window table at Wenheyou for our anniversary dinner")],
    { via: "test" },
  )
  await store.messages.saveMessages(
    account,
    "8",
    [message("8", "1", "2025-06-03T18:15:00Z", "Cancelled Wenheyou, booked the rooftop at Huayuan Hotel instead")],
    { via: "test" },
  )
  await store.close()
  const output = async (...extra: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env }).parseAsync(
      ["search", "all", "anniversary dinner", "--only", "messages", "--exact", ...extra],
      { from: "user" },
    )
    return streams.stdout.join("")
  }
  const run = async (...extra: string[]) => answerOf(await output("--json", ...extra)).items

  const [first] = await run()
  expect(first.later).toEqual([expect.objectContaining({ ref: "msg:telegram/1/8/1", kind: "message" })])
  const [plain] = await run("--no-later")
  expect(plain.ref).toBe(first.ref)
  expect(plain).not.toHaveProperty("later")
  expect(await output("--compact")).toMatch(
    /^ {2}later: msg:telegram\/1\/8\/1 · 2025-06-0[34] \d\d:\d\d (?:[+-]\d\d:\d\d|Z) · Cancelled Wenheyou, booked the rooftop at Huayuan Hotel instead$/mu,
  )
})

it("**reads no lane past the run's deadline**, and names each one it left unread", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-deadline-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  await store.notes.addNote({ text: "Lanedeadline synthetic" })
  await store.close()
  const streams = captureStreams()
  const program = createProgram({ streams, env, deadline: { endsAt: Date.now(), ms: 60_000 } })
  await program.parseAsync(["search", "all", "Lanedeadline", "--exact", "--json"], { from: "user" })
  const answer = answerOf(streams.stdout.join(""))
  expect(answer.items).toEqual([])
  expect(JSON.stringify(answer)).toContain("query.time-limit")
})

it("search all pages through the same ranked list, and # more gives the exact command for the next page", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-pages-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  for (const n of [1, 2, 3, 4, 5]) await store.notes.addNote({ text: `Pagesignal synthetic note ${n}` })
  await store.close()
  const output = async (...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env }).parseAsync(["search", "all", ...args], { from: "user" })
    return streams.stdout.join("")
  }
  const refs = async (...args: string[]) =>
    answerOf(await output(...args, "--json")).items.map(({ ref }: { ref: string }) => ref)

  const first = await output("Pagesignal date>=2020-01-01", "--exact", "--limit", "2", "--compact")
  const more = /^# more: wcat (search all .+)$/mu.exec(first)?.[1]
  expect(more).toBe('search all "Pagesignal date>=2020-01-01" --exact --page 2 --limit 2 --compact')
  const pages = [
    await refs("Pagesignal date>=2020-01-01", "--exact", "--limit", "2"),
    await refs("Pagesignal", "date>=2020-01-01", "--exact", "--page", "2", "--limit", "2"),
    await refs("Pagesignal date>=2020-01-01", "--exact", "--page", "3", "--limit", "2"),
  ]
  expect(pages.map((page) => page.length)).toEqual([2, 2, 1])
  expect(new Set(pages.flat()).size).toBe(5)
  expect(await output("Pagesignal", "--exact", "--page", "3", "--limit", "2", "--compact")).not.toMatch(/^# more/mu)
})

// The first build printed `--beforeN 10`, which messages show rejects: a step the agent cannot run is worse than none.
it("search all's conversation and period steps print commands that run", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-steps-"))
  const env = { ...process.env, MESSAGING_STORE: join(root, "m.db"), WCAT_CONFIG_DIR: join(root, "config") }
  const store = await openStore({ env })
  const line = (id: number, at: string, text: string) => ({
    id: String(id),
    chatId: "7",
    senderId: "9",
    senderName: "Kai Sample",
    timestamp: at,
    editedAt: null,
    text,
    outgoing: false,
    attachments: [],
    replyTo: null,
    forwardedFrom: null,
    reactions: null,
  })
  await store.messages.saveMessages(
    { provider: "telegram", account: "1" },
    "7",
    [
      line(1, "2026-05-04T10:00:00Z", "Threadsignal plan for May"),
      line(2, "2026-05-04T10:20:00Z", "an answer between them"),
      line(3, "2026-05-04T11:00:00Z", "Threadsignal May plan, take two"),
      line(4, "2026-05-04T12:00:00Z", "Threadsignal May plan, take three"),
    ],
    { via: "test" },
  )
  await store.close()
  const output = async (...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env }).exitOverride().parseAsync(args, { from: "user" })
    return streams.stdout.join("")
  }
  const page = await output("search", "all", "Threadsignal May 2026", "--compact")
  const steps = [...page.matchAll(/^# next: .*?: wcat ((?:messages show|search all) .+)$/gmu)].map(
    ([, step]) => step as string,
  )
  expect(steps.map((step) => step.split(" ").slice(0, 2).join(" ")).sort(), page).toEqual([
    "messages show",
    "search all",
  ])
  for (const step of steps) {
    const words = [...step.matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/gu)].map(([, quoted, bare]) =>
      quoted === undefined ? (bare as string) : quoted.replaceAll('\\"', '"'),
    )
    expect(await output(...words)).toContain(step.startsWith("messages") ? "an answer between them" : "Threadsignal")
  }
})

it("search all says its messages were not reranked while the model is missing, and --no-rerank does not ask", async () => {
  const root = mkdtempSync(join(tmpdir(), "wcat-rerank-"))
  const env = {
    ...process.env,
    MESSAGING_STORE: join(root, "m.db"),
    WCAT_CONFIG_DIR: join(root, "config"),
    WIRECAT_STATE_DIR: join(root, "state"),
  }
  const store = await openStore({ env })
  const message = (id: string, text: string) => ({
    id,
    chatId: "7",
    senderId: "9",
    senderName: null,
    timestamp: `2026-10-0${id}T00:00:00Z`,
    editedAt: null,
    text,
    outgoing: false,
    attachments: [],
    replyTo: null,
    forwardedFrom: null,
    reactions: null,
  })
  await store.messages.saveMessages(
    { provider: "telegram", account: "1" },
    "7",
    [message("1", "Rerankmark harbour deposit"), message("2", "Rerankmark harbour keys")],
    { via: "test" },
  )
  await store.close()
  const search = async (...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env }).parseAsync(["search", "all", "Rerankmark harbour", ...args], { from: "user" })
    return streams
  }

  const found = await search()
  const off = await search("--no-rerank")

  expect(found.stderr.join("")).toContain(
    "messages not reranked: mmarco is not downloaded — wcat setup or wcat models download mmarco",
  )
  expect(off.stderr.join("")).not.toContain("not reranked")
  expect(off.stdout.join("")).toBe(found.stdout.join(""))
})
