### Fixed

- **Times come in your own time zone, with the offset.** Text answers (`search`, `show`, `messages show`, people,
  deals, review and digest lines) printed stored times in UTC, often with no mark, so a message sent at 00:30 in Madrid
  read as the day before. They now show the computer's zone, or the one `--timezone` names, as
  `2026-01-15 00:30 +01:00`. `--json` keeps every UTC field as it was and adds `<field>_local` beside it, such as
  `timestamp_local: "2026-01-15T00:30:00.000+01:00"`, with the zone in `meta.timezone`; `--json=ref,timestamp_local`
  picks it. Read the day from the local field. See [Answers for scripts and agents](../docs/usage.md#answers-for-scripts-and-agents).
