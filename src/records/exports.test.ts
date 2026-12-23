import { mkdirSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { strToU8, zipSync } from "fflate"
import { expect, it } from "vitest"
import { businessStore, OWNER } from "../../test/business.js"

const lines = (...rows: string[]) => `${rows.join("\n")}\n`

const CONNECTIONS = lines(
  "Notes:",
  '"When exporting your connection data, you may notice that some of the email addresses are missing."',
  "",
  "First Name,Last Name,URL,Email Address,Company,Position,Connected On",
  "Mira,Kovac,https://www.linkedin.com/in/mira-kovac-acme,mira@acme-test.org,Harbour Works,Senior Engineer,01 Dec 2026",
)

const MESSAGES = lines(
  "CONVERSATION ID,CONVERSATION TITLE,FROM,SENDER PROFILE URL,TO,RECIPIENT PROFILE URLS,DATE,SUBJECT,CONTENT,FOLDER",
  "2-YWJj,,Mira Kovac,https://www.linkedin.com/in/mira-kovac-acme,Noor Haddad," +
    "https://www.linkedin.com/in/noor-haddad-acme,2026-11-20 09:00:00 UTC,Survey,Could we review the breakwater " +
    "drawings on Friday?,INBOX",
)

const SHORT_CONNECTIONS = lines(
  "Notes:",
  '"From now on the export holds no addresses."',
  "",
  "First Name,Last Name,URL,Connected On",
  "Mira,Kovac,https://www.linkedin.com/in/mira-kovac-acme,01 Dec 2026",
)

const GOOGLE = lines(
  "First Name,Middle Name,Last Name,Organization Name,Organization Title,Notes,E-mail 1 - Label,E-mail 1 - Value," +
    "Phone 1 - Label,Phone 1 - Value",
  "Lena,,Ortiz,Harbour Works,Harbour Engineer,Prefers calls about the lighthouse,* Work,lena@acme-test.org,Mobile," +
    "612 345 678",
)

const ICS = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "X-WR-CALNAME:Harbour work",
  "BEGIN:VEVENT",
  "UID:quay-review-1@acme-test.org",
  "DTSTART:20261127T090000Z",
  "DTEND:20261127T100000Z",
  "SUMMARY:Quay design review",
  "ORGANIZER;CN=Lena Ortiz:mailto:lena@acme-test.org",
  "ATTENDEE;CN=Lena Ortiz:mailto:lena@acme-test.org",
  "ATTENDEE;CN=Oskar Lund:mailto:oskar@acme-test.org",
  "END:VEVENT",
  "END:VCALENDAR",
  "",
].join("\r\n")

const CHAT = lines(
  "20/11/26, 09:00 - Messages and calls are end-to-end encrypted. Tap to learn more.",
  "20/11/26, 09:01 - Noor Haddad: Did the breakwater survey come back?",
  "20/11/26, 09:03 - Marco Silva: Yes, the pontoon section needs another pass",
)

const AMBIGUOUS_CHAT = lines(
  "01/02/26, 09:01 - Noor Haddad: Morning",
  "03/04/26, 09:03 - Marco Silva: The anchorage plan is ready",
)

it("imports a LinkedIn zip: the connection by name, the message by its words, and the same zip again unchanged", async () => {
  const f = await businessStore("export-linkedin")
  const zip = join(f.dir, "Basic_LinkedInDataExport.zip")
  writeFileSync(
    zip,
    zipSync({
      "Basic_LinkedInDataExport/Connections.csv": strToU8(CONNECTIONS),
      "Basic_LinkedInDataExport/messages.csv": strToU8(MESSAGES),
    }),
  )
  const account = ["--account", "import:linkedin"]

  expect(await f.item(OWNER, "records", "check", zip, ...account)).toMatchObject({ dry_run: true, errors: [] })
  expect(await f.items(OWNER, "records", "list", ...account)).toEqual([])
  const imported = await f.item(OWNER, "records", "import", zip, ...account)
  expect(imported).toMatchObject({ source: { provider: "import", account: "linkedin" }, errors: [] })
  expect(imported.created).toBeGreaterThan(2)
  expect(await f.item(OWNER, "records", "import", zip, ...account)).toMatchObject({
    created: 0,
    updated: 0,
    unchanged: imported.created,
  })

  expect(await f.items(OWNER, "search", "people", "Mira Kovac")).toEqual([
    expect.objectContaining({ name: "Mira Kovac" }),
  ])
  expect(await f.items(OWNER, "search", "all", "breakwater")).toEqual([
    expect.objectContaining({ kind: "message", provider: "import", account: "linkedin" }),
  ])
})

it("prints the reader's notices and a hint to keep LinkedIn's short Connections.csv in its own account", async () => {
  const f = await businessStore("export-linkedin-short")
  const folder = join(f.dir, "linkedin-2026-12-20")
  mkdirSync(folder)
  writeFileSync(join(folder, "Connections.csv"), SHORT_CONNECTIONS)
  const { stdout } = await f.streamsOf(undefined, "records", "check", folder, "--account", "import:linkedin")
  expect(stdout).toMatch(/^notice Connections\.csv: no Email Address, Company or Position/m)
  expect(stdout).toMatch(/^hint: .*separate account, such as --account import:linkedin-2026-12$/m)
})

it("imports a Google Contacts CSV: the person by name, the note by its words, national numbers in --region", async () => {
  const f = await businessStore("export-google")
  const file = join(f.dir, "contacts.csv")
  writeFileSync(file, GOOGLE)
  const receipt = await f.item(OWNER, "records", "import", file, "--account", "import:google", "--region", "es")
  expect(receipt).toMatchObject({ source: { provider: "import", account: "google" }, errors: [], export: [] })
  expect(await f.items(OWNER, "search", "people", "Lena Ortiz")).toEqual([
    expect.objectContaining({ name: "Lena Ortiz" }),
  ])
  expect(await f.items(OWNER, "search", "all", "lighthouse")).toEqual([expect.objectContaining({ kind: "document" })])
  await expect(
    f.run(OWNER, "records", "check", file, "--account", "import:google", "--region", "zz"),
  ).rejects.toMatchObject({ details: { param: "--region" } })
})

it("imports an .ics meeting with its two attendees, found in the events list", async () => {
  const f = await businessStore("export-ics")
  const file = join(f.dir, "calendar.ics")
  writeFileSync(file, ICS)
  expect(await f.item(OWNER, "records", "import", file, "--account", "import:calendar")).toMatchObject({
    created: 3,
    errors: [],
  })
  const events = await f.items(OWNER, "events", "list", "starts_at>=2026-11-01")
  expect(events).toEqual([expect.objectContaining({ title: "Quay design review" })])
})

it("imports a WhatsApp chat with --me, found by search, and names the zone its times were read in", async () => {
  const f = await businessStore("export-whatsapp")
  const file = join(f.dir, "WhatsApp Chat with Marco Silva.txt")
  writeFileSync(file, CHAT)
  const args = ["records", "import", file, "--account", "import:whatsapp", "--me", "Noor Haddad"]
  const receipt = await f.item(OWNER, ...args, "--timezone", "Europe/Madrid")
  expect(receipt).toMatchObject({ created: 3, errors: [], time_zone: "Europe/Madrid" })
  expect(await f.items(OWNER, "search", "all", "pontoon")).toEqual([
    expect.objectContaining({ kind: "message", provider: "import", account: "whatsapp" }),
  ])

  const { stdout } = await f.streamsOf(undefined, "records", "check", file, "--account", "import:whatsapp")
  expect(stdout).toMatch(/^times read in /m)
  expect(stdout).toMatch(/^notice WhatsApp Chat with Marco Silva\.txt: no --me was given/m)
})

const LRM = "\u200e"
const NNBSP = "\u202f"

it.each([
  [
    "iOS, day first, 24 h",
    lines("[13/4/26, 10:01:02] Noor Haddad: Morning", "[13/4/26, 10:03:15] Marco Silva: Quay at ten"),
  ],
  [
    "iOS, month first, 12 h",
    lines(
      `[4/13/26, 10:01:02${NNBSP}AM] Noor Haddad: Morning`,
      `[4/13/26, 1:03:15${NNBSP}PM] Marco Silva: Quay at one`,
    ),
  ],
  [
    "iOS, marks before the line",
    lines(
      `${LRM}[13/4/26, 10:01:02] Noor Haddad: Morning`,
      `${LRM}[13/4/26, 10:03:15] Marco Silva: ${LRM}image omitted`,
    ),
  ],
  ["iOS, a first line longer than the peek", lines(`[13/4/26, 10:01:02] Noor Haddad: ${"Причал готов. ".repeat(20)}`)],
  ["iOS, BOM and a blank line first", `\uFEFF\n${lines("[13/4/26, 10:01:02] Noor Haddad: Morning")}`],
  [
    "Android, day first, 24 h",
    lines("13/04/2026, 10:01 - Noor Haddad: Morning", "13/04/2026, 10:03 - Marco Silva: Quay"),
  ],
  [
    "Android, month first, 12 h",
    lines(`4/13/26, 10:01${NNBSP}AM - Noor Haddad: Morning`, `4/13/26, 1:03${NNBSP}PM - Marco Silva: Quay at one`),
  ],
  ["Android, a mark before the line", lines(`${LRM}13/04/2026, 10:01 - Noor Haddad: Morning`)],
])("tells a WhatsApp chat .txt without --format: %s", async (_, chat) => {
  const f = await businessStore("export-whatsapp-shapes")
  const file = join(f.dir, "chat.txt")
  writeFileSync(file, chat)
  const receipt = await f.item(OWNER, "records", "check", file, "--account", "import:whatsapp", "--me", "Noor Haddad")
  expect(receipt).toMatchObject({ dry_run: true, errors: [] })
  expect(receipt.created).toBeGreaterThan(0)
})

it("refuses a WhatsApp chat whose dates cannot tell day from month, and takes it with --date-order", async () => {
  const f = await businessStore("export-whatsapp-order")
  const file = join(f.dir, "chat.txt")
  writeFileSync(file, AMBIGUOUS_CHAT)
  const account = ["--account", "import:whatsapp"]
  await expect(f.run(OWNER, "records", "import", file, ...account)).rejects.toMatchObject({
    code: "validation_error",
    message: expect.stringContaining("pass --date-order dmy or mdy"),
    details: { param: "--date-order" },
  })
  expect(await f.items(OWNER, "records", "list", ...account)).toEqual([])
  expect(await f.item(OWNER, "records", "check", file, ...account, "--date-order", "mdy")).toMatchObject({
    dry_run: true,
    created: 4,
  })
  expect(await f.item(OWNER, "records", "import", file, ...account, "--date-order", "dmy")).toMatchObject({
    created: 4,
  })
})

it("reads a file as the kind --format names, from a path or stdin", async () => {
  const f = await businessStore("export-format")
  const file = join(f.dir, "chat.log")
  writeFileSync(file, CHAT)
  const account = ["--account", "import:whatsapp"]
  expect(await f.item(OWNER, "records", "check", file, ...account)).toMatchObject({
    created: 0,
    errors: [expect.objectContaining({ code: "envelope.invalid" })],
  })
  process.exitCode = 0
  expect(await f.item(OWNER, "records", "check", file, "--format", "whatsapp", ...account)).toMatchObject({
    created: 4,
  })
  expect(await f.piped(ICS, "records", "import", "-", "--format", "ics", "--account", "import:calendar")).toMatchObject(
    {
      created: 3,
    },
  )
  await expect(f.run(OWNER, "records", "check", file, "--format", "telegram", ...account)).rejects.toMatchObject({
    details: { param: "--format" },
  })
})

it("takes an export only into an import account, and its options only where they apply", async () => {
  const f = await businessStore("export-account")
  const file = join(f.dir, "calendar.ics")
  writeFileSync(file, ICS)
  for (const account of ["calendar", "gcal:work"])
    await expect(f.run(OWNER, "records", "check", file, "--account", account)).rejects.toMatchObject({
      message: expect.stringContaining("--account import:<name>"),
      details: { param: "--account" },
    })
  await expect(f.run(OWNER, "records", "check", file)).rejects.toMatchObject({
    message: expect.stringContaining("import:<name>"),
  })
  const account = ["--account", "import:calendar"]
  await expect(f.run(OWNER, "records", "check", file, ...account, "--me", "Noor")).rejects.toMatchObject({
    details: { param: "--me" },
  })
  await expect(f.run(OWNER, "records", "check", file, ...account, "--timezone", "Europe/Madrid")).rejects.toMatchObject(
    { details: { param: "--timezone" } },
  )
  await expect(f.run(OWNER, "records", "check", file, ...account, "--region", "es")).rejects.toMatchObject({
    details: { param: "--region" },
  })
  await expect(
    f.run(OWNER, "records", "check", file, ...account, "--format", "whatsapp", "--timezone", "Mars/Olympus"),
  ).rejects.toMatchObject({ details: { param: "--timezone" } })
})

it("reads a WhatsApp zip and then its unzipped folder as the same chat", async () => {
  const f = await businessStore("export-whatsapp-zip")
  const zip = join(f.dir, "WhatsApp Chat - Harbour crew.zip")
  writeFileSync(zip, zipSync({ "_chat.txt": strToU8(CHAT) }))
  const folder = join(f.dir, "WhatsApp Chat - Harbour crew")
  mkdirSync(folder)
  writeFileSync(join(folder, "_chat.txt"), CHAT)
  writeFileSync(join(folder, "IMG-0001.jpg"), "\u0000")
  const account = ["--account", "import:whatsapp", "--me", "Noor Haddad"]
  expect(await f.item(OWNER, "records", "import", zip, ...account)).toMatchObject({ created: 3 })
  expect(await f.item(OWNER, "records", "import", folder, ...account)).toMatchObject({
    created: 0,
    updated: 0,
    unchanged: 3,
  })
  await expect(f.piped(CHAT, "records", "check", "-", "--format", "whatsapp", ...account)).rejects.toMatchObject({
    details: { param: "path" },
  })
})

it("keeps an envelope saved as .txt on the envelope path, and refuses a folder of tables with a calendar in it", async () => {
  const f = await businessStore("export-not-export")
  const envelope = join(f.dir, "records.txt")
  const header = { schema_version: 1, source: { provider: "import", account: "crm", batch_id: "b1" } }
  const person = {
    key: "p-1",
    type: "person",
    external_id: "p-1",
    operation: "upsert",
    fields: { name: "Ana Ferreira" },
  }
  writeFileSync(envelope, lines(JSON.stringify(header), JSON.stringify(person)))
  expect(await f.item(OWNER, "records", "check", envelope, "--account", "import:crm")).toMatchObject({ created: 1 })

  const folder = join(f.dir, "crm-export")
  mkdirSync(folder)
  writeFileSync(join(folder, "people.csv"), lines("external_id,name", "p-1,Ana Ferreira"))
  writeFileSync(join(folder, "calendar.ics"), ICS)
  await expect(f.run(OWNER, "records", "check", folder, "--account", "import:crm")).rejects.toMatchObject({
    details: { param: "--format" },
  })
})

const CALLS_XML = lines(
  "<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>",
  "<!--File Created By SMS Backup & Restore v10.20.002 on 30/11/2026 21:14:07-->",
  '<calls count="3" backup_set="0b2a" backup_date="1796073247000" type="full">',
  '  <call number="+447700900311" duration="184" date="1795950000000" type="1" presentation="1" ' +
    'readable_date="29 Nov 2026 11:00:00" contact_name="Orla Pennick" />',
  '  <call number="+447700900422" duration="0" date="1795957200000" type="5" presentation="1" ' +
    'readable_date="29 Nov 2026 13:00:00" contact_name="(Unknown)" />',
  '  <call number="" duration="0" date="1795964400000" type="1" presentation="2" contact_name="(Unknown)" />',
  "</calls>",
)

const CALL_CSV = lines(
  "Name,Number,Date,Time,Duration,Type",
  "Orla Pennick,+44 7700 900311,02/12/2026,09:05:00,95,Incoming",
  "Bram Hollis,+44 7700 900422,04/12/2026,18:02:30,65,Outgoing",
)

const STATEMENT = lines(
  "Date,Type,Description,Paid out,Paid in,Balance",
  '01/12/2026,SO,STANDING ORDER QUAYSIDE LETTINGS,"1,450.00",,"1,000.00"',
  "13/12/2026,DEB,HARBOUR BAKERY,4.20,,995.80",
  "13/12/2026,DEB,HARBOUR BAKERY,4.20,,991.60",
)

const OFX = lines(
  "OFXHEADER:100",
  "DATA:OFXSGML",
  "VERSION:102",
  "",
  "<OFX>",
  "<SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><FI><ORG>Gullwing Bank<FID>10898</FI></SONRS>",
  "</SIGNONMSGSRSV1>",
  "<BANKMSGSRSV1><STMTTRNRS><TRNUID>1<STMTRS><CURDEF>USD",
  "<BANKACCTFROM><BANKID>021000999<ACCTID>000012345678<ACCTTYPE>CHECKING</BANKACCTFROM>",
  "<BANKTRANLIST>",
  "<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261202<TRNAMT>-42.17<FITID>2026120201<NAME>CORNER GROCER #12</STMTTRN>",
  "<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>20261215<TRNAMT>1875.40<FITID>2026121503<NAME>PAYROLL GULLWING</STMTTRN>",
  "</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1>",
  "</OFX>",
)

it("imports SMS Backup & Restore's calls XML as calls in the events list, the hidden number named", async () => {
  const f = await businessStore("export-calls-xml")
  const file = join(f.dir, "calls-20261130.xml")
  writeFileSync(file, CALLS_XML)
  const account = ["--account", "import:phone"]
  const receipt = await f.item(OWNER, "records", "import", file, ...account)
  expect(receipt).toMatchObject({ created: 2, errors: [] })
  expect(receipt.export).toEqual([expect.objectContaining({ message: "1 call from a hidden number: left out" })])
  const calls = await f.items(OWNER, "events", "list", "event_type:call", "starts_at>=2026-11-01")
  expect(calls).toHaveLength(2)
  expect(await f.item(OWNER, "records", "import", file, ...account)).toMatchObject({ created: 0, unchanged: 2 })
  await expect(f.run(OWNER, "records", "check", file, ...account, "--timezone", "UTC")).rejects.toMatchObject({
    message: expect.stringContaining("an XML call log keeps its own times"),
    details: { param: "--timezone" },
  })
})

it("imports a call log CSV in the --timezone given, and refuses one whose dates cannot tell without --date-order", async () => {
  const f = await businessStore("export-calls-csv")
  const file = join(f.dir, "calllog.csv")
  writeFileSync(file, CALL_CSV)
  const account = ["--account", "import:phone"]
  await expect(f.run(OWNER, "records", "import", file, ...account)).rejects.toMatchObject({
    message: expect.stringContaining("pass --date-order dmy or mdy"),
    details: { param: "--date-order" },
  })
  const receipt = await f.item(OWNER, "records", "import", file, ...account, "--date-order", "dmy", "--timezone", "UTC")
  expect(receipt).toMatchObject({ created: 2, errors: [], time_zone: "UTC" })
  const calls = await f.items(OWNER, "events", "list", "event_type:call", "starts_at>=2026-12-01")
  expect(calls).toHaveLength(2)
})

it("imports a statement CSV with --currency as proposed transactions, and refuses it without a currency", async () => {
  const f = await businessStore("export-statement-csv")
  const file = join(f.dir, "statement.csv")
  writeFileSync(file, STATEMENT)
  const account = ["--account", "import:current"]
  await expect(f.run(OWNER, "records", "check", file, ...account)).rejects.toMatchObject({
    message: expect.stringContaining("pass --currency EUR"),
    details: { param: "--currency" },
  })
  const receipt = await f.item(OWNER, "records", "import", file, ...account, "--currency", "gbp")
  expect(receipt).toMatchObject({ created: 4, errors: [] })
  expect(receipt.proposed).toHaveLength(3)
  expect(await f.items(OWNER, "records", "list", ...account, "type:transaction")).toHaveLength(3)
})

it("imports a folder of monthly statement CSVs as one statement, not as tables", async () => {
  const f = await businessStore("export-statement-folder")
  const folder = join(f.dir, "statements")
  mkdirSync(folder)
  writeFileSync(join(folder, "2026-12.csv"), STATEMENT)
  writeFileSync(
    join(folder, "2027-01.csv"),
    lines("Date,Type,Description,Paid out,Paid in,Balance", "14/01/2027,DEB,HARBOUR BAKERY,3.10,,988.50"),
  )
  const receipt = await f.item(OWNER, "records", "import", folder, "--account", "import:current", "--currency", "GBP")
  expect(receipt).toMatchObject({ created: 5, errors: [] })
  expect(receipt.proposed).toHaveLength(4)
})

it("imports an OFX statement as its wallet and transactions, and takes each option only where it applies", async () => {
  const f = await businessStore("export-statement-ofx")
  const file = join(f.dir, "statement.ofx")
  writeFileSync(file, OFX)
  const account = ["--account", "import:gullwing"]
  const receipt = await f.item(OWNER, "records", "import", file, ...account)
  expect(receipt).toMatchObject({ created: 3, errors: [], export: [] })
  expect(receipt.proposed).toHaveLength(2)
  for (const [flag, value] of [
    ["--timezone", "UTC"],
    ["--region", "gb"],
    ["--me", "Noor"],
    ["--currency", "EUR"],
    ["--date-order", "dmy"],
  ] as const)
    await expect(f.run(OWNER, "records", "check", file, ...account, flag, value)).rejects.toMatchObject({
      details: { param: flag },
    })
  const ics = join(f.dir, "calendar.ics")
  writeFileSync(ics, ICS)
  await expect(
    f.run(OWNER, "records", "check", ics, "--account", "import:calendar", "--currency", "EUR"),
  ).rejects.toMatchObject({ details: { param: "--currency" } })
  await expect(f.run(OWNER, "records", "check", file, ...account, "--currency", "euro")).rejects.toMatchObject({
    details: { param: "--currency" },
  })
})

const latin = (text: string) => Uint8Array.from(text, (one) => one.charCodeAt(0))
const unnamed = { code: "validation_error", details: { reason: "file.encoding-unknown" } }

it("**reads a statement in the encoding its OFX header names**, from a file and inside a zip", async () => {
  const f = await businessStore("export-ofx-1252")
  const ofx = latin(
    OFX.replace("OFXHEADER:100", "OFXHEADER:100\nCHARSET:1252").replace(/<NAME>[^<\n]*/, "<NAME>José Muñoz"),
  )
  writeFileSync(join(f.dir, "statement.ofx"), ofx)
  writeFileSync(join(f.dir, "statements.zip"), zipSync({ "one.ofx": ofx }))
  for (const [file, account] of [
    ["statement.ofx", "import:plain"],
    ["statements.zip", "import:zipped"],
  ] as const) {
    await f.run(OWNER, "records", "import", join(f.dir, file), "--account", account)
    const stored = JSON.stringify(await f.items(OWNER, "records", "list", "--account", account))
    expect(stored).toContain("José Muñoz")
    expect(stored).not.toContain("\uFFFD")
  }
})

it("**refuses a file in an encoding it does not name**, a sheet, an export or lines, and saves nothing", async () => {
  const f = await businessStore("export-unnamed-encoding")
  const imported = (name: string, bytes: Uint8Array, ...args: string[]) => {
    writeFileSync(join(f.dir, name), bytes)
    return f.run(OWNER, "records", "import", join(f.dir, name), ...args)
  }
  const sheet = latin("external_id,name\np1,José Muñoz\n")
  await expect(imported("people.csv", sheet, "--type", "person", "--account", "sheet:a")).rejects.toMatchObject(unnamed)
  await expect(
    imported("card.vcf", latin("BEGIN:VCARD\nFN:José\nEND:VCARD\n"), "--account", "phone:a"),
  ).rejects.toMatchObject(unnamed)
  const header = '{"schema_version":1,"source":{"provider":"sheet","account":"a","batch_id":"b"}}\n'
  await expect(
    imported("rows.jsonl", latin(`${header}{"name":"José"}\n`), "--account", "sheet:a"),
  ).rejects.toMatchObject(unnamed)
  expect(JSON.stringify(await f.items(OWNER, "people", "list"))).not.toContain("Jos")
})
