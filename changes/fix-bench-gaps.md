### Fixed

- **`wcat search all` reads Slack** (cli-core 3.12.9). A store filled from a Slack export, with no sign-in to slk,
  skipped every Slack account as an unknown provider and refused `--source slack`; Slack is now searched with the
  other messengers, `slk` its short name. The digest names it Slack.
- **A bank or card statement line found by `wcat search all` carries its statement date** (cli-core 3.12.10), not the
  time of the import, so a question about one month ranks that month's payments first. Payments, invoices, orders
  and contracts carry their own dates the same way.
