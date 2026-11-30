### Fixed

- **The wcat skill description names the entry command.** Agents that searched before reading the skill guessed
  `wcat search "<words>"`, which fails because `search` is a group. The description now says to start with
  `wcat search all '<a few words>'`.
- **An unknown word after a command group names the group's commands and the search meant.** `wcat search MBA`
  failed with only `unknown command 'MBA'`. It now lists the commands of `search` and adds
  `wcat search all 'MBA'`, quoted for a shell and with the account group typed, also as the error's `next` step.
  The command is never run. The code, reason and exit code are unchanged.
