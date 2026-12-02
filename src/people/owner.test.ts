import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { type Chat, openStore } from "@wirecat/cli-core"
import { beforeEach, expect, it } from "vitest"
import { answerOf } from "../../test/answer.js"
import { createProgram } from "../program.js"

const tg = { provider: "telegram", account: "1" }
const chat: Chat = {
  id: "101",
  title: "Owner Example",
  kind: "dialog",
  unreadCount: null,
  lastMessageAt: "2026-09-10T08:00:00Z",
  participantsCount: 2,
}

let env: NodeJS.ProcessEnv

const run = async (...args: string[]) => {
  const streams = captureStreams()
  await createProgram({ streams, env })
    .exitOverride()
    .parseAsync([...args, "--json"], { from: "user" })
  return answerOf(streams.stdout.join(""))
}

const markOwner = async () => {
  const store = await openStore({ env })
  const owner = await store.people.linkToOwner({ provider: "telegram", id: "101" })
  await store.close()
  return owner.uid
}

beforeEach(async () => {
  env = { ...process.env, MESSAGING_STORE: join(mkdtempSync(join(tmpdir(), "wcat-owner-")), "fixture.db") }
  const store = await openStore({ env })
  await store.sync.applyDelta(tg, { chats: [chat], people: [{ id: "101", name: "Owner Example" }] })
  await store.close()
})

it("reads person:me as the person marked as the owner, in context and in a relationship", async () => {
  const uid = await markOwner()
  const project = await run("projects", "add", "Research Example", "--key", "RES")

  expect((await run("context", "person:me")).messages.person.uid).toBe(uid)
  expect(await run("relationships", "add", "person:me", project.ref, "--role", "manager")).toMatchObject({
    from: `person:${uid}`,
    to: project.ref,
  })
})

it("says how to mark the owner when no person is", async () => {
  const project = await run("projects", "add", "Research Example", "--key", "RES")

  await expect(run("context", "person:me")).rejects.toThrow(
    /no person is marked as you.*people link <messenger>:<your id> me/,
  )
  await expect(run("relationships", "add", "person:me", project.ref)).rejects.toThrow(/no person is marked as you/)
})

it("marks the owner and links a mail address as the hints say, and an agent may not say who the owner is", async () => {
  const owner = async (...args: string[]) => {
    const streams = captureStreams()
    const ownEnv = { ...env, AI_AGENT: "", CLAUDECODE: "" }
    await createProgram({ streams, env: ownEnv, terminal: { present: true } })
      .exitOverride()
      .parseAsync([...args, "--json"], { from: "user" })
    return answerOf(streams.stdout.join(""))
  }
  const store = await openStore({ env })
  await store.people.savePeople({ provider: "email", account: "me@example.test" }, [
    { id: "kai@example.test", name: "Kai Example", email: "kai@example.test" },
  ])
  await store.sync.applyDelta(tg, { people: [{ id: "202", name: "Kai Example" }] })
  await store.close()

  const marked = await owner("people", "link", "telegram:101", "me")
  expect((await owner("context", "person:me")).messages.person.uid).toBe(marked.person.slice("person:".length))

  const kai = (await owner("people", "show", "telegram:202")).ref as string
  const context = await owner("context", kai)
  expect(JSON.stringify(context.not_read)).toContain(`wcat people link email:<address> ${kai}`)
  expect(await owner("people", "link", "email:kai@example.test", kai)).toMatchObject({ outcome: "linked" })
  expect(
    (await owner("people", "show", kai)).identities.map(({ identity }: { identity: string }) => identity),
  ).toContain("email:kai@example.test")

  const agent = async (...args: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env: { ...env, AI_AGENT: "claude-code_2-1-296_agent" } })
      .exitOverride()
      .parseAsync([...args, "--json"], { from: "user" })
  }
  for (const pair of [
    ["telegram:202", "me"],
    ["telegram:202", "person:me"],
    ["person:me", "telegram:202"],
  ])
    await expect(agent("people", "link", ...pair, "--reason", "same voice")).rejects.toMatchObject({
      code: "permission_error",
    })
})
