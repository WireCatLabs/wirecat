### Fixed

- **Fewer "database is locked" waits on a slow disk** (cli-core 3.20.4). Every store write now commits with SQLite
  `synchronous = NORMAL`, so the write-ahead log is synced at the next checkpoint, outside the write lock. Before,
  most writes synced it while holding the lock, which on a slow disk held it for seconds, and other tools sharing the
  store waited or failed. After a power cut the last few seconds of writes may be lost. The store file stays intact.
