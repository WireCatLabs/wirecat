### Fixed

- **The wcat skill description names the entry command.** Agents that searched before reading the skill guessed
  `wcat search "<words>"`, which fails because `search` is a group. The description now says to start with
  `wcat search all '<a few words>'`.
