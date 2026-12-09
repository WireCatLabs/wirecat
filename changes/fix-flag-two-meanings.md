### Fixed

- **`wcat doctor --deep` is no longer in help. `wcat store recover` is now the deep check of the store.** Across WireCat
  tools `--deep` takes a number, and only wcat's doctor used it as a switch. `wcat store recover` reads every page of
  the store and every search index, changes nothing, and records the check. `wcat doctor` now names it when it checked
  only the file header and schema. `wcat doctor --deep` still works for scripts and older WireCat Desktop versions.
