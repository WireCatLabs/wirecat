import type { QueryRegistry } from "@wirecat/cli-base/query"
import {
  MEMORY_KINDS,
  MEMORY_SCOPES,
  MEMORY_STATUSES,
  type Memory,
  type MessageStore,
  queryTerms,
  searchMemoriesQuery,
  termField,
  typedQuery,
} from "@wirecat/cli-core"
import { APP } from "../app.js"
import { pageOf } from "../page.js"
import { canonicalProject } from "../vocabulary/project.js"

export const MEMORY_QUERY = {
  entity: "memory",
  backend: "native",
  fields: [
    termField("kind", "enum", "kind:preference", { values: MEMORY_KINDS }),
    termField("status", "enum", "status:proposed", { values: MEMORY_STATUSES }),
    termField("scope", "enum", "scope:work", { values: MEMORY_SCOPES }),
    termField("subject", "ref", 'subject:"person:42"'),
    termField("project", "kw", "project:SYH"),
  ],
} as const satisfies QueryRegistry

/** A memory under cli-core's `memory` entity names. */
export const memoryItem = ({ body, ...memory }: Memory) => ({
  ref: memory.ref,
  id: memory.id,
  kind: memory.kind,
  text: body,
  subject: memory.subject,
  subjectName: memory.subjectName,
  subjectIsOwner: memory.subjectIsOwner,
  project: memory.project,
  projectName: memory.projectName,
  author: memory.author,
  model: memory.model,
  confidence: memory.confidence,
  status: memory.status,
  scope: memory.scope,
  supersedes: memory.supersedes,
  evidence: memory.evidence,
  lastVerifiedAt: memory.lastVerifiedAt,
  sourceReview: memory.sourceReview,
  createdAt: memory.createdAt,
  updatedAt: memory.updatedAt,
})

/** Memories the store filters by the query's terms; CLI and MCP list through it. */
export const listMemories = async (
  store: MessageStore,
  query: readonly string[] | string | undefined,
  limit?: number,
  page?: number,
) => {
  const terms = queryTerms(query, MEMORY_QUERY, "memories list")
  const project = terms.get("project") as string | undefined
  const filters = {
    ...(terms.has("kind") ? { kind: terms.get("kind") as Memory["kind"] } : {}),
    ...(terms.has("status") ? { status: terms.get("status") as Memory["status"] } : {}),
    ...(terms.has("scope") ? { scope: terms.get("scope") as Memory["scope"] } : {}),
    ...(terms.has("subject") ? { subject: terms.get("subject") as string } : {}),
    ...(project === undefined ? {} : { project: await canonicalProject(store, project) }),
  }
  return pageOf("memories list", limit, (most, offset) => store.memories.list({ ...filters, limit: most, offset }), {
    page,
    args: { query: typedQuery(query) },
    shape: (rows) => rows.map(memoryItem),
  })
}

/**
 * `search memories`, as cli-core searches every source: words, word starts, forms, typos, phrases, OR and -word by
 * bm25, a question by any of its content words, and meaning merged in when the memories have vectors. One `scope:`
 * narrows them.
 */
export const searchMemories = (
  store: MessageStore,
  query: readonly string[] | string,
  limit?: number,
  { env, exact }: { env?: NodeJS.ProcessEnv; exact?: boolean } = {},
) =>
  pageOf(
    "search memories",
    limit,
    (most, offset) =>
      searchMemoriesQuery(store, typedQuery(query), {
        limit: most,
        offset,
        command: APP.command,
        ...(env === undefined ? {} : { env }),
        ...(exact ? { exact } : {}),
      }),
    {
      fallback: 20,
      cap: 200,
      shape: (rows) => rows.map(({ memory, foundBy }) => ({ ...memoryItem(memory), foundBy })),
    },
  )
