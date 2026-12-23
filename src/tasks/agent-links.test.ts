import { openStore } from "@wirecat/cli-core"
import { sampleMeeting } from "@wirecat/cli-core/testing"
import { expect, it } from "vitest"
import { AGENT, businessStore, OWNER } from "../../test/business.js"

const actors = async (env: NodeJS.ProcessEnv, task: string) => {
  const store = await openStore({ env })
  try {
    return (await store.tasks.events(task))
      .filter((event) => event.kind === "linked" || event.kind === "unlinked")
      .map((event) => [event.kind, event.actor?.type, event.actor?.name])
  } finally {
    await store.close()
  }
}

it("**links and unlinks tasks as whoever ran it**: an agent's as the agent's, the owner's as the owner's", async () => {
  const f = await businessStore("agent-links")
  const add = async (title: string) =>
    (await f.item(OWNER, "tasks", "add", "--project", "SYR", "--title", title)) as { key: string }
  const first = await add("Draft")
  const second = await add("Review")
  const kind = ["--kind", "blocked-by"]
  await f.item(AGENT, "tasks", "link", second.key, first.key, ...kind)
  expect(await f.item(AGENT, "tasks", "unlink", second.key, first.key, ...kind)).toEqual({ changed: true })
  await f.item(OWNER, "tasks", "link", second.key, first.key, ...kind)
  expect(
    (await actors(f.env, second.key)).map(([what, type, name]) => [what, type, type === "agent" ? name : ""]),
  ).toEqual([
    ["linked", "agent", "claude-code"],
    ["unlinked", "agent", "claude-code"],
    ["linked", "person", ""],
  ])
})

it("**links a meeting to a project as whoever ran it**, and the list names who", async () => {
  const f = await businessStore("agent-meeting-links")
  const store = await openStore({ env: f.env })
  let meeting: string
  try {
    const sample = sampleMeeting()
    sample.meeting.accountId = await store.accounts.saveAccount(
      { provider: "example", account: "synthetic" },
      { name: null },
    )
    meeting = String((await store.meetings.saveMeeting(sample)).meeting.id)
    await store.knowledge.addProject({ name: "Harbour Observatory", key: "HOB" })
  } finally {
    await store.close()
  }
  const link = (who: typeof AGENT | typeof OWNER, project: string) =>
    f.item(who, "projects", "meetings", "link", project, meeting, "--account", "example:synthetic")
  expect(await link(AGENT, "SYR")).toMatchObject({ changed: true, link: { confirmed: true, author: "claude-code" } })
  expect(await link(OWNER, "HOB")).toMatchObject({ changed: true, link: { confirmed: true, author: "owner" } })
})
