### Fixed

- **The sync timer (`wcat jobs`) survives the next pnpm upgrade.** It named wcat's versioned folder inside pnpm's
  store, which the next upgrade deletes, and then every timer run failed with `Cannot find module`. It now names
  pnpm's link to wcat, and a unit written before is rewritten to the link at the next wcat command.
