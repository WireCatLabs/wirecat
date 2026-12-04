### Added

- **`wcat system-events` lists what happened in the tools, such as a failed sync or an expired sign-in.** `list`
  narrows with a query (`wcat system-events list type:auth.expired`) and goes on with `--cursor`, `types` says what
  each type means, and `watch --jsonl` prints new ones as they come. The events hold the tool, profile, codes and
  counts, never the text of a message.
- **`wcat notifications` tells you what went wrong.** After a command, new events become notifications by the rules:
  shipped rules tell you about an expired sign-in, a failed sync and a notification that could not be sent, on this
  computer and in WireCat Desktop. `list`, `show`, `mark-read <id…|all>`, `retry` and `rules
  list|show|create|update|delete|test` manage them. Marking read, retrying and changing a rule are yours: an agent is
  refused, and WireCat Desktop passes `--from-app` when you click.
