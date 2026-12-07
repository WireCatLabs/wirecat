### Fixed

- **wcat's schedules run again after wcat moves to another installer.** A schedule's timer named the script of the
  install that made it; when wcat moved (from nvm's npm to pnpm, say) that script was deleted and every run failed
  with `Cannot find module` while `wcat schedule list` still showed the last success. With cli-core 3.17, any wcat
  command from a global install points such a timer at the install running now. The sync timer (`wcat jobs`) now names
  pnpm's link to wcat rather than its versioned folder, which the next upgrade removes.
