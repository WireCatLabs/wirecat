### Fixed

- **`wcat sync` no longer fails part way with "run wcat sync again" on a fresh store.** The notes step runs
  `files sync`, which stopped at its own 30 s default limit whatever `--timeout` wcat sync was given, so a slow first
  sync failed on a busy computer. wcat sync now gives files sync the time it has left, and a day when wcat sync has no limit; stopping wcat sync still stops it.
