### Added

- **`wcat search all --page <n>` reads the next page of the same ranked list.** A wide pass over many hits (people to
  write to, every mention of a deal) needed more than the first page, and the only advice was to change the words.
  When more hits hold the words, `# more:` under `--compact` now prints the exact command for the next page, with the
  same query and options, and `--json` gives it as the `page.next` step. `--limit` is unchanged (default 10, at most
  100).
