const ANSWERED_WHILE_PARSING =
  "commander answers it while it reads the options, before any command runs, so the argv log cannot record it"

const OLD_OWNER_GROUP =
  "the hidden old name of owner organizations, kept for WireCat Desktop 0.12; it runs the same code, tested there"

/** The alias's runs in src/owner/command.test.ts cover add and update with --domain, --remove-domain and --from-app. */
const oldOwnerGroup: [string, (string | undefined)[]][] = [
  ["owner companies list", [undefined, "--json"]],
  ["owner companies add", ["--role", "--position", "--text", "--text-file", "--revision", "--as-owner"]],
  ["owner companies update", ["--domain", "--role", "--position", "--text", "--text-file", "--revision", "--as-owner"]],
  ["owner companies remove", [undefined, "--json", "--as-owner", "--from-app"]],
]

export const UNTESTED: { command: string; option?: string; reason: string }[] = [
  ...oldOwnerGroup.flatMap(([command, options]) =>
    options.map((option) => ({ command, ...(option ? { option } : {}), reason: OLD_OWNER_GROUP })),
  ),
  {
    command: "",
    option: "--version",
    reason: `${ANSWERED_WHILE_PARSING}; src/program.test.ts and scripts/smoke-bundle.ts check its output`,
  },
  {
    command: "",
    option: "--help-all",
    reason: `${ANSWERED_WHILE_PARSING}; src/program.test.ts checks its output`,
  },
]
