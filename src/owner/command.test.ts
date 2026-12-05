import { writeFileSync } from "node:fs"
import { join } from "node:path"
import { openStore } from "@wirecat/cli-core"
import { afterEach, expect, it, vi } from "vitest"
import { AGENT, businessStore, OWNER } from "../../test/business.js"

afterEach(() => {
  vi.unstubAllEnvs()
})

const DOCS = { provider: "import", account: "northwind-docs" }
const CV = {
  kind: "file",
  bytes: new TextEncoder().encode("%PDF-1.4 synthetic CV"),
  read: "extracted",
  text: "Ten years of harbour sensors",
  title: "CV",
  by: "owner",
} as const

it("gives agents the owner and his companies in one read; only the owner writes them", async () => {
  const f = await businessStore("owner")
  expect(await f.item(OWNER, "owner", "show")).toMatchObject({
    person: { ref: expect.stringMatching(/^person:\d+$/), name: null, identities: [] },
    about: null,
    companies: [],
  })

  await expect(f.item(AGENT, "owner", "update", "--name", "Noor Test")).rejects.toMatchObject({
    code: "permission_error",
    details: { reason: "proposal.owner-only" },
  })
  await expect(f.item(AGENT, "owner", "organizations", "add", "Northwind")).rejects.toMatchObject({
    details: { reason: "proposal.owner-only" },
  })
  await expect(f.item(AGENT, "owner", "update", "--name", "Noor Test", "--as-owner")).rejects.toMatchObject({
    details: { reason: "decision.owner-unconfirmed" },
  })

  const updated = await f.piped("Founder of Northwind", "owner", "update", "--name", "Noor Test", "--text-file", "-")
  expect(updated).toMatchObject({
    person: { name: "Noor Test" },
    about: { ref: expect.stringMatching(/^note:\d+$/), text: "Founder of Northwind", revision: 1 },
  })
  const about = (updated.about as { ref: string }).ref
  expect(await f.item(AGENT, "owner", "update", "--text", "Founder and CEO", "--from-app")).toMatchObject({
    about: { ref: about, text: "Founder and CEO", revision: 2 },
  })
  await expect(f.item(OWNER, "owner", "update", "--text", "Old edit", "--revision", "1")).rejects.toMatchObject({
    code: "validation_error",
  })

  const northwind = await f.item(
    OWNER,
    "owner",
    "organizations",
    "add",
    "Northwind",
    "--domain",
    "northwind.example",
    "--role",
    "founder",
    "--position",
    "CEO",
    "--text",
    "We build harbour sensors",
  )
  expect(northwind).toMatchObject({
    ref: expect.stringMatching(/^organization:\d+$/),
    name: "Northwind",
    own_by: "owner",
    domains: ["northwind.example"],
    role: "founder",
    position: "CEO",
    about: { text: "We build harbour sensors", revision: 1 },
  })
  const ref = northwind.ref as string
  expect(
    await f.item(OWNER, "owner", "organizations", "add", "northwind", "--domain", "www.northwind.example"),
  ).toMatchObject({ ref })
  expect(await f.item(OWNER, "owner", "organizations", "update", ref, "--role", "owner")).toMatchObject({
    role: "owner",
    position: "CEO",
  })
  expect(await f.items(OWNER, "relationships", "list", `to:"${ref}"`, "kind:member-of")).toHaveLength(1)

  const store = await openStore({ env: f.env })
  const me = (updated.person as { ref: string }).ref
  await store.notes.saveAddedSource({ ...CV, subjects: [me], role: "profile" })
  const folder = await store.accounts.saveAccount(DOCS, { name: "Northwind docs" })
  await store.notes.addLink({ from: `folder:${folder}`, to: ref, kind: "about", role: "profile", by: "owner" })
  await store.close()

  const shown = await f.item(OWNER, "owner", "show")
  expect(shown).toMatchObject({
    person: { ref: me, name: "Noor Test" },
    about: { ref: about, text: "Founder and CEO" },
    files: [{ ref: expect.stringMatching(/^document:\d+$/), title: "CV", kept: "text" }],
    folders: [],
    companies: [
      {
        ref,
        domains: ["northwind.example"],
        folders: [{ source: "import:northwind-docs", documents: 0, imported_at: expect.any(String) }],
      },
    ],
    next: [`wcat organizations context ${ref}`, 'wcat search all "<words>" --source import:northwind-docs'],
  })
  expect(await f.items(OWNER, "owner", "organizations", "list")).toEqual([expect.objectContaining({ ref })])
  expect(await f.items(OWNER, "owner", "organizations", "list", "name:acme*")).toEqual([])

  await f.run(OWNER, "groups", "add", "work", "import:northwind-docs")
  vi.stubEnv("WCAT_GROUP_LOCK", "work")
  const locked = await f.item({ WCAT_GROUP_LOCK: "work" }, "owner", "show")
  expect(locked).toMatchObject({ about: { text: "Founder and CEO" }, files: [] })
  expect((locked.companies as { folders: unknown[] }[])[0]?.folders).toEqual([
    expect.objectContaining({ source: "import:northwind-docs" }),
  ])
  vi.unstubAllEnvs()

  expect(await f.item(OWNER, "owner", "organizations", "remove", ref)).toMatchObject({
    ref,
    own: false,
    own_by: "owner",
  })
  expect(await f.items(OWNER, "owner", "organizations", "list")).toEqual([])
  expect(await f.item(OWNER, "organizations", "show", ref)).toMatchObject({ name: "Northwind" })
}, 30_000)

it("refuses what would name a company wrongly, and cuts a long text with the read for the rest", async () => {
  const f = await businessStore("owner-refusals")
  await f.item(OWNER, "organizations", "add", "Twin Co", "--kind", "company")
  await f.item(OWNER, "organizations", "add", "Twin Co", "--kind", "company")
  await expect(f.item(OWNER, "owner", "organizations", "add", "Twin Co")).rejects.toMatchObject({
    details: { reason: "organization.ambiguous", candidates: [expect.any(String), expect.any(String)] },
  })
  await expect(f.item(OWNER, "owner", "organizations", "add", "Mine", "--domain", "gmail.com")).rejects.toMatchObject({
    details: { reason: "organization.domain-free-mail" },
  })
  await expect(f.item(OWNER, "owner", "organizations", "update", f.client, "--position", "CEO")).rejects.toMatchObject({
    code: "not_found",
  })

  const acme = await f.item(OWNER, "owner", "organizations", "add", f.client, "--domain", "acme-test.org")
  expect(acme).toMatchObject({ ref: f.client, domains: ["acme-test.org"] })
  const other = await f.item(OWNER, "owner", "organizations", "add", "Harbour Labs")
  await expect(
    f.item(OWNER, "owner", "organizations", "update", other.ref as string, "--domain", "acme-test.org"),
  ).rejects.toMatchObject({ code: "conflict", details: { reason: "organization.domain-held", organization: f.client } })
  expect(
    await f.item(
      OWNER,
      "owner",
      "organizations",
      "update",
      f.client,
      "--remove-domain",
      "acme-test.org",
      "--remove-domain",
      "never-held.example",
      "--domain",
      "acme-test.net",
    ),
  ).toMatchObject({ ref: f.client, domains: ["acme-test.net"] })
  expect(
    await f.item(OWNER, "owner", "organizations", "update", other.ref as string, "--domain", "acme-test.org"),
  ).toMatchObject({ domains: ["acme-test.org"] })

  const long = "x".repeat(20_001)
  const company = await f.item(OWNER, "owner", "organizations", "update", f.client, "--text", long)
  expect(company).toMatchObject({ about: { truncated: true } })
  expect((company.about as { text: string }).text).toHaveLength(20_000)
  const shown = await f.item(OWNER, "owner", "show")
  expect(shown.next).toContain(`wcat show ${(company.about as { ref: string }).ref}`)
})

it("takes the owner's word for his companies from Desktop, and from an agent's terminal only after a yes", async () => {
  const f = await businessStore("owner-app")
  for (const args of [
    ["add", f.client],
    ["update", f.client, "--position", "CEO"],
    ["remove", f.client],
  ])
    await expect(f.item(AGENT, "owner", "organizations", ...args, "--as-owner")).rejects.toMatchObject({
      details: { reason: "decision.owner-unconfirmed" },
    })

  const added = await f.piped("We rent synthetic rooms", "owner", "organizations", "add", f.client, "--text-file", "-")
  const about = added.about as { ref: string; revision: number }
  await expect(
    f.item(AGENT, "owner", "organizations", "update", f.client, "--text", "Stale", "--revision", "9", "--from-app"),
  ).rejects.toMatchObject({ code: "validation_error" })
  expect(
    await f.piped("We rent rooms", "owner", "organizations", "update", f.client, "--text-file", "-", "--revision", "1"),
  ).toMatchObject({ about: { ref: about.ref, text: "We rent rooms", revision: 2 } })
  expect(
    await f.item(AGENT, "owner", "organizations", "add", f.client, "--text", "Rooms", "--revision", "2", "--from-app"),
  ).toMatchObject({ about: { ref: about.ref, revision: 3 } })
  expect(await f.item(AGENT, "owner", "organizations", "remove", f.client, "--from-app")).toMatchObject({ own: false })
})

it("writes nothing when a revision is stale, finds a company by its name alone, and removes only an own one", async () => {
  const f = await businessStore("owner-stale")
  const file = join(f.dir, "bio.md")
  writeFileSync(file, "Founder of Harbour Labs")
  expect(await f.item(OWNER, "owner", "update", "--text-file", file)).toMatchObject({ about: { revision: 1 } })
  await expect(f.item(OWNER, "owner", "update", "--text-file", join(f.dir, "missing.md"))).rejects.toMatchObject({
    code: "not_found",
  })
  await expect(
    f.item(OWNER, "owner", "update", "--name", "Renamed", "--text", "Old", "--revision", "2"),
  ).rejects.toMatchObject({ details: { param: "--revision" } })
  expect(await f.item(OWNER, "owner", "show")).toMatchObject({ person: { name: null } })

  const labs = await f.item(OWNER, "organizations", "add", "Harbour Labs", "--kind", "company")
  expect(await f.item(OWNER, "owner", "organizations", "add", "harbour labs")).toMatchObject({ ref: labs.ref })
  await expect(f.item(OWNER, "owner", "organizations", "remove", f.client)).rejects.toMatchObject({ code: "not_found" })
  await expect(
    f.item(OWNER, "owner", "organizations", "update", "Harbour Labs", "--position", "CEO"),
  ).rejects.toMatchObject({ details: { reason: "input.invalid" } })
})

it("still takes the group's first name, companies, as WireCat Desktop 0.12 calls it, and does not list it", async () => {
  const f = await businessStore("owner-companies")
  const acme = await f.item(OWNER, "owner", "companies", "add", f.client, "--domain", "acme-test.org", "--from-app")
  expect(acme).toMatchObject({ ref: f.client, domains: ["acme-test.org"] })
  expect(
    await f.item(OWNER, "owner", "companies", "update", f.client, "--remove-domain", "acme-test.org", "--from-app"),
  ).toMatchObject({ domains: [] })
  expect(await f.items(OWNER, "owner", "organizations", "list")).toEqual([expect.objectContaining({ ref: f.client })])
  const listed = await f.text("commands", "owner")
  expect(listed).toContain("owner organizations update")
  expect(listed).not.toContain("owner companies")
})
