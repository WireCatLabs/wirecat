### Fixed

- **wcat holds the store's write lock for less time** (cli-core 3.20.3). Working out people's kinds after a large
  import now runs outside the lock and is saved in short writes, where one write held the lock for up to 19 s before.
  Saving one model's vectors now rewrites only that model's index rows (store version 91). `WIRECAT_LOCK_SLOW_MS`
  reports SQLite's checkpoint after a commit apart from the time under the lock. Other tools that share the store,
  such as a timed import, wait less.
