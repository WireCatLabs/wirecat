import { CliError } from "@wirecat/cli-base"
import {
  DEAL_KINDS,
  type DealKind,
  type LeftOut,
  RESOURCES_SEARCHED,
  type SearchAllFound,
  type SearchedResource,
} from "@wirecat/cli-core"
import type { Command } from "commander"
import { grantedLevel } from "../mcp/granted.js"

/**
 * The permission keys that guard a lane of `search all`: `key` turns the whole lane off, and each kind's own list key
 * keeps that kind's hits out, so a search never shows the titles its list would refuse (cli-core's SEC-144).
 */
interface LaneGate {
  lane: SearchedResource
  key: string
  kinds: Readonly<Record<string, string>>
}

export const LANE_GATES: readonly LaneGate[] = [
  {
    lane: "business",
    key: "business.list",
    kinds: {
      invoice: "invoices.list",
      payment: "payments.list",
      order: "orders.list",
      contract: "contracts.list",
      subscription: "subscriptions.list",
      product: "products.list",
      wallet: "wallets.list",
      transaction: "transactions.list",
    },
  },
  { lane: "crm", key: "crm.list", kinds: { deal: "deals.list", lead: "leads.list" } },
  { lane: "events", key: "events.list", kinds: { event: "events.list" } },
  // wcat has no tracker commands to key each kind by, and its own projects.list is about wcat's projects: one key.
  {
    lane: "tracker",
    key: "tracker.list",
    kinds: { issue: "tracker.list", issue_comment: "tracker.list", project: "tracker.list" },
  },
  // The owner's own records: each lane follows the list that shows the same rows.
  { lane: "people", key: "people.list", kinds: { person: "people.list" } },
  { lane: "tags", key: "tags.list", kinds: { tag: "tags.list", topic: "tags.list" } },
  { lane: "projects", key: "projects.list", kinds: { own_project: "projects.list" } },
  { lane: "organizations", key: "organizations.list", kinds: { organization: "organizations.list" } },
  { lane: "memories", key: "memories.list", kinds: { memory: "memories.list" } },
  // wcat has no posts commands: a content CLI's posts are one key, as the tracker's are.
  { lane: "posts", key: "posts.list", kinds: { post: "posts.list" } },
]

/**
 * The CRM text a CRM CLI's profile keys apart from its deals: a downloaded file's words, and the activities a deal is
 * found by. wcat takes the same keys, so an agent sent from a CRM CLI to wcat reads no more than it did there.
 */
export const CRM_TEXT_GATES = { crm_file: "files.list", crm_activity: "activities.list" } as const
type CrmText = keyof typeof CRM_TEXT_GATES

/** The lane keys no command path carries, which wcat still accepts from `--permission` and the config file. */
export const LANE_KEYS = [...LANE_GATES.map(({ key }) => key), ...Object.values(CRM_TEXT_GATES)]

type Skipped = SearchAllFound["skipped"][number]

export interface LanesAllowed {
  only: SearchedResource[] | undefined
  /** The CRM kinds the lane reads, when a list denies the others: cli-core then leaves them out before it ranks. */
  crmKinds?: DealKind[]
  /** Set when the CRM files' text may not be read. */
  crmFiles?: false
  /** Set when the CRM activities may not be read: no deal is found by their words or meaning. */
  crmActivities?: false
  skipped: Skipped[]
  /** Absent when no kind is hidden. */
  shows?: (item: { kind: string }) => boolean
}

const leftOut = (lane: SearchedResource, what: string, key: string): Skipped => ({
  code: "permission_error",
  resource: lane,
  reason: `${what} left out: wcat's MCP server denies ${key}`,
})

/**
 * What `search all` may read and show. The MCP server's levels gate every lane; `denied` adds the CRM kinds wcat's own
 * permissions deny for a run that is not the owner at a terminal, as the contexts leave them out (SEC-151).
 */
export const lanesFor = (
  command: Command,
  asked: SearchedResource[] | undefined,
  denied: readonly LeftOut<DealKind | CrmText>[] = [],
): LanesAllowed => {
  const lanes = asked ?? [...RESOURCES_SEARCHED]
  const granted = (key: string) => grantedLevel(command, key) === "deny"
  const skipped: Skipped[] = []
  const hidden = new Set<string>()
  const off = new Set<SearchedResource>()
  for (const gate of LANE_GATES) {
    if (!lanes.includes(gate.lane)) continue
    if (granted(gate.key)) {
      off.add(gate.lane)
      skipped.push(leftOut(gate.lane, gate.lane, gate.key))
      continue
    }
    for (const [kind, key] of Object.entries(gate.kinds)) {
      const saved = denied.find((one) => one.kind === kind)
      if (granted(key)) {
        hidden.add(kind)
        skipped.push(leftOut(gate.lane, kind, key))
      } else if (saved) {
        hidden.add(kind)
        skipped.push({ code: "permission_error", resource: gate.lane, reason: saved.why })
      }
    }
    if (Object.keys(gate.kinds).every((kind) => hidden.has(kind))) off.add(gate.lane)
  }
  const text: { crmFiles?: false; crmActivities?: false } = {}
  if (lanes.includes("crm") && !off.has("crm"))
    for (const [kind, key] of Object.entries(CRM_TEXT_GATES) as [CrmText, string][]) {
      const saved = denied.find((one) => one.kind === kind)
      if (!granted(key) && !saved) continue
      text[kind === "crm_file" ? "crmFiles" : "crmActivities"] = false
      skipped.push(saved ? { code: "permission_error", resource: "crm", reason: saved.why } : leftOut("crm", kind, key))
    }
  const shows = hidden.size ? { shows: (item: { kind: string }) => !hidden.has(item.kind) } : {}
  const crmKinds = DEAL_KINDS.filter((kind) => !hidden.has(kind))
  const narrowed = { ...(crmKinds.length < DEAL_KINDS.length && !off.has("crm") ? { crmKinds } : {}), ...text }
  if (!off.size) return { only: asked, ...narrowed, skipped, ...shows }
  const only = lanes.filter((lane) => !off.has(lane))
  if (!only.length)
    throw new CliError(
      "permission_error",
      `search all has nothing it may read: ${skipped.map(({ reason }) => reason).join("; ")}`,
      { reason: "search.all-denied" },
    )
  return { only, ...narrowed, skipped, ...shows }
}
