### Fixed

- **`wcat sync` no longer holds the store's write lock for seconds while it embeds.** The embed step's sweep of
  deleted messages read every chunk of the account inside one write: up to 13.8 s on a 5.5 GB store, and other
  processes gave up after their 5 s wait with "database is locked". It now reads without the lock and drops the gone
  chunks 500 at a time. Saving vectors and chunks no longer waits for the disk while it holds the lock: those writes
  hold only data the next run computes again, so they commit without syncing the WAL (a crash of the program loses
  nothing, a power loss may lose the last of them, which the next embed run redoes). Tracker, CRM, mail and calendar
  syncs that remove or move many rows, log pruning, the mail and meeting word indexes and the mention drain also
  write in short batches (cli-core 3.16.4).
