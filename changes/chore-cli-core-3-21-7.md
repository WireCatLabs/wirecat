### Fixed

- **A run that moves the shared store to a temp folder keeps wcat's own state there too.** A test run set
  `WIRECAT_STATE_DIR` to a temp folder but not `WCAT_STATE_DIR`, and its run records landed in the owner's real
  `~/.local/share/wcat/runs`. Now such a run keeps its runs, schedules and locks in `<store folder>/wcat-state`, with
  one stderr line that names `WCAT_STATE_DIR`. A store kept outside a temp folder, an explicit `WCAT_STATE_DIR` and a
  moved `HOME` are unchanged (cli-core 3.21.7).
