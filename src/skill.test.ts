import { mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { captureStreams } from "@wirecat/cli-base"
import { validateSkill } from "@wirecat/cli-core/testing"
import type { Command } from "commander"
import { expect, it } from "vitest"
import { createProgram, SKILL_TOPICS } from "./program.js"
import { MAIL_TRIAGE_PARTS, MORNING_DIGEST_PARTS } from "./skill-parts.js"
import { VERSION } from "./version.js"

const skill = new URL("../skills/wcat/SKILL.md", import.meta.url)
const topics = SKILL_TOPICS.map((topic) => new URL(`../skills/wcat/topics/${topic}.md`, import.meta.url))
const morning = new URL("../skills/morning-digest/SKILL.md", import.meta.url)
const parts = [
  ...MAIL_TRIAGE_PARTS.map((part) => ["mail-triage", part] as const),
  ...MORNING_DIGEST_PARTS.map((part) => ["morning-digest", part] as const),
]
const references = parts.map(([skill, part]) => new URL(`../skills/${skill}/references/${part}.md`, import.meta.url))

it("ships a skill whose frontmatter and every wcat command it names are valid", () => {
  expect(validateSkill(readFileSync(skill, "utf8"), { folder: "wcat", program: createProgram() })).toEqual([])
})

// A scheduled skill assumes a schedule, a mark and one wcat command per call; an interactive session that picked it
// up would follow wrong instructions. The Claude plugin sync, skills.sh and the wirecat.dev index skip `internal`.
it("marks only the scheduled skills internal, so skill catalogues leave them out", () => {
  const frontmatter = (name: string) =>
    /^---\n([\s\S]*?)\n---/.exec(readFileSync(new URL(`../skills/${name}/SKILL.md`, import.meta.url), "utf8"))?.[1]
  for (const name of ["mail-triage", "morning-digest", "task-triage"]) {
    expect(frontmatter(name)).toMatch(/^metadata:\n {2}internal: true$/m)
  }
  expect(frontmatter("wcat")).not.toMatch(/internal:/)
})

it("keeps the skill every session reads short, the rest in topics it names", async () => {
  const text = readFileSync(skill, "utf8")
  expect(text.length).toBeLessThan(4000)
  for (const topic of SKILL_TOPICS) {
    expect(text).toContain(`\`${topic}\``)
    const streams = captureStreams()
    await createProgram({ streams }).parseAsync(["skill", "show", topic], { from: "user" })
    expect(streams.stdout.join("")).toMatch(/^# wcat — /)
  }
})

// An agent that found one part of a two-part question stopped there: the old rule allowed a second search only when no
// hit was about the question (cli-testing performance/search/remaining-dev-losses).
it("tells the agent to search again for the part of a question the lines leave unanswered", async () => {
  expect(readFileSync(skill, "utf8")).toMatch(
    /Search again when no hit is about the question or the lines answer\s+only part of it/,
  )
  const streams = captureStreams()
  await createProgram({ streams }).parseAsync(["skill", "show", "search"], { from: "user" })
  expect(streams.stdout.join("")).toMatch(
    /Search again when no hit is about the question or the hits answer\s+only part of it/,
  )
})

// The most common miss in a memory benchmark: one search, the right record not on top, and a confident answer from a
// record on the same topic with another year, event or person; an older value chosen over the latest was next.
it("tells the agent to check a hit against the question's details and search again on a near miss", async () => {
  const text = readFileSync(skill, "utf8")
  expect(text).toMatch(/near miss, not the answer/)
  expect(text).toMatch(/or only nearly fit/)
  expect(text).toMatch(/never answer from a near record/)
  expect(text).toMatch(/The latest\s+record about the same thing wins, not a newer one about another/)
  expect(text).not.toMatch(/nearly always in the first five/)
  const streams = captureStreams()
  await createProgram({ streams }).parseAsync(["skill", "show", "search"], { from: "user" })
  expect(streams.stdout.join("")).toMatch(/do not answer from a near\s+record/)
})

// Asked for something no record holds, agents answered from a value stated for another thing, from a value they
// worked out, or from events in place of a reason (16 of 20 in a memory benchmark's unanswerable set); others stopped
// on a snippet of an older record. The old "answer from a line whose text is whole and fits" invited both.
it("tells the agent to open the record and find the line that states the value before answering", async () => {
  const text = readFileSync(skill, "utf8")
  expect(text).toMatch(/Open the record you answer from/)
  expect(text).toMatch(/the line that states the asked value for the asked thing/)
  expect(text).toMatch(/A value you work out, a plan for what happened, or\s+events for a reason is no such line/)
  expect(text).not.toMatch(/whole and fits/)
  const streams = captureStreams()
  await createProgram({ streams }).parseAsync(["skill", "show", "search"], { from: "user" })
  expect(streams.stdout.join("")).toMatch(/Before you answer, open the record and find the line/)
})

// Agents whose first search was a few keywords instead of the owner's question found the answer less often; a rewrite
// that dropped this line from the description lost 5 of 37 held-out questions.
it("starts the agent with the owner's whole question, in the description and in step 1", () => {
  const text = readFileSync(skill, "utf8")
  const description = text.split("\nmetadata:")[0]
  expect(description).toMatch(/Start\s+with `wcat search all '<the question in the owner's words>'`/)
  expect(text).toMatch(/Pass the whole phrase, typos and names kept: wcat matches text, chat title, sender, date/)
})

// A long document read only to its first page left the value on page 2 unread.
it("tells the agent to read a long text past its first page", () => {
  expect(readFileSync(skill, "utf8")).toMatch(/names its next page \(`--page 2`\): read on to the value/)
})

// WC-GUIDE-3 and WC-GUIDE-6; Claude Code also saves a Bash output past about 16 KB to a file a scheduled agent may not read.
it("keeps each scheduled skill within the size caps, its parts one wcat call each", async () => {
  for (const name of ["mail-triage", "morning-digest", "task-triage"]) {
    const text = readFileSync(new URL(`../skills/${name}/SKILL.md`, import.meta.url))
    expect(text.byteLength, name).toBeLessThanOrEqual(6_144)
  }
  for (const [at, [skill, part]] of parts.entries()) {
    const file = readFileSync(references[at] as URL)
    expect(file.byteLength, `${skill} ${part}`).toBeLessThanOrEqual(12_288)
    expect(readFileSync(new URL(`../skills/${skill}/SKILL.md`, import.meta.url), "utf8")).toContain(
      `wcat skill show ${skill}-${part}`,
    )
    const streams = captureStreams()
    await createProgram({ streams }).parseAsync(["skill", "show", `${skill}-${part}`], { from: "user" })
    expect(streams.stdout.join("")).toContain(`# ${skill} — `)
  }
})

it("has the morning digest keep what the agenda missed in internal.gaps, never in a section", () => {
  const text = readFileSync(new URL("../skills/morning-digest/references/report.md", import.meta.url), "utf8")
  const example = /^```json\n([\s\S]*?)^```/m.exec(text)?.[1] ?? ""
  const report = JSON.parse(example.replaceAll("…", "x"))
  expect(report.internal.gaps).toEqual([
    { what: expect.any(String), section: "owed", refs: [expect.stringMatching(/^chat:/)] },
  ])
  expect(report.internal.gaps[0].what).not.toMatch(/[a-z]+:[a-z]|`/)
  expect(text).not.toMatch(/what the agenda\s+missed: that is not for the owner/)
})

const subcommand = (parent: Command, word: string) =>
  parent.commands.find((command) => command.name() === word || command.aliases().includes(word))

/** The leading words of a command line that name commands; the first word that does not is an argument. */
const commandPath = (root: Command, words: string[]): { path: string[]; rest: string[] } => {
  let at = root
  const path: string[] = []
  for (const word of words) {
    const next = subcommand(at, word)
    if (next === undefined) break
    path.push(word)
    at = next
  }
  return { path, rest: words.slice(path.length) }
}

const memoLines = (text: string): string[][] => {
  const fenced = [...text.matchAll(/^```[^\n]*\n([\s\S]*?)^```/gm)].flatMap(([, block = ""]) => block.split("\n"))
  const inline = [...text.replaceAll(/^```[\s\S]*?^```/gm, "").matchAll(/`(wcat [^`]+)`/g)].map(([, span = ""]) => span)
  return [...fenced, ...inline]
    .filter((line) => line.startsWith("wcat "))
    .map((line) =>
      line
        .replace(/\s#.*$/, "")
        .split(/\s+/)
        .slice(1)
        .filter((word) => word !== "" && !/^[-<'"[]/.test(word)),
    )
}

it("names only commands that exist, and `wcat commands` only with a path that exists", () => {
  const program = createProgram()
  const lines = [skill, ...topics, morning, ...references].flatMap((file) => memoLines(readFileSync(file, "utf8")))
  expect(lines.length).toBeGreaterThan(10)
  for (const words of lines.filter((line) => line.length > 0)) {
    const { path } = commandPath(program, words)
    expect(path.length, `wcat ${words.join(" ")} names no command`).toBeGreaterThan(0)
    if (path[0] === "commands")
      expect(commandPath(program, words.slice(1)).rest, `wcat ${words.join(" ")}: not a command path`).toEqual([])
  }
})

it("prints the skill and installs it, stamped with this version, where agents look", async () => {
  const home = mkdtempSync(join(tmpdir(), "wcat-skill-"))
  const streams = captureStreams()
  await createProgram({ streams }).parseAsync(["skill", "show"], { from: "user" })
  expect(streams.stdout.join("")).toContain("name: wcat")

  await createProgram({ streams: captureStreams(), env: { ...process.env, HOME: home } }).parseAsync(
    ["skill", "install", "--for", "claude"],
    { from: "user" },
  )
  const installed = join(home, ".claude", "skills", "wcat", "SKILL.md")
  expect(readFileSync(installed, "utf8")).toContain(`version: "${VERSION}"`)
  writeFileSync(installed, "an installed copy the owner changed")
  const shown = captureStreams()
  await createProgram({ streams: shown, env: { ...process.env, HOME: home } }).parseAsync(
    ["skill", "show", "--for", "claude"],
    { from: "user" },
  )
  expect(shown.stdout.join("")).toContain("an installed copy the owner changed")
})

it("answers skill show, install and status in JSON with --json", async () => {
  const home = mkdtempSync(join(tmpdir(), "wcat-skill-json-"))
  const env = { ...process.env, HOME: home }
  const json = async (argv: string[]) => {
    const streams = captureStreams()
    await createProgram({ streams, env }).parseAsync(argv, { from: "user" })
    return JSON.parse(streams.stdout.join(""))
  }

  expect(await json(["skill", "show", "--json"])).toMatchObject({ item: { name: "wcat" }, meta: {} })
  expect(await json(["skill", "install", "--for", "claude", "--json"])).toMatchObject({
    item: { version: VERSION },
    meta: {},
  })
  expect(await json(["skill", "status", "--json"])).toMatchObject({
    item: {
      name: "wcat",
      targets: expect.arrayContaining([
        { target: "claude", path: expect.any(String), installed: VERSION, state: "current" },
      ]),
    },
    meta: {},
  })
})
