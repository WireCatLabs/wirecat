### Fixed

- **`schedule agent … --on-pending-recordings` opens the store as wcat does**: its gate and input now read the store
  through wcat's own opener, with wcat's client name and rules, as every other wcat command. Before, they used
  cli-core's generic opener, which differed when the store file was missing. Built on @wirecat/cli-core 3.12.13 (was
  3.12.12).
