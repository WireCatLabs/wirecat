### Fixed

- **No black console windows flash on Windows when wcat runs a schedule or starts a tool.** cli-core 3.16.5 starts
  every program it runs with `windowsHide` and registers a schedule's Task Scheduler task through a hidden launcher,
  so a sync every few minutes no longer opens a console window. A task made by an older version moves to the launcher
  at its next run. cli-base 3.3.0 does the same for `wcat <tool>`.
