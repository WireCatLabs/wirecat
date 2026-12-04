### Added

- **`wcat system-events` lists what happened in the tools, such as a failed sync or an expired sign-in.** `list`
  narrows with a query (`wcat system-events list type:auth.expired`) and goes on with `--cursor`, `types` says what
  each type means, and `watch --jsonl` prints new ones as they come. The events hold the tool, profile, codes and
  counts, never the text of a message.
- **`wcat notifications` shows and manages what the tools told you.** Since cli-core 3.12, a notice about an expired
  sign-in, a failed sync or a notification that could not be sent appears on this computer after a command, and in
  WireCat Desktop. Now `wcat notifications list` shows them, `mark-read` marks them read, and `rules` changes what you
  are told and where. To stop a notice: `wcat notifications rules update sign-in --status disabled`. Marking read,
  retrying and changing a rule are yours: an agent is refused, and MCP does not offer them.
