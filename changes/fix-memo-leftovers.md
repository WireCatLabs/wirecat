### Fixed

- **Hints name the files CLI for notes folders, sources and their readers.** An error about a notes folder or a
  source reader, `context`'s line for a person with no note, and the account error for notes said `wcat folders`,
  `wcat sources` or `wcat notes`. Those commands moved to `files` in 1.0.0, so the hints now say `files folders`,
  `files sources readers` and `files notes`.
- **The skill's MCP topic opens a cited note with `show`.** wcat has no `notes show` since 1.0.0.
