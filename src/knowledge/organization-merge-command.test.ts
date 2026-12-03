import { expect, it } from "vitest"
import { AGENT, businessStore, OWNER } from "../../test/business.js"

const envelope = (account: string, name: string, phone: string | null) =>
  JSON.stringify({
    schema_version: 1,
    source: { provider: "n8n", account, batch_id: "b1" },
    records: [
      {
        key: "org",
        type: "organization",
        external_id: "acme",
        operation: "upsert",
        fields: { name, ...(phone ? { phone } : {}) },
      },
    ],
  })

it("an import of the same company name with the same phone merges on its own, and only the owner undoes it", async () => {
  const f = await businessStore("organizations-merge-import")
  await f.piped(envelope("crm-a", "Acme Test", "+34600000001"), "records", "import", "-", "--account", "n8n:crm-a")
  const [first] = await f.items(OWNER, "records", "list", "--account", "n8n:crm-a")
  const acme = first?.entity as string
  const receipt = await f.piped(
    envelope("crm-b", "ACME Test Ltd", "+34 600 000 001"),
    "records",
    "import",
    "-",
    "--account",
    "n8n:crm-b",
  )
  expect(receipt).toMatchObject({ organizations: { merged: 1, proposed: 0 } })
  const [second] = await f.items(OWNER, "records", "list", "--account", "n8n:crm-b")
  expect(second?.entity).toBe(acme)
  const { merges } = await f.item(OWNER, "organizations", "show", acme)
  expect(merges).toEqual([expect.objectContaining({ method: "name+phone", author: "rules" })])
  const merged = (merges as { merged: string }[])[0]?.merged as string
  await expect(f.item(AGENT, "organizations", "unmerge", merged)).rejects.toMatchObject({ code: "permission_error" })
  expect(await f.item(OWNER, "organizations", "unmerge", merged)).toMatchObject({ merged })
})

it("the owner merges two organizations by hand, show names the merge, and unmerge puts them back", async () => {
  const f = await businessStore("organizations-merge-owner")
  await f.piped(envelope("crm-a", "Northwind", null), "records", "import", "-", "--account", "n8n:crm-a")
  await f.piped(envelope("crm-b", "Northwind Trading", null), "records", "import", "-", "--account", "n8n:crm-b")
  const [a] = await f.items(OWNER, "records", "list", "--account", "n8n:crm-a")
  const [b] = await f.items(OWNER, "records", "list", "--account", "n8n:crm-b")
  const keep = a?.entity as string
  const other = b?.entity as string
  await expect(f.item(AGENT, "organizations", "merge", keep, other)).rejects.toMatchObject({ code: "permission_error" })
  expect(await f.item(OWNER, "organizations", "merge", keep, other)).toMatchObject({
    organization: keep,
    merged: other,
    merged_name: "Northwind Trading",
    method: "owner",
  })
  await expect(f.item(OWNER, "organizations", "show", other)).rejects.toMatchObject({
    code: "not_found",
    details: { reason: "organization.merged", organization: keep },
  })
  expect((await f.item(OWNER, "organizations", "show", keep)).merges).toEqual([
    expect.objectContaining({ merged: other, method: "owner", undone_at: null }),
  ])
  expect(await f.item(OWNER, "organizations", "unmerge", other)).toMatchObject({ merged: other })
  expect(await f.item(OWNER, "organizations", "show", other)).toMatchObject({ name: "Northwind Trading" })
})

it("a shared name alone waits for the owner's review, and a dry run neither merges nor asks", async () => {
  const f = await businessStore("organizations-merge-name")
  await f.piped(envelope("crm-a", "Initech", null), "records", "import", "-", "--account", "n8n:crm-a")
  const second = ["records", "import", "-", "--account", "n8n:crm-b"]
  expect(await f.piped(envelope("crm-b", "Initech", null), ...second, "--dry-run")).not.toHaveProperty("organizations")
  expect(await f.items(OWNER, "review", "list", "kind:organization_merge")).toEqual([])
  expect(await f.piped(envelope("crm-b", "Initech", null), ...second)).toMatchObject({
    organizations: { merged: 0, proposed: 1 },
  })
  expect(await f.items(OWNER, "review", "list", "kind:organization_merge")).toHaveLength(1)
})

it("finds people by their company or position, and lists each company's people", async () => {
  const f = await businessStore("organizations-people")
  await f.piped(
    JSON.stringify({
      schema_version: 1,
      source: { provider: "n8n", account: "crm-a", batch_id: "b1" },
      records: [
        { key: "org", type: "organization", external_id: "g", operation: "upsert", fields: { name: "Globex Test" } },
        {
          key: "p",
          type: "person",
          external_id: "alice",
          operation: "upsert",
          fields: { name: "Alice Example", email: "alice@globex-test.org", position: "Head of Procurement" },
          relations: [{ role: "member-of", type: "organization", external_id: "g" }],
        },
      ],
    }),
    "records",
    "import",
    "-",
    "--account",
    "n8n:crm-a",
  )
  for (const query of ["globex", "procure"])
    expect(await f.items(OWNER, "search", "people", query)).toEqual([
      expect.objectContaining({ name: "Alice Example" }),
    ])
  expect(await f.items(OWNER, "search", "people", "curement")).toEqual([])
  const globex = (await f.items(OWNER, "organizations", "list")).find(({ name }) => name === "Globex Test")
  expect(globex).toMatchObject({ people: 1, open_deals: 0 })
})

it("pages organizations with their categories, lists a person's deals, and names an organization's sources", async () => {
  const f = await businessStore("organizations-companies-page")
  await f.piped(envelope("crm-a", "Acme Test", "+34600000001"), "records", "import", "-", "--account", "n8n:crm-a")
  await f.piped(
    envelope("crm-b", "ACME Test Ltd", "+34 600 000 001"),
    "records",
    "import",
    "-",
    "--account",
    "n8n:crm-b",
  )
  const first = await f.run(OWNER, "organizations", "list", "--limit", "1")
  const second = await f.run(OWNER, "organizations", "list", "--limit", "1", "--page", "2")
  expect(first.page).toMatchObject({ has_more: true, next_page: 2 })
  expect(first.items).toEqual([expect.objectContaining({ categories: [] })])
  expect(second.items).toHaveLength(1)
  expect(second.items[0]?.ref).not.toBe(first.items[0]?.ref)
  expect((await f.run(OWNER, "organizations", "list", "--limit", "1", "--page", "3")).page).toMatchObject({
    has_more: false,
  })
  const acme = ((await f.items(OWNER, "records", "list", "--account", "n8n:crm-a"))[0]?.entity ?? "") as string
  expect((await f.item(OWNER, "organizations", "show", acme)).sources).toEqual(["n8n:crm-a", "n8n:crm-b"])
  expect((await f.item(OWNER, "organizations", "context", acme)).sources).toEqual(["n8n:crm-a", "n8n:crm-b"])
  await f.run(OWNER, "groups", "add", "personal", "n8n:crm-a")
  const locked = { WCAT_GROUP_LOCK: "personal" }
  expect((await f.item(locked, "organizations", "show", acme)).sources).toEqual(["n8n:crm-a"])
  expect((await f.item(locked, "organizations", "context", acme)).sources).toEqual(["n8n:crm-a"])
  const person = (await f.item(OWNER, "people", "add", "Alice", "Example")).ref as string
  await f.item(OWNER, "pipelines", "add", "Sales", "Call", "Quote", "won", "lost")
  const deal = (
    await f.item(OWNER, "deals", "add", "Website", "Sales/Call", "--organization", acme, "--person", person)
  ).ref
  await f.item(OWNER, "deals", "add", "Logo", "Sales/Call", "--organization", acme)
  expect((await f.items(OWNER, "deals", "list", `person:"${person}"`)).map(({ ref }) => ref)).toEqual([deal])
})
