### Fixed

- **`wcat meetings show` prints the meeting's summaries in its text output.** 3.10.43 still printed `summaries: 1 —
  --json shows them`: cli-core 3.16.4 drew cli-core's own `meetings show`, while wcat's answers with its own meeting
  row. Each summary now prints as a row with its source (`rule:1/note`), title, overview and whole text, then its
  sections and next steps on indented lines. Who took part is one row each (name, email, organizer, response,
  person). The transcript still prints its line count; `wcat meetings passage` and `--json` show its lines.
