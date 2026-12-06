### Fixed

- **The "meetings by meaning" step of `wcat sync` no longer blocks other tools writing to the store.** It wrote a page
  of up to 100 meeting transcripts in one write and held the store's lock for 5 to 7 s. Another tool writing at the
  same time (a `gthb sync`, another step) waited at most 5 s, so it failed with "database is locked". With cli-core
  3.15.4 each transcript is written in its own short write, a few milliseconds each, with a pause after it.
