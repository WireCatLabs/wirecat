### Fixed

- **`wcat search all` no longer runs up to a minute past its deadline** (cli-core 3.20.2). Each word lane gets the
  smaller of 60 s and the time left before the command's deadline, less a second to answer. A lane with no time left
  is not read and is named in `# missing`.
