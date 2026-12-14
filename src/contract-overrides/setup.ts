import type { SharedContractOverride } from "@wirecat/cli-base/commands"

const REASON = "wcat has no account to link: its setup downloads the search models and installs the agent skill."

// Reviewed differences from Core; update only after reviewing both definitions.
export const setup: readonly SharedContractOverride[] = [
  {
    command: ["setup"],
    field: "description",
    before: "set up the account and connect an agent",
    after: "download the search models and connect your agent",
    reason: REASON,
  },
  {
    command: ["setup"],
    field: "examples",
    before: null,
    after: ["wcat setup", "wcat setup --agent claude", "wcat setup --model none --agent codex"],
    reason: REASON,
  },
  {
    command: ["setup"],
    field: "effects",
    before: { remote: "write", local: "write" },
    after: { remote: "read", local: "write" },
    reason: REASON,
  },
  {
    command: ["setup"],
    field: "options",
    before: [
      {
        flags: "--agent <agent>",
        description: "install instructions for this agent",
        takes_value: true,
        mandatory: false,
      },
      { flags: "--method <method>", description: "login method", takes_value: true, mandatory: false },
    ],
    after: [
      {
        flags: "--model <model>",
        description:
          "the search model to download with the reranker; asks at a terminal, otherwise embeddinggemma-gpu; none downloads nothing",
        takes_value: true,
        mandatory: false,
      },
      {
        flags: "--agent <agent>",
        description: "install the skill for this agent; asks at a terminal, otherwise none",
        takes_value: true,
        mandatory: false,
        choices: ["none", "codex", "cursor", "claude", "gemini", "all"],
      },
      { flags: "--json", description: "print JSON", takes_value: false, mandatory: false },
    ],
    reason: REASON,
  },
]
