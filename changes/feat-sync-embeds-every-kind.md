### Fixed

- **One `wcat sync` makes every record any WireCat CLI stored findable by meaning, until its time budget.** It now
  also embeds what the messengers (tg, max, slk, wa) synced, the notes and documents of files, drive and ydisk, the
  issues and comments of lnr and gthb, and the CRM activities of amo, attio, hubspot and b24, when their own sync ran
  out of time. A passage a CLI already embedded has a vector and is skipped. Messages go last, so a large messenger
  archive does not hold the other kinds back. The answer's `remaining` counts the passages still without a vector;
  0 means everything is found by meaning. Built on @wirecat/cli-core 3.15.5, whose syncs embed by default.
- **`search all` points to `wcat sync` when messages or events have no vectors yet**, not to a messenger's
  `conversations rebuild` or `gcal sync --embed`.
