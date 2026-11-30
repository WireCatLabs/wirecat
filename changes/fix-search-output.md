### Changed — may break callers

- **`wcat search` returns 10 hits by default,** not 20: the skill's one search, and the right record is nearly
  always in the first five.

### Fixed

- **`wcat search … --compact` prints the hits and `# more`, not what the store lacks.** The same `# missing:
  coverage`, `# missing: found_by` and `# complete: false` lines ended every search, about a fifth of its output,
  and agents read them as a reason to search again. They still explain an empty answer, and `--json` keeps them in
  `missing` and `meta`.
- **`wcat sync` says when notes and documents still lack vectors.** It read the files CLI's answer in camelCase while
  the files CLI writes snake_case, so the files' embedding count, folder ids and unread files were lost. A run that
  leaves chunks for the next one now says so and answers a `sync.embed-more` next step.
- **The skill has a short read path.** One search with the default limit, a second only when no hit is about the
  question, and the write and owner rules in topic `proposals`.
- **`wcat commands` lists the groups;** `wcat commands <group>` lists one group's commands. Every command at once
  was about 37,000 characters. `--json` is unchanged.
- **`wcat search all --help` describes `--compact`.**
- **`search all` prints `# more` only when more records hold your words** (cli-core 3.5.0, was 3.4.1). It followed
  every search, since search by meaning always has a next neighbour. A note or document hit shows a line of its text,
  not `---` or its heading, and a compact line says a sender who is the chat's title, or a mail's subject, once.
  cli-core 3.5.0 also finds word starts from 3 letters and corrects typos beyond chat messages (store version 81).
- **`wcat --help` and `wcat help options` show wcat's own help** (cli-base 3.1.3, was 3.0.0), not the tool list.
