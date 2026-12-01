// The version bin/release publishes: the one in package.json when npm has not taken it and it is
// above npm's latest, else the next free patch, whatever shape the taken one has (WC-REL-7). --minor (bin/release
// --minor) makes it at least the next minor above npm's latest.
//
//   node scripts/next-version.mjs <package.json version> <npm latest> <npm versions --json> [--minor]
//
// npm's answers are arguments, not calls, so CI and a shell test can hand it any registry state.
const args = process.argv.slice(2)
const [wanted = "", latest = "", versionsJson = ""] = args.filter((arg) => arg !== "--minor")
const minor = args.includes("--minor")

const parse = (version) => /^(\d+)\.(\d+)\.(\d+)$/.exec(version)?.slice(1).map(Number)
const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2]

const want = parse(wanted)
if (!want) {
  // A pre-release is picked by hand; bin/release still refuses it if npm has it.
  console.log(wanted)
  process.exit(0)
}

let published = []
try {
  published = [JSON.parse(versionsJson || "[]")].flat()
} catch {}
const taken = new Set(published)

const top = parse(latest)
if (!top) {
  if (taken.has(wanted)) {
    console.error(`${wanted} is on npm, and npm's latest "${latest}" is not a plain x.y.z version`)
    process.exit(1)
  }
  console.log(wanted)
  process.exit(0)
}

const nextMinor = [top[0], top[1] + 1, 0]
if (!taken.has(wanted) && compare(want, top) > 0 && !(minor && compare(want, nextMinor) < 0)) {
  console.log(wanted)
  process.exit(0)
}

// A taken x.0.0 above npm's major is the owner's major (WC-REL-7): stepping a minor from npm's latest would drop it,
// and stepping to the next major would pick one for the owner. npm never takes a number twice, so the owner picks again.
if (want[0] > top[0] && want[1] === 0 && want[2] === 0) {
  const line = published.map(parse).filter((v) => v?.[0] === want[0])
  const minor = Math.max(...line.map((v) => v[1])) + 1
  let major = want[0] + 1
  while (published.some((v) => parse(v)?.[0] === major)) major += 1
  console.error(
    `${wanted} is already on npm, and npm never takes a number twice: set ${want[0]}.${minor}.0 or ${major}.0.0 by hand`,
  )
  process.exit(1)
}

// Stepping at the taken version's own level made every release after an x.y.0 a minor (3.6.0 to 3.7.0 with only a
// fix).
const step = ([a, b, c]) => [a, b, c + 1]
let next = minor ? nextMinor : step(top)
while (taken.has(next.join("."))) next = step(next)
console.log(next.join("."))
