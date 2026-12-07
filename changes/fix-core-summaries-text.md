### Fixed

- **`wcat meetings show` prints the meeting's summaries in its text output.** It printed `summaries: 1 — --json shows
  them`, so a CRM note a recordings rule wrote could only be read with `--json`. Each summary now prints as a row: its
  source (`rule:1/note`), day, title and overview, then its whole text, then its sections and next steps on indented
  lines. Who took part is one row each. `wcat meetings summary` prints summaries the same way (cli-core 3.16.4).
- **The built-in `crm-note` prompt asks for three things a review of real notes found missing.** It takes the next
  step from the end of the call (who, what, when, through which channel; a time that changed is the last one, marked
  to confirm). It no longer marks a number as doubtful when the call confirms it again, and it checks numbers against
  each other. It writes only what was said in the call. Notes already written keep their text; `wcat recordings rules
  run <rule> --since 30d --replace` (or `--meeting <ref> --replace`) writes them again with the new prompt
  (cli-core 3.16.4).
- cli-core 3.16.2 to 3.16.4 also bring: MCP calls that run side by side (a sync no longer blocks a search), a next
  step that fills a gap in the store waits for the owner, a write never follows a redirect, and routine store writes
  that hold the write lock for a bounded time.
