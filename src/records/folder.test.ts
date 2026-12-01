import { mkdirSync, symlinkSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { expect, it } from "vitest"
import { businessStore, OWNER } from "../../test/business.js"

const TABLES = {
  "people.csv": [
    "external_id,name,email,organization",
    "p-mira,Mira Kovalenko,mira@acme-test.org,c-quay",
    "p-tomas,Tomas Brandt,tomas@acme-test.org,c-quay",
  ],
  "companies.csv": ["external_id,name", "c-quay,Quayside Works"],
  "messages.csv": [
    "external_id,kind,direction,thread,subject,body,sent_at,sender,recipients",
    "m-1,linkedin,in,conv-42,Harbour project,Could we review the gangway drawings?,2026-11-20T09:00:00Z,p-mira,p-tomas",
  ],
  "events.csv": [
    "external_id,kind,title,started_at,duration,location,attendees,organizer",
    "ev-1,meeting,Quay design review,2026-11-27T10:00:00+01:00,3600,Harbour office,p-mira|p-tomas,p-mira",
  ],
}

const folderOf = (dir: string, name: string, files: Record<string, string[]>) => {
  const folder = join(dir, name)
  mkdirSync(folder)
  for (const [file, lines] of Object.entries(files)) writeFileSync(join(folder, file), `${lines.join("\n")}\n`)
  return folder
}

it("imports a folder of tables in one run, relations across files included, and the same folder again changes nothing", async () => {
  const f = await businessStore("records-folder")
  const folder = folderOf(f.dir, "linkedin-export", TABLES)
  writeFileSync(join(folder, ".DS_Store"), "\u0000")
  const account = ["--account", "import:linkedin"]

  const checked = await f.item(OWNER, "records", "check", folder, ...account)
  expect(checked).toMatchObject({ dry_run: true, created: 5, waiting: [], errors: [] })
  expect(await f.items(OWNER, "records", "list", ...account)).toEqual([])

  expect(await f.item(OWNER, "records", "import", folder, ...account)).toMatchObject({
    dry_run: false,
    created: 5,
    waiting: [],
    unmatched: [],
    errors: [],
  })
  expect(await f.item(OWNER, "records", "import", folder, ...account)).toMatchObject({
    created: 0,
    updated: 0,
    unchanged: 5,
  })

  for (const query of ["Mira Kovalenko", "mira@acme-test.org"])
    expect(await f.items(OWNER, "search", "people", query)).toEqual([
      expect.objectContaining({ ref: expect.stringMatching(/^person:/), name: "Mira Kovalenko" }),
    ])
  const hits = await f.items(OWNER, "search", "all", "gangway")
  expect(hits).toEqual([
    expect.objectContaining({
      kind: "message",
      provider: "import",
      account: "linkedin",
      sender_name: "Mira Kovalenko",
    }),
  ])
})

it("reads a table a folder links to", async () => {
  const f = await businessStore("records-folder-link")
  const { "people.csv": people, ...rest } = TABLES
  const folder = folderOf(f.dir, "export", rest)
  writeFileSync(join(f.dir, "people.csv"), `${people.join("\n")}\n`)
  symlinkSync(join(f.dir, "people.csv"), join(folder, "people.csv"))
  expect(await f.item(OWNER, "records", "check", folder, "--account", "import:linkedin")).toMatchObject({
    created: 5,
    waiting: [],
  })
})

it("refuses a folder by the file that names no table or is no table, and writes nothing", async () => {
  const f = await businessStore("records-folder-unknown")
  const folder = folderOf(f.dir, "export", { ...TABLES, "invitations.csv": ["external_id,name", "i-1,Someone"] })
  const account = ["--account", "import:linkedin"]

  const { stderr } = await f.streamsOf(undefined, "records", "import", folder, ...account)
  process.exitCode = 0
  expect(stderr).toMatch(/^refused invitations\.csv:1: invitations\.csv names no table/m)
  const receipt = await f.item(OWNER, "records", "import", folder, ...account)
  process.exitCode = 0
  expect(receipt).toMatchObject({
    created: 0,
    errors: [expect.objectContaining({ code: "record.type", place: { line: 1, file: "invitations.csv" } })],
  })
  expect(await f.items(OWNER, "records", "list", ...account)).toEqual([])
  const readme = folderOf(f.dir, "with-readme", { ...TABLES, "README.txt": ["exported 2026-11-30"] })
  expect(await f.item(OWNER, "records", "import", readme, ...account)).toMatchObject({
    created: 0,
    errors: [expect.objectContaining({ place: { line: 1, file: "README.txt" } })],
  })
  process.exitCode = 0
  expect(await f.items(OWNER, "records", "list", ...account)).toEqual([])
  await expect(f.run(OWNER, "records", "check", folder, "--type", "person", ...account)).rejects.toMatchObject({
    code: "validation_error",
    details: { param: "--type" },
  })
})

it("names the file, line and column of a refusal inside a folder", async () => {
  const f = await businessStore("records-folder-place")
  const folder = folderOf(f.dir, "export", {
    "people.csv": ["external_id,name,email", "p-1,Ana Ferreira,ana@acme-test.org", "p-2,Rui Matos,rui@acme-test.org"],
    "events.csv": ["external_id,kind,title,started_at,attendees", "ev-1,meeting,Kickoff,tomorrow,p-1"],
  })
  const { stderr } = await f.streamsOf(undefined, "records", "check", folder, "--account", "import:crm")
  process.exitCode = 0
  expect(stderr).toMatch(/^refused events\.csv:2 started_at: /m)
})

it("reads a sheet's national phone numbers in --region", async () => {
  const f = await businessStore("records-sheet-region")
  const file = join(f.dir, "people.csv")
  writeFileSync(file, "external_id,name,phone\np-1,Owen Pryce,07700 900111\n")
  const args = ["records", "import", file, "--type", "person", "--account", "import:crm"]
  expect(await f.item(OWNER, ...args, "--region", "GB")).toMatchObject({ created: 1, ignored: [], errors: [] })
  const [person] = await f.items(OWNER, "records", "list", "type:person", "--account", "import:crm")
  expect(await f.item(OWNER, "people", "show", person?.entity as string)).toMatchObject({
    identities: expect.arrayContaining([expect.objectContaining({ phone: "+447700900111" })]),
  })
})

it("reads a JSON array of rows as a table of --type", async () => {
  const f = await businessStore("records-json-rows")
  const file = join(f.dir, "contacts.json")
  writeFileSync(
    file,
    JSON.stringify([
      { external_id: "p-1", name: "Lena Okafor", email: ["lena@acme-test.org", "l.okafor@acme-test.org"] },
      { external_id: "p-2", name: "Ravi Menon", email: "ravi@acme-test.org" },
    ]),
  )
  const args = ["records", "import", file, "--type", "person", "--account", "import:crm"]
  expect(await f.item(OWNER, ...args)).toMatchObject({ created: 2, errors: [] })
  expect(await f.item(OWNER, ...args)).toMatchObject({ created: 0, unchanged: 2 })
  expect(await f.items(OWNER, "search", "people", "l.okafor@acme-test.org")).toEqual([
    expect.objectContaining({ name: "Lena Okafor" }),
  ])
  await expect(f.run(OWNER, ...args, "--region", "zz")).rejects.toMatchObject({
    code: "validation_error",
    message: expect.stringMatching(/^--region is one of /),
  })
})

it("takes a vCard address book into an import's account, and refuses another provider", async () => {
  const f = await businessStore("records-vcard-import")
  const book = [
    "BEGIN:VCARD",
    "VERSION:3.0",
    "FN:Ines Carvalho",
    "EMAIL:ines@acme-test.org",
    "NOTE:Met at the harbour fair",
    "END:VCARD",
    "",
  ].join("\r\n")
  const receipt = await f.piped(book, "records", "import", "-", "--account", "import:contacts")
  expect(receipt).toMatchObject({ source: { provider: "import", account: "contacts" }, errors: [] })
  expect(await f.items(OWNER, "search", "people", "Ines Carvalho")).toEqual([
    expect.objectContaining({ name: "Ines Carvalho" }),
  ])
  expect(await f.items(OWNER, "search", "all", "harbour fair")).toEqual(
    expect.arrayContaining([expect.objectContaining({ provider: "import", account: "contacts" })]),
  )
  await expect(f.piped(book, "records", "import", "-", "--account", "sheet:contacts")).rejects.toMatchObject({
    code: "validation_error",
    message: expect.stringContaining("phone:<device> or import:<name>"),
  })
})
