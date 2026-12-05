### Fixed

- **A timer run of a wcat build in a checkout or worktree leaves the systemd timer as it is.** A `wcat sync` with
  `WCAT_AUTO=1` from such a build rewrote `wcat-import.service` to start that build and enabled the timer again, and
  with a config that had the timer off it removed the timer. Now a timer run changes the timer only from the wcat the unit
  already starts or from a global install of npm, pnpm or Bun. That is the check any wcat command makes before it
  moves the timer to a new install. Any other build says on stderr that it left the timer as it is.
