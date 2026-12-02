### Added

- **`wcat messages list <chat>` reads one chat's or email thread's stored messages,** the newest page oldest first,
  narrowed by a `date` query (`'date>=7d'`), with `--limit` and `--cursor` for the page before. It reads wcat's store, as every wcat read does
  ([search](../docs/search.md)).

### Fixed

- **`wcat show` reads every reference from the store and opens it with a wcat command, never another CLI.** A message
  or email now comes with its text, as a note, document or tracker item does, and `open` names `wcat messages show`,
  `wcat messages list`, `wcat people show`, `wcat meetings show` or `wcat documents show` instead of `tg`, `max`, `wa`
  or `files`. Before, `show` sent agents to `tg <profile> messages show`, which failed with a sign-in error wherever
  tg was missing or signed out, though the message was stored. Only a reference the store lacks still names the CLI
  that can fetch it.
- **`wcat projects status` and `projects evidence` read a chat with `wcat messages list`.** The step that reads a
  chat's messages named the messenger's own `messages list` and needed its profile; a sync of a chat held in part
  still names the messenger.
- **The wcat skill says how to read a found record and its neighbours** (`wcat show`, `wcat messages show --before-n
  --after-n`, `wcat messages list`) and no longer sends an agent to another CLI to read.
