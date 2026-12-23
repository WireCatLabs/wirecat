#!/usr/bin/env node
// Stands in for systemctl in tests: appends its arguments to WCAT_SYSTEMCTL_LOG, keeps which timers are active beside
// that log, and fails the verbs WCAT_SYSTEMCTL_FAIL names, as a user session without systemd does.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"

const args = process.argv.slice(2)
const log = process.env.WCAT_SYSTEMCTL_LOG
if (log) appendFileSync(log, `${args.join(" ")}\n`)
const [verb] = args.filter((arg) => !arg.startsWith("-"))
if (process.env.WCAT_SYSTEMCTL_FAIL?.split(",").includes(verb)) {
  process.stderr.write("Failed to connect to bus: No medium found\n")
  process.exit(1)
}
const file = log && `${log}.active`
const active = new Set(file && existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean) : [])
const unit = args.at(-1)
if (["enable", "start", "restart"].includes(verb)) active.add(unit)
if (["disable", "stop"].includes(verb)) active.delete(unit)
if (file && ["enable", "start", "restart", "disable", "stop"].includes(verb))
  writeFileSync(file, [...active].join("\n"))
if (verb === "is-active") {
  process.stdout.write(active.has(unit) ? "active\n" : "inactive\n")
  if (!active.has(unit)) process.exit(3)
}
if (verb === "show") process.stdout.write("ActiveState=active\nResult=success\n")
if (verb === "list-timers") process.stdout.write(JSON.stringify([{ next: 1791240613053414, last: 0 }]))
