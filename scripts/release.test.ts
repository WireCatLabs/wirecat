import { spawnSync } from "node:child_process"
import { chmodSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, describe, expect, it } from "vitest"

const root = join(import.meta.dirname, "..")
const cliBase: string = JSON.parse(
  readFileSync(join(root, "node_modules/@wirecat/cli-base/package.json"), "utf8"),
).version
const dirs: string[] = []
afterAll(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const git = (cwd: string, ...args: string[]) => {
  const run = spawnSync("git", args, { cwd, encoding: "utf8" })
  if (run.status !== 0) throw new Error(run.stderr)
  return run.stdout
}

const stub = (dir: string, name: string, body: string) => {
  writeFileSync(join(dir, name), `#!/bin/sh\n${body}\n`)
  chmodSync(join(dir, name), 0o755)
}

const changelog = (version: string, sections: string) =>
  `# Changelog\n\n${sections}## ${version} — 01.11.2026\n\n### Fixed\n\n- **One.** Fixed.\n`

type Registry = { latest: string; published: string[] }

// npm answers from `registry`; gh refuses to open a pull request, so a run that would land a version stops right after
// pushing its branch, and one that would publish records it in `published.log` instead.
const release = (version: string, log: string, registry: Registry, ...flags: string[]) => {
  const work = mkdtempSync(join(tmpdir(), "wcat-release-"))
  dirs.push(work)
  const [origin, repo, stubs] = ["origin.git", "repo", "stubs"].map((name) => join(work, name)) as [
    string,
    string,
    string,
  ]
  mkdirSync(stubs)
  git(work, "init", "-q", "--bare", "-b", "main", origin)
  git(work, "clone", "-q", origin, repo)
  for (const file of [
    "bin/release",
    "scripts/next-version.mjs",
    "scripts/changelog-fragments.ts",
    "scripts/docs-rules.ts",
    "config/wirecat/release-lock.sh",
    "config/wirecat/release-lock-info.mjs",
  ]) {
    mkdirSync(join(repo, file, ".."), { recursive: true })
    cpSync(join(root, file), join(repo, file))
  }
  symlinkSync(join(root, "node_modules"), join(repo, "node_modules"))
  writeFileSync(join(repo, ".gitignore"), "node_modules\n")
  writeFileSync(join(repo, "package.json"), `${JSON.stringify({ name: "@wirecat/wirecat", version }, null, 2)}\n`)
  mkdirSync(join(repo, "src"))
  writeFileSync(join(repo, "src/version.ts"), `export const VERSION = "${version}"\n`)
  writeFileSync(join(repo, "CHANGELOG.md"), log)
  git(repo, "add", "-A")
  git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", "init")
  git(repo, "push", "-q", "origin", "main")

  stub(
    stubs,
    "npm",
    `case "$1 $2" in
  "view @wirecat/wirecat") case "$3" in
    version) echo ${registry.latest} ;;
    versions) echo '${JSON.stringify(registry.published)}' ;;
  esac ;;
  "view @wirecat/wirecat@"*) case " ${registry.published.join(" ")} " in *" \${2#*wirecat@} "*) echo "\${2#*wirecat@}" ;; *) exit 1 ;; esac ;;
  publish*) echo "$*" >> "${work}/published.log" ;;
esac`,
  )
  // Restore and fold find nothing to do here. Level runs the installed cli-base, so bin/release must ask for that one:
  // an older pin (0.98.0) raised the major for a break.
  stub(
    stubs,
    "npx",
    `case "$*" in
  *"@wirecat/cli-base@${cliBase} cli-dev changelog level"*) shift 6; exec "${root}/node_modules/.bin/cli-dev" "$@" ;;
  *"changelog level"*) echo "bin/release pins a cli-base other than ${cliBase}: $*" >&2; exit 1 ;;
esac`,
  )
  stub(
    stubs,
    "gh",
    `case "$1 $2" in
  "workflow run") echo "$*" >> "${work}/published.log" ;;
  "run list") [ -f "${work}/published.log" ] && echo 2 || echo 1 ;;
  "pr create") exit 1 ;;
esac`,
  )
  stub(stubs, "pnpm", "exit 0")
  mkdirSync(join(work, ".claude/bin"), { recursive: true })
  stub(join(work, ".claude/bin"), "wait-checks", "exit 0")

  const run = spawnSync(join(repo, "bin/release"), flags, {
    cwd: repo,
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${stubs}:${process.env.PATH}`,
      HOME: work,
      XDG_RUNTIME_DIR: work,
      GIT_AUTHOR_NAME: "t",
      GIT_AUTHOR_EMAIL: "t@t",
      GIT_COMMITTER_NAME: "t",
      GIT_COMMITTER_EMAIL: "t@t",
    },
  })
  const pushed = git(repo, "ls-remote", "--heads", origin, "release/*")
  const published = spawnSync("cat", [join(work, "published.log")], { encoding: "utf8" }).stdout
  return { status: run.status, output: run.stdout + run.stderr, pushed, published }
}

describe("bin/release never picks a major (WC-REL-7)", () => {
  it("raises the minor for a break, not the major", () => {
    const log = changelog("3.4.1", "## Unreleased\n\n### Changed — may break callers\n\n- **Two.** Breaks.\n\n")
    const run = release("3.4.1", log, { latest: "3.4.1", published: ["3.4.1"] })
    expect(run.output).toContain("publishing 3.5.0 instead")
    expect(run.pushed).toContain("refs/heads/release/3.5.0")
    expect(run.published).toBe("")
  })

  it("follows a taken x.y.0 with a patch for an addition, and a minor only with --minor", () => {
    const log = changelog("3.6.0", "## Unreleased\n\n### Added\n\n- **Two.** New.\n\n")
    const registry = { latest: "3.6.0", published: ["3.6.0"] }
    expect(release("3.6.0", log, registry).output).toContain("publishing 3.6.1 instead")
    const minor = release("3.6.0", log, registry, "--minor")
    expect(minor.output).toContain("publishing 3.7.0 instead")
    expect(minor.pushed).toContain("refs/heads/release/3.7.0")
  })

  it("stops a version that raises the major unless the owner passes --major", () => {
    const run = release("4.1.0", changelog("4.1.0", ""), { latest: "3.4.0", published: ["3.4.0", "4.0.0"] })
    expect(run.status).toBe(1)
    expect(run.output).toContain("Only the owner picks a major")
    expect(run.output).toContain("bin/release --major")
    expect(run.pushed).toBe("")
    expect(run.published).toBe("")
  })

  it("publishes the owner's major with --major", () => {
    const registry = { latest: "3.4.0", published: ["3.4.0", "4.0.0"] }
    const run = release("4.1.0", changelog("4.1.0", ""), registry, "--major")
    expect(run.output).not.toContain("Only the owner picks a major")
    expect(run.published).toContain("workflow run release.yml")
  })

  it("stops the owner's major when npm already has that number", () => {
    const registry = { latest: "3.4.0", published: ["3.4.0", "4.0.0"] }
    const run = release("4.0.0", changelog("4.0.0", ""), registry, "--major")
    expect(run.status).toBe(1)
    expect(run.output).toContain("4.0.0 is already on npm, and npm never takes a number twice: set 4.1.0 or 5.0.0")
    expect(run.pushed).toBe("")
    expect(run.published).toBe("")
  })
})
