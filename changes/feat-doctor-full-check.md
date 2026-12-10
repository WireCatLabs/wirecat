### Added

- **`wcat doctor --full-check` reads every page of the store and every search index.** It takes about 30 s for a 6 GB
  store. Without it, doctor checks only the file header and schema, and its answer then names `--full-check`. The
  option is back in help under a name that means one thing across WireCat tools. `wcat doctor --deep` still works the
  same for scripts, but stays out of help.
