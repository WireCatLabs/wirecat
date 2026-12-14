import { CliError, type Streams } from "@wirecat/cli-base"
import { annotate, customizeSharedCommand } from "@wirecat/cli-base/commands"
import { parseLucene, timezoneOf } from "@wirecat/cli-base/query"
import {
  DEFAULT_PAGE_HITS,
  environmentOf,
  heldPeriodLines,
  LOCAL_READ,
  levelFor,
  type MessageStore,
  RESOURCES_SEARCHED,
  type SearchedResource,
  sharedCommandTemplate,
  shownOf,
} from "@wirecat/cli-core"
import { hitText } from "@wirecat/cli-core/mail"
import { type Command, InvalidArgumentError } from "commander"
import { answers, readsText, shortenedBy, shownTime, withStore } from "../answer.js"
import { APP } from "../app.js"
import { whoRuns } from "../author.js"
import { SHELL_OVERRIDES } from "../contract-overrides.js"
import { memoLevels } from "../mcp/permissions.js"
import { searchMemoriesCommand } from "../memories/command.js"
import { positive } from "../options.js"
import { SAVE_HELP } from "../save-help.js"
import { crmNotes } from "../store/crm-viewer.js"
import { accountsByKind, groupScopeOf } from "../store/group.js"
import { ACCOUNTS_HELP, MAIL_SOURCES, mailboxesOf } from "../store/source-list.js"
import { allAnswer, eventsMeaningNote, harderNote, kindAnswer, messagesMeaningNote, notesAnswer } from "./answers.js"
import { deniedCrm, deniedCrmText } from "./denied.js"
import { lanesFor } from "./lane-gates.js"
import { searchText } from "./notes-text.js"
import { peopleAnswer, peopleText, searchPeople } from "./people.js"
import { hasSource, keyDocumentsFirst, searchEverywhere, searchKind, searchNotes } from "./search.js"
import { SEARCH_TIMEOUT_HELP } from "./timeout.js"

/** `search messages` takes no `--source`; in a group it reads the group's messenger accounts only. */
const groupMessengers = async (store: MessageStore, env: NodeJS.ProcessEnv, text: string) => {
  const scope = await groupScopeOf(store, env)
  if (scope === undefined) return undefined
  if (hasSource(parseLucene(text).root))
    throw new CliError(
      "validation_error",
      `in group ${scope.run.name} search messages reads the group's accounts — leave in: out of the query`,
    )
  const { messages } = accountsByKind(scope)
  if (messages.length === 0) throw new CliError("not_found", `group ${scope.run.name} holds no messenger account`)
  return messages
}

// wcat's reviewed choices, not cli-core's list: a resource cli-core adds would change the help under the reviewed
// override (contract-overrides/search.ts) and stop wcat's start. A bump that adds one adds it here and there.
const ONLY: readonly string[] = [
  "messages",
  "mail",
  "notes",
  "events",
  "crm",
  "business",
  "meetings",
  "tracker",
  "code",
  "people",
  "tags",
  "projects",
  "organizations",
  "memories",
  "posts",
  "tasks",
] satisfies readonly SearchedResource[]

const onlyOf = (value: string): SearchedResource[] => {
  const selected = value.split(",").map((part) => part.trim())
  if (!selected.length || selected.some((part) => !ONLY.includes(part)))
    throw new InvalidArgumentError(`choose ${ONLY.join(",")}, separated by commas`)
  return [...new Set(selected)] as SearchedResource[]
}

/**
 * A meeting hit is only useful opened, so search all reads meetings only where searching and opening them both go
 * ahead unasked: `ask` would have stopped either command, so it keeps them out too.
 */
const MEETING_KEYS = ["search.meetings", "meetings.passage"] as const
const READS = new Set(["allow", "readonly"])

const meetingsDenied = (command: Command, env: NodeJS.ProcessEnv): { why: string } | undefined => {
  const levels = memoLevels(env, environmentOf(command).agent?.overrides ?? [])
  for (const key of MEETING_KEYS) {
    const { level } = levelFor(levels, key)
    if (!READS.has(level)) return { why: `meetings left out: the permissions set ${key} to ${level}` }
  }
  return undefined
}

export type Level = "brief" | "full"

const levelOf = ({ brief, full }: { brief?: boolean; full?: boolean }): Level | undefined => {
  if (brief && full) throw new CliError("validation_error", "--brief and --full ask for opposite things — pick one")
  return brief ? "brief" : full ? "full" : undefined
}

const PROJECT_HELP =
  "rank the key documents of this project (id, project:<id>, key, exact name or alias) first, labelled key; " +
  "nothing is left out"
const PROJECT_ORDER_HELP =
  "rank the key documents of this project (id, project:<id>, key, exact name or alias) first; nothing is left out"

const searchCommandDefinition = (program: Command, streams: Streams, env: NodeJS.ProcessEnv) => {
  const group = program
    .command("search")
    .description("search messages, mail, notes, memories and people; search all when unsure where")
  const { print } = answers(group, streams, env)
  const queryOptions = (leaf: Command) =>
    leaf
      .addHelpText("after", SAVE_HELP)
      .argument("<query...>", "words, phrases, Boolean operators and field queries")
      .option(
        "--limit <n>",
        "most results, at most 100",
        (value: string) => {
          const limit = positive(value)
          if (limit > 100) throw new InvalidArgumentError("at most 100")
          return limit
        },
        10,
      )
      .option("--exact", "words as written; skip meaning search")
      .option("--timezone <zone>", "IANA timezone for calendar date boundaries")
      .option("--json", "print JSON; --json=id,title keeps only those fields")

  queryOptions(
    annotate(group.command("all"), { effects: LOCAL_READ, output: { entity: "hit" } })
      .description(
        "messages, mail, notes, calendar events, deals, leads, business data, meeting passages from every meeting " +
          "account, tracker issues and projects, people, tags, wcat's projects, organizations, memories and content " +
          "posts, ranked together; not decisions. A kind you know reads better with its own search, with all its fields",
      )
      .summary("messages, mail, notes, events, deals, meetings and issues ranked together"),
  )
    .option("--only <resources>", `${ONLY.join(",")}, separated by commas`, onlyOf)
    .option(
      "--source <accounts>",
      "only these accounts, separated by commas: provider:account as a hit shows it, a provider, a kind or " +
        "group:<name>; each resource reads the ones of its kind, and one it names none of is left out",
    )
    .option("--plain-order", "best first by the words alone, without moving mail from suspicious senders down")
    .option("--quick", "words and word starts only, for typing as you go: no meaning, no typo fixes, nothing written")
    .option(
      "--harder",
      "a hosted model reorders the first 30 hits; sends the question and those hits to the provider you chose with " +
        "wcat models search-consents set <provider> --yes, only after that",
    )
    .option("--project <project>", PROJECT_ORDER_HELP)
    .option("--no-later", "leave out the newer records under the first hits")
    .option(
      "--no-rerank",
      "keep the messages in the order words and meaning found them: no reranker model reads the first 50",
    )
    .option("--page <n>", "which page, starting at 1", positive, 1)
    .addHelpText(
      "after",
      `
Each of the first hits can carry \`later\`: up to 2 newer records (the last mail of its thread, the newest document under its title, records that mention the same rare words or follow in the same chat), so a plan that changed shows its update. --no-later leaves them out.
content: narrows a search to the text of files, transcript: to voice transcripts, filename: to file names — wcat search all 'content:invoice'.
Calendar events come from every calendar gcal stored; an event's title, description and place are written by whoever sent the invitation.
crm finds deals and leads by their title, company, contacts, the activities a CRM CLI copied and downloaded CRM files; not by custom fields.
Open tasks holding the words: next names \`wcat tasks list <words>\`.
business finds invoices, payments, orders, contracts, subscriptions, products and wallets by the words of their numbers and names.
tracker finds issues, projects and comments a tracker CLI such as linear synced; their titles are written by the tracker's users.
people are found by their names, aliases, company and position, organizations by their names, domains and tax ids, tags and projects by their names and aliases, memories and posts by their words; --source leaves them out.
--quick: words and word starts only, for typing as you go — wcat search all ana --quick.
--json: the list is items, each a hit as in tg search all: ref, kind, title, timestamp, excerpt.
For an agent: read with --compact, one line per hit: reference, kind, time, title, sender, text. # more gives the
command for the next page of the same ranked list (--page 2).`,
    )
    .action(
      async (
        words: string[],
        options: {
          limit: number
          only?: SearchedResource[]
          source?: string
          exact?: boolean
          timezone?: string
          project?: string
          json?: boolean
          plainOrder?: boolean
          harder?: boolean
          quick?: boolean
          later: boolean
          rerank: boolean
          page: number
        },
        command: Command,
      ) => {
        const denied = meetingsDenied(command, env)
        const asked = options.only ?? [...RESOURCES_SEARCHED]
        const wanted = denied ? asked.filter((one) => one !== "meetings") : options.only
        if (wanted?.length === 0)
          throw new CliError("permission_error", `search all has nothing it may read: ${denied?.why}`, {
            reason: "search.all-denied",
          })
        const leftOut = denied ? [denied] : []
        // The owner at a terminal reads everything (#739); any other run, an agent's shell included, follows the saved
        // CRM permissions as the contexts do.
        const owner = (await whoRuns(command, env, { question: "search all" })) === "owner"
        const gate = lanesFor(
          command,
          wanted,
          owner ? [] : [...deniedCrm(command, env), ...deniedCrmText(command, env)],
        )
        const deadline = environmentOf(command).deadline?.()
        // A limit the caller set is the page; at the default one cli-core's page holds DEFAULT_PAGE_HITS, so the
        // next page starts after them and its command names that limit.
        const defaultLimit = command.getOptionValueSource("limit") === "default"
        const pageHits = defaultLimit ? Math.max(options.limit, DEFAULT_PAGE_HITS) : options.limit
        const answer = await withStore(
          env,
          async (store) => {
            const found = await searchEverywhere(store, env, {
              ...(deadline ? { deadline } : {}),
              text: words.join(" "),
              limit: options.limit,
              ...(options.page > 1 ? { offset: (options.page - 1) * pageHits } : {}),
              // Only the default page takes the owner's own slots under it.
              ...(defaultLimit ? { defaultPage: true } : { own: false }),
              ...(gate.only === undefined ? {} : { only: gate.only }),
              named: options.only ?? [],
              ...(gate.shows === undefined ? {} : { shows: gate.shows }),
              ...(gate.crmKinds === undefined ? {} : { crmKinds: gate.crmKinds }),
              ...(gate.crmFiles === undefined ? {} : { crmFiles: gate.crmFiles }),
              ...(gate.crmActivities === undefined ? {} : { crmActivities: gate.crmActivities }),
              ...(options.source === undefined ? {} : { source: options.source }),
              ...(options.exact ? { exact: true } : {}),
              ...(options.plainOrder ? { plainOrder: true } : {}),
              ...(options.harder ? { harder: true } : {}),
              ...(options.quick ? { quick: true } : {}),
              ...(options.later ? {} : { later: false }),
              ...(options.rerank ? {} : { rerank: false }),
              ...(options.timezone === undefined ? {} : { timezone: options.timezone }),
            })
            return {
              ...found,
              skipped: [...gate.skipped, ...found.skipped],
              items: await keyDocumentsFirst(store, found.items, options.project),
              crmNotes: crmNotes(store),
            }
          },
          { readOnly: true },
        )
        // An answer read as JSON carries all of this in meta.accounts and missing.
        if (readsText(command, options.json, streams)) {
          for (const { why } of leftOut) streams.diagnostic(`${why}\n`)
          streams.diagnostic(
            `searched: ${answer.accounts.map(({ provider, account }) => `${provider}:${account}`).join(", ") || "nothing"}\n`,
          )
          for (const skipped of answer.skipped)
            streams.diagnostic(`${skipped.resource ?? skipped.source} not searched: ${skipped.reason}\n`)
          for (const line of heldPeriodLines(answer.periods)) streams.diagnostic(`${line}\n`)
          if (answer.notes?.meaningSkipped) streams.diagnostic(`Notes by words only: ${answer.notes.meaningSkipped}\n`)
          if (answer.events?.meaningSkipped) streams.diagnostic(`${eventsMeaningNote(answer.events.meaningSkipped)}\n`)
          if (answer.memories?.meaningSkipped)
            streams.diagnostic(`Memories by words only: ${answer.memories.meaningSkipped}\n`)
          if (answer.messages?.meaningSkipped)
            streams.diagnostic(`${messagesMeaningNote(answer.messages.meaningSkipped)}\n`)
          const reranked = answer.messagesRerank
          if (reranked && "skipped" in reranked)
            streams.diagnostic(
              `messages not reranked: ${reranked.skipped.reason}${reranked.skipped.step === "models.download" ? ` — wcat setup or wcat models download ${reranked.skipped.model}` : ""}\n`,
            )
          const harder = harderNote(answer)
          if (harder) streams.diagnostic(`${harder}\n`)
        }
        print(
          options.json,
          shortenedBy(
            answer.crmNotes,
            allAnswer(answer, pageHits, options.exact || options.quick, leftOut, options.source !== undefined, {
              page: options.page,
              args: {
                query: words,
                ...(options.only === undefined ? {} : { only: options.only.join(",") }),
                ...(options.source === undefined ? {} : { source: options.source }),
                ...(options.project === undefined ? {} : { project: options.project }),
                ...(options.timezone === undefined ? {} : { timezone: options.timezone }),
                exact: options.exact,
                plain_order: options.plainOrder,
                quick: options.quick,
                harder: options.harder,
                no_later: !options.later,
                no_rerank: !options.rerank,
              },
            }),
          ),
          [
            ...answer.items.map((item) => `${"key" in item ? "key  " : ""}${item.kind}  ${item.ref}\n  ${item.text}`),
            ...answer.tasks.map((task) => `task  task:${task.id}  ${task.kind}  ${task.source}`),
          ].join("\n"),
        )
      },
    )

  for (const kind of ["messages", "mail"] as const) {
    const one = kind === "mail" ? "email" : "message"
    const leaf = queryOptions(
      annotate(group.command(kind), { effects: LOCAL_READ, output: { entity: "message", view: "hit" } }).description(
        kind === "mail" ? "imported emails only" : "stored messenger messages only",
      ),
    )
      .option("--brief", `each ${one} as reference, time, sender and excerpt only`)
      .option("--full", `each ${one} with its whole text; --json still gives the excerpt`)
    if (kind === "mail")
      leaf
        .option("--source <accounts>", `the mailboxes to search (default: every one): ${MAIL_SOURCES}`)
        .option("--plain-order", "best first by the words alone, without moving mail from suspicious senders down")
    leaf.addHelpText(
      "after",
      kind === "messages"
        ? `
content: narrows a search to the text of files, transcript: to voice transcripts, filename: to file names — wcat search messages
'content:invoice'. Compare it with tg search messages 'content:invoice', a plain word with a plain word.
has:voice, has:file or NOT has:attachment keeps voice messages, files or plain text — wcat search messages 'friday has:voice'.
A question finds messages holding some of its words, and a short reply by the message it answers — wcat search messages
'when is the price sync?'. Plain words must all be in the message; --exact keeps a question to that too.
--json: the list is items, each a hit as in tg search messages: ref (msg:…), timestamp, sender_name, excerpt.
For an agent: read with --compact, one line per hit with its reference. Never write message text to a file.`
        : `
content: narrows a search to the text of attachments, filename: to their names — wcat search mail 'content:invoice'.
Mail sent to many is in the mailbox bulk; NOT mailbox:bulk leaves it out, and bills and bookings with it.
Mail from senders with signs of fraud (mail <profile> account inspect) comes after the rest of the page; --plain-order keeps it in place.
--json: the list is items, each a hit as in tg search mail: ref (msg:email/…), timestamp, email, excerpt.
For an agent: read with --compact, one line per hit with its reference. Never write mail text to a file.`,
    )
    leaf.action(
      async (
        words: string[],
        options: {
          limit: number
          exact?: boolean
          timezone?: string
          source?: string
          json?: boolean
          brief?: boolean
          full?: boolean
          plainOrder?: boolean
        },
      ) => {
        const level = levelOf(options)
        const text = words.join(" ")
        const answer = await withStore(
          env,
          async (store) => {
            const mailboxes =
              options.source !== undefined
                ? await mailboxesOf(store, env, options.source)
                : kind === "messages"
                  ? await groupMessengers(store, env, text)
                  : undefined
            return searchKind(store, kind, {
              text,
              limit: options.limit,
              ...(mailboxes === undefined ? {} : { accounts: mailboxes }),
              ...(options.exact ? { exact: true } : {}),
              ...(options.plainOrder ? { plainOrder: true } : {}),
              ...(options.timezone === undefined ? {} : { timezone: options.timezone }),
            })
          },
          { readOnly: true },
        )
        print(
          options.json,
          kindAnswer(kind, answer, options.limit, level, words.join(" ")),
          [
            ...answer.items.map((item) => hitText(item, level, (at) => shownTime(at, timezoneOf(options.timezone)))),
            ...[shownOf(answer.items.length, 0, answer.total)].filter((line) => line !== undefined),
          ].join("\n"),
        )
      },
    )
  }

  queryOptions(
    annotate(group.command("notes"), { effects: LOCAL_READ, output: { entity: "note", view: "hit" } }).description(
      "native notes by words and, with the local model, meaning",
    ),
  )
    .addHelpText(
      "after",
      "\nsource:internal keeps the notes written in wcat, source:file the notes from a folder — 'budget source:internal'." +
        "\n--source notes:<folder id> is different: it chooses which notes accounts are read." +
        "\nFields in the query or in --filter (tag:, date:) hold for every hit, found by words or by meaning; a query of" +
        "\nfields alone lists the matching notes, newest first — 'budget tag:work', 'date:today'." +
        "\n--json: each note's reference is ref (note: or document:).",
    )
    .option("--filter <query>", "another query every note must match")
    .option(
      "--source <accounts>",
      "only these notes accounts, separated by commas: notes:internal for notes written in wcat, notes:<folder id> " +
        "as a hit shows it, notes or group:<name>",
    )
    .option("--page <n>", "which page, from 1", positive, 1)
    .option("--project <project>", PROJECT_HELP)
    .action(
      async (
        words: string[],
        options: {
          limit: number
          page: number
          filter?: string
          source?: string
          project?: string
          exact?: boolean
          timezone?: string
          json?: boolean
        },
        command: Command,
      ) => {
        const answer = await withStore(env, (store) => searchNotes(store, env, words.join(" "), options), {
          readOnly: true,
        })
        if (readsText(command, options.json, streams)) {
          if (answer.meaning_skipped) streams.diagnostic(`Searched by words only: ${answer.meaning_skipped}\n`)
          for (const { source, reason } of answer.skipped) streams.diagnostic(`${source} not searched: ${reason}\n`)
        }
        const { limit, page, json, ...rest } = options
        print(
          json,
          notesAnswer(answer, limit, page, { query: words.join(" "), ...rest }),
          searchText(answer, (page - 1) * limit),
        )
      },
    )
  searchMemoriesCommand(group, streams, env)
  annotate(group.command("people"), { effects: LOCAL_READ, output: { entity: "person" } })
    .description(
      "people whose name, username or alias holds every word, or who have the one e-mail address given, in every " +
        "account unless --source narrows it; without --source, also those whose company or position holds every " +
        "word (search people acme finds who works at Acme). Each with its person:<id> for --contact, its identities " +
        "and where it works",
    )
    .summary("people by name, e-mail address, company or position across every account")
    .argument(
      "<name...>",
      "parts of the name, username, alias, company or position, or one e-mail address; case and accents do not matter",
    )
    .option("--source <accounts>", ACCOUNTS_HELP)
    .option(
      "--limit <n>",
      "most people, at most 100",
      (value: string) => {
        const limit = positive(value)
        if (limit > 100) throw new InvalidArgumentError("at most 100")
        return limit
      },
      20,
    )
    .option("--json", "print JSON; --json=id,title keeps only those fields")
    .addHelpText(
      "after",
      "\n--json: the list is items, each a person: ref (person:<id>, or contact:<provider>/<id> for one never linked)," +
        " name, identities (provider, account, id, name, username, alias) and aliases; meta.accounts names what was read.",
    )
    .action(async (words: string[], options: { limit: number; source?: string; json?: boolean }, command: Command) => {
      const found = await withStore(env, (store) => searchPeople(store, env, words, options), { readOnly: true })
      if (readsText(command, options.json, streams))
        streams.diagnostic(
          `searched: ${found.accounts.map(({ provider, account }) => `${provider}:${account}`).join(", ") || "nothing"}\n`,
        )
      print(options.json, peopleAnswer(found, options.limit), peopleText(found))
    })
  // A source left unread is named in meta.issues; the rest is still the answer, so the search exits 0.
  for (const leaf of group.commands)
    annotate(leaf, { partial: true }).option("--timeout <duration>", SEARCH_TIMEOUT_HELP)
}

export const searchCommand = (...args: Parameters<typeof searchCommandDefinition>) =>
  customizeSharedCommand(
    sharedCommandTemplate(APP, "search"),
    "wcat searches imported accounts, mail and native notes without a live messenger; its scope, ranking and output controls are explicit provider differences.",
    () => {
      searchCommandDefinition(...args)
      const command = args[0].commands.find((command) => command.name() === "search")
      if (!command) throw new Error("search builder did not install its command")
      return command
    },
    SHELL_OVERRIDES.search,
  )
