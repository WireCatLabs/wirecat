### Changed — experimental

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
