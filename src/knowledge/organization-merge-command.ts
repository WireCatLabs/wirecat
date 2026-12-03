import type { Streams } from "@wirecat/cli-base"
import { annotate } from "@wirecat/cli-base/commands"
import { LOCAL_WRITE, type MessageStore } from "@wirecat/cli-core"
import type { Command } from "commander"
import { answers, itemAnswer, withStore } from "../answer.js"
import { byOption } from "../author.js"
import { asOwner } from "../people/proposal-rows.js"

const refOf = (reference: string) => `organization:${reference.replace(/^organization:/, "")}`

type OrganizationMerge = Awaited<ReturnType<MessageStore["knowledge"]["mergeOrganizations"]>>

const line = (merge: OrganizationMerge) =>
  `${merge.merged} (${merge.mergedName}) ${merge.undoneAt ? "was merged into" : "merged into"} ${merge.organization}: ` +
  `${merge.reason} [${merge.method}, by ${merge.author}, ${merge.at}${merge.undoneAt ? `, undone ${merge.undoneAt}` : ""}]`

export const organizationMergeCommands = (
  organizations: Command,
  program: Command,
  streams: Streams,
  env: NodeJS.ProcessEnv,
): void => {
  const { print } = answers(program, streams, env)
  byOption(
    annotate(organizations.command("merge"), {
      effects: LOCAL_WRITE,
      output: { entity: "organization_merge" },
      examples: ["wcat organizations merge organization:12 organization:40"],
    })
      .summary("merge two organizations that are one company; only you")
      .description(
        "merge the second organization into the first: its people, deals, records, identities, notes and links move, " +
          "and it is kept as merged. A later sync keeps them one. Undo with organizations unmerge <second>. WireCat " +
          "merges on its own when both hold one website or company e-mail domain or tax id, or share a name and a " +
          "person or phone; a name alone waits in wcat review as kind:organization_merge",
      )
      .argument("<keep>", "the organization that stays: its id or organization:<id>")
      .argument("<other>", "the organization merged into it"),
  )
    .option("--json", "print JSON; --json=id,title keeps only those fields")
    .action(async (keep: string, other: string, options: { json?: boolean }, command: Command) => {
      const by = await asOwner(command, env, `merge ${refOf(other)} into ${refOf(keep)}?`)
      const merge = await withStore(env, (store) => store.knowledge.mergeOrganizations(refOf(keep), refOf(other), by))
      print(options.json, itemAnswer(merge), line(merge))
    })
  byOption(
    annotate(organizations.command("unmerge"), {
      effects: LOCAL_WRITE,
      output: { entity: "organization_merge" },
      examples: ["wcat organizations unmerge organization:40"],
    })
      .summary("undo a merge of organizations; only you")
      .description(
        "take back the merge that took this organization, whether WireCat or you made it: what the merge moved goes " +
          "back and the organization is listed again. What was written to the kept one after the merge stays there; a " +
          "CRM's next sync moves its own back. No rule merges the two again. Refused while the kept organization is " +
          "itself merged into another: unmerge that one first",
      )
      .argument(
        "<merged>",
        "the organization that was merged: its id or organization:<id>, as organizations show lists it under merges",
      ),
  )
    .option("--json", "print JSON; --json=id,title keeps only those fields")
    .action(async (merged: string, options: { json?: boolean }, command: Command) => {
      const by = await asOwner(command, env, `undo the merge of ${refOf(merged)}?`)
      const merge = await withStore(env, (store) => store.knowledge.unmergeOrganization(refOf(merged), by))
      print(options.json, itemAnswer(merge), `undone: ${line(merge)}`)
    })
}
