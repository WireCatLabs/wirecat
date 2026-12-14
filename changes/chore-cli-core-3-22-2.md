### Added

- **`wcat store info` shows when the shared store was last compacted, as `compact`.** cli-core 3.22.2 adds
  `store compact` to tg and max and lets their `serve` compact the store weekly at night; wcat only reports it. No
  store migration.

### Fixed

- **A wcat schedule survives a Node or package-manager upgrade.** Its systemd unit named the versioned Node and package
  folders, which the next upgrade removes, so the unit failed before wcat ran. It now starts the installer's program
  link on PATH where one leads to the Node running now (cli-core 3.22.2).
