import { expect, it } from "vitest"
import { AGENT, businessStore, OWNER } from "../../test/business.js"

it("lets only the owner mark an organization as his own company, and lists it with own:true", async () => {
  const f = await businessStore("organizations-own")
  expect(await f.item(OWNER, "organizations", "show", f.client)).toMatchObject({ own: false, own_by: null })

  await expect(f.item(AGENT, "organizations", "update", f.client, "--own", "on")).rejects.toMatchObject({
    code: "permission_error",
    details: { reason: "proposal.owner-only" },
  })
  await expect(f.item(AGENT, "organizations", "update", f.client, "--own", "on", "--as-owner")).rejects.toMatchObject({
    details: { reason: "decision.owner-unconfirmed" },
  })
  expect(await f.items(OWNER, "organizations", "list", "own:true")).toEqual([])

  expect(await f.item(AGENT, "organizations", "update", f.client, "--own", "on", "--from-app")).toMatchObject({
    ref: f.client,
    own: true,
    own_by: "owner",
  })
  expect(await f.items(OWNER, "organizations", "list", "own:true")).toEqual([
    expect.objectContaining({ ref: f.client, own: true }),
  ])
  expect(await f.item(OWNER, "organizations", "update", f.client, "--own", "off")).toMatchObject({
    own: false,
    own_by: "owner",
  })
  expect(await f.items(OWNER, "organizations", "list", "own:true")).toEqual([])
  await expect(f.item(OWNER, "organizations", "update", "organization:999", "--own", "on")).rejects.toMatchObject({
    code: "not_found",
  })
})
