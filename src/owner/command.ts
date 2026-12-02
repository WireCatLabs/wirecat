import { CliError, type Streams } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import { parseLucene } from "@wirecat/cli-base/query"
import {
  environmentOf,
  LOCAL_READ,
  LOCAL_WRITE,
  listQuery,
  type MessageStore,
  ORGANIZATION_ROLES,
  ORGANIZATIONS_QUERY,
  typedQuery,
  withQuery,
} from "@wirecat/cli-core"
import type { Command } from "commander"
import { answers, itemAnswer, wholeList, withStore } from "../answer.js"
import { byOption, ownerOnly } from "../author.js"
import { collect, oneOf, positive } from "../options.js"
import { currentRevision, type OwnerProfileAnswer, ownerProfile, saveAbout, textOf } from "./profile.js"

const JSON_HELP = "print JSON; --json=id,title keeps only those fields"
const REF = /^organization:([1-9]\d*)$/
const GROUP = "organizations"

interface CompanyOptions {
  domain?: string[]
  removeDomain?: string[]
  role?: (typeof ORGANIZATION_ROLES)[number]
  position?: string
  text?: string
  textFile?: string
  revision?: number
  asOwner?: boolean
  json?: boolean
}

const companyOptions = (command: Command, removable = false) => {
  command.option(
    "--domain <domain>",
    "a website domain of the company, such as northwind.example; repeat for more",
    collect,
  )
  if (removable)
    command.option("--remove-domain <domain>", "a domain the company no longer has; repeat for more", collect)
  return command
    .option("--role <role>", `your part in it: ${ORGANIZATION_ROLES.join(", ")}`, oneOf(ORGANIZATION_ROLES))
    .option("--position <title>", "your job title there, such as CEO")
    .option("--text <text>", "what the company does, for agents to read; it replaces the text there was")
    .option("--text-file <path>", "the same text from a file; - reads stdin")
    .option("--revision <n>", "the text's revision you read, so an edit made since is not overwritten", positive)
    .option("--json", JSON_HELP)
}

/**
 * The `member-of` link `owner show` reads the role from (the owner's own first, else a source's) is the one changed,
 * so a new role never leaves the old one beside it; a source's link gets the owner's override.
 */
const setMembership = async (store: MessageStore, me: string, company: string, options: CompanyOptions) => {
  if (options.role === undefined && options.position === undefined) return
  const now = Date.now()
  const mine = (await store.knowledge.relations(null, me))
    .filter((one) => one.kind === "member-of" && one.from === me && one.to === company && one.confirmed)
    .filter((one) => one.endsAt === null || Date.parse(one.endsAt) > now)
    .sort((a, b) => Number(a.account !== undefined) - Number(b.account !== undefined) || Number(a.id) - Number(b.id))[0]
  const change = {
    ...(options.role === undefined ? {} : { role: options.role }),
    ...(options.position === undefined ? {} : { position: options.position }),
  }
  if (mine === undefined)
    await store.knowledge.relate(null, { from: me, to: company, kind: "member-of", ...change, by: "owner" })
  else await store.knowledge.updateRelation(null, mine.id, { ...change, by: "owner" })
}

/** `organization:<id>` or a bare id; a name is refused, since only `add` looks one up. */
const refOf = (argument: string): string => {
  const id = /^(?:organization:)?([1-9]\d*)$/.exec(argument.trim())?.[1]
  if (id === undefined)
    throw new CliError(
      "validation_error",
      `${argument} is not organization:<id>; wcat owner organizations list shows them`,
      {
        reason: "input.invalid",
        param: "organization",
      },
    )
  return `organization:${id}`
}

const companyIn = (profile: OwnerProfileAnswer, ref: string) => {
  const found = profile.companies.find((one) => one.ref === ref)
  if (found === undefined)
    throw new CliError(
      "not_found",
      `${ref} is not one of your own companies; wcat owner organizations add ${ref} marks it`,
      { reason: "organization.not-found" },
    )
  return found
}

const profileText = (profile: OwnerProfileAnswer): string =>
  [
    `${profile.person.name ?? "(no name)"}  ${profile.person.ref}`,
    profile.about === null ? "about: none; wcat owner update --text-file <file> tells agents who you are" : "",
    profile.about?.text ?? "",
    ...profile.companies.map(
      (one) =>
        `\n${one.name}  ${one.ref}${one.domains.length ? `  ${one.domains.join(", ")}` : ""}` +
        `${one.role || one.position ? `  ${[one.role, one.position].filter(Boolean).join(", ")}` : ""}`,
    ),
    profile.companies.length === 0 ? "\nno own company; wcat owner organizations add <name> --domain <domain>" : "",
  ]
    .filter((line) => line !== "")
    .join("\n")

export const ownerCommand = (program: Command, streams: Streams, env: NodeJS.ProcessEnv) => {
  const { run, print } = answers(program, streams, env)
  const stdinOf = (command: Command) => environmentOf(command).stdin ?? process.stdin
  const owner = program
    .command("owner")
    .description("you and your own companies: what agents read before they write for you")

  annotate(owner.command("show"), { effects: LOCAL_READ })
    .description(
      "who you are for agents: your name, the text about you, your files and folders, and each of your own " +
        "companies with its domains, your role, its text, files and folders",
    )
    .summary("who you are and your own companies, in one read")
    .option("--json", JSON_HELP)
    .action(async (options: { json?: boolean }) => {
      const profile = await withStore(env, (store) => ownerProfile(store, env))
      print(options.json, itemAnswer(profile), profileText(profile))
    })

  byOption(
    annotate(owner.command("update"), { effects: LOCAL_WRITE })
      .description(
        "change your name or the text about you that agents read; only you write it, an agent's terminal asks with " +
          "--as-owner",
      )
      .summary("change your name or the text about you")
      .option("--name <name>", "your name, as agents call you")
      .option("--text <text>", "who you are, what you do, how you like to work; it replaces the text there was")
      .option("--text-file <path>", "the same text from a file; - reads stdin")
      .option("--revision <n>", "the text's revision you read, so an edit made since is not overwritten", positive)
      .option("--json", JSON_HELP),
  ).action(
    async (
      options: {
        name?: string
        text?: string
        textFile?: string
        revision?: number
        asOwner?: boolean
        json?: boolean
      },
      command: Command,
    ) => {
      const text = await textOf(options, stdinOf(command))
      if (options.name === undefined && text === undefined)
        throw new CliError("validation_error", "say what to change: --name, --text or --text-file", {
          reason: "input.invalid",
          param: "--name",
        })
      await ownerOnly(command, env, {
        asOwner: options.asOwner,
        question: "change your name or the text about you?",
        what: "who he is",
      })
      await run(options.json, async (store) => {
        const profile = await store.knowledge.ownerProfile()
        if (text !== undefined) currentRevision(profile.about, options.revision)
        if (options.name !== undefined) await store.knowledge.renameOwner(options.name)
        if (text !== undefined) await saveAbout(store, profile.person.ref, profile.about, text, options.revision)
        return itemAnswer(await ownerProfile(store, env))
      })
    },
  )

  /**
   * `companies` was the group's first name; it stays, hidden, so a WireCat Desktop that still calls it keeps working.
   */
  const ownOrganizations = (name: string) => {
    const companies = owner.command(name, { hidden: name !== GROUP }).description("your own companies, one or several")

    withQuery(annotate(companies.command("list"), { effects: LOCAL_READ }), ORGANIZATIONS_QUERY)
      .description("your own companies by id, each with its domains, your role, its text, files and folders")
      .summary("your own companies")
      .option("--json", JSON_HELP)
      .action((words: string[], options: { json?: boolean }) => {
        const query = words.length
          ? listQuery(typedQuery(words), ORGANIZATIONS_QUERY, `owner ${GROUP} list`)
          : undefined
        return run(options.json, async (store) => {
          const { companies: all } = await ownerProfile(store, env)
          if (query === undefined) return wholeList(`owner ${GROUP} list`, all)
          const matched = new Set((await store.knowledge.organizations(query)).map(({ ref }) => ref))
          return wholeList(
            `owner ${GROUP} list`,
            all.filter(({ ref }) => matched.has(ref)),
          )
        })
      })

    byOption(
      companyOptions(
        annotate(companies.command("add"), { effects: LOCAL_WRITE, literal_after_dashes: true })
          .description(
            "mark a company as one of yours: organization:<id>, or a name, found first by --domain, then by that exact " +
              "name, and made only when none matches. Only you say it; an agent's terminal asks with --as-owner",
          )
          .summary("mark a company as one of your own")
          .argument("<company>", "organization:<id>, or the company's name"),
      ),
    ).action(async (company: string, options: CompanyOptions, command: Command) => {
      const text = await textOf(options, stdinOf(command))
      const named = !REF.test(company.trim())
      if (named && options.revision !== undefined)
        throw new CliError("validation_error", "--revision edits a company you have: give it as organization:<id>", {
          reason: "input.invalid",
          param: "--revision",
        })
      await ownerOnly(command, env, {
        asOwner: options.asOwner,
        question: `mark ${company} as one of your own companies?`,
        what: "which companies are his own",
      })
      await run(options.json, async (store) => {
        const domains = options.domain ?? []
        let ref: string
        if (!named) {
          ref = company.trim()
          if (text !== undefined) await staleCompanyText(store, ref, options.revision)
          // Domains first: a refused one leaves the company as it was.
          if (domains.length) await store.knowledge.addOrganizationDomains(ref, domains)
          await store.knowledge.setOwnOrganization(ref, true)
        } else ref = (await store.knowledge.addOwnCompany({ name: company, domains })).ref
        return itemAnswer(await changeCompany(store, ref, options, text))
      })
    })

    byOption(
      companyOptions(
        annotate(companies.command("update"), { effects: LOCAL_WRITE })
          .description(
            "add or remove domains, set your role and position, or the text about one of your own companies; its name changes " +
              "with wcat organizations rename",
          )
          .summary("change one of your own companies")
          .argument("<organization>", "organization:<id>, one of your own companies"),
        true,
      ),
    ).action(async (organization: string, options: CompanyOptions, command: Command) => {
      const ref = refOf(organization)
      const text = await textOf(options, stdinOf(command))
      if (
        !options.domain?.length &&
        !options.removeDomain?.length &&
        options.role === undefined &&
        options.position === undefined &&
        text === undefined
      )
        throw new CliError(
          "validation_error",
          "say what to change: --domain, --remove-domain, --role, --position, --text or --text-file",
          {
            reason: "input.invalid",
            param: "--domain",
          },
        )
      await ownerOnly(command, env, {
        asOwner: options.asOwner,
        question: `change ${ref}, one of your own companies?`,
        what: "what his own companies are",
      })
      await run(options.json, async (store) => {
        companyIn(await ownerProfile(store, env), ref)
        if (text !== undefined) await staleCompanyText(store, ref, options.revision)
        if (options.domain?.length) await store.knowledge.addOrganizationDomains(ref, options.domain)
        if (options.removeDomain?.length) await store.knowledge.removeOrganizationDomains(ref, options.removeDomain)
        return itemAnswer(await changeCompany(store, ref, options, text))
      })
    })

    byOption(
      annotate(companies.command("remove"), { effects: LOCAL_WRITE })
        .description(
          "say a company is not one of yours any more, whatever a CRM says; the organization, its notes and links stay",
        )
        .summary("say a company is not one of your own")
        .argument("<organization>", "organization:<id>, one of your own companies")
        .option("--json", JSON_HELP),
    ).action(async (organization: string, options: { asOwner?: boolean; json?: boolean }, command: Command) => {
      const ref = refOf(organization)
      await ownerOnly(command, env, {
        asOwner: options.asOwner,
        question: `say ${ref} is not one of your own companies?`,
        what: "which companies are his own",
      })
      await run(options.json, async (store) => {
        companyIn(await ownerProfile(store, env), ref)
        await store.knowledge.setOwnOrganization(ref, false)
        const [found] = await store.knowledge.organizations(parseLucene(`id:${ref.slice("organization:".length)}`))
        return itemAnswer(found)
      })
    })
  }
  ownOrganizations(GROUP)
  ownOrganizations("companies")

  /** Checked before any write, so a stale `--revision` changes nothing. */
  const staleCompanyText = async (store: MessageStore, ref: string, revision: number | undefined) => {
    const current = (await store.knowledge.ownerProfile()).companies.find((one) => one.ref === ref)?.about ?? null
    currentRevision(current, revision)
  }

  /** Role, position and text of an own company, then the company as `owner show` lists it. */
  const changeCompany = async (store: MessageStore, ref: string, options: CompanyOptions, text: string | undefined) => {
    const profile = await store.knowledge.ownerProfile()
    await setMembership(store, profile.person.ref, ref, options)
    if (text !== undefined) {
      const current = profile.companies.find((one) => one.ref === ref)?.about ?? null
      await saveAbout(store, ref, current, text, options.revision)
    }
    return companyIn(await ownerProfile(store, env), ref)
  }
}
