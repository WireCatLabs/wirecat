### Fixed

- **`wcat-wirecat --version` adds the `wcat` command.** Built with cli-base 3.0.0, whose bundle loader starts the tool
  after it prints the version, so the first start that `upgrade` and Desktop run after an install leaves `wcat` in
  place. The installation page no longer says `--version` alone does not count. Uses `@wirecat/cli-core` 3.3.0.
