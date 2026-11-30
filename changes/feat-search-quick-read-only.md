### Added

- **`wcat search all --quick` searches while you type**. It finds words, word starts and 3+ letter pieces of titles
  only: no meaning, no typo fixes, nothing written to the store. WireCat Desktop's quick search sends it through
  `wcat commands --serve`.
- **`search all` finds people, tags, topics, wcat's projects, organizations, memories and content posts** beside
  messages, mail and the rest. `--only people,tags` keeps to some of them. Each is left out where the MCP server
  denies its list (`people.list`, `tags.list`, `projects.list`, `organizations.list`, `memories.list`, and
  `posts.list` for content posts).
- **`search all` finds meeting passages by meaning** too (cli-core 3.6), with the model the other sources use, in each
  meeting account whose passages have its vectors. A broad title or name piece no longer hides the account's older
  meetings.
- **`wcat store migrate`** brings the store up to this build and builds every search index. `search all` names it
  when rows synced since the last build are not found by their words yet.

### Fixed

- **Searches open the store read-only and never write to it.** A store wcat may not write is
  still searched. Rows written since the index was last built are counted in the answer, with `wcat store migrate`
  as the next step.
- **`search all`'s step for meetings not indexed yet is `wcat store migrate`**, not `search meetings`, which no longer
  builds the index.
