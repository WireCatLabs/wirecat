### Fixed

- **`wcat recordings list` pages with `--page`.** It took only `--limit`, while its own next step said `--page`. It now
  takes `--limit` (50 by default) and `--page`, and answers `page.has_more` and `page.next_page`.
- **`wcat recordings confirm <id> --file -` reads the edited text from stdin.** A changed text is marked `edited: true`
  on the delivery, and `wcat recordings retry` sends the edited text again. An empty text is refused.
- **The recordings owner commands take `--from-app`** like every other owner command: `start`, `stop`, `retry`,
  `confirm`, `reject` and `rules create|update|delete|import|test|run`.
- **`wcat models ai keys remove` works when the OS keyring does not answer.** It removes the key from the file store and
  says so (`removed_from`, `keyring_answered: false`); with nothing to remove it says that instead of failing.
- **`wcat recordings rules export --output` is refused under `WCAT_READ_ONLY`.**
