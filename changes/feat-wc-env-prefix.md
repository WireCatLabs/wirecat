### Changed — may break callers

- **wcat reads and sets the other tools' variables under their new `WC` names.** tg, max, wa, mail and files now read
  only `WCTG_*`, `WCMAX_*`, `WCWA_*`, `WCMAIL_*` and `WCFILES_*`. wcat finds their folders through
  `WCTG_STATE_DIR`, `WCMAX_STATE_DIR`, `WCWA_STATE_DIR`, `WCMAIL_CONFIG_DIR` and `WCFILES_CONFIG_DIR`, and a scheduled
  agent runs mail under `WCMAIL_READ_ONLY=1`. Rename the old names in your shell profile, scripts and cron jobs. Update
  tg, max, wa, mail and files with this release: an older copy still reads the old names, so a digest's catch-up would
  run it without its profile. Schedules saved before keep running: the catch-up and the sync health read their
  `TG_PROFILE` as `WCTG_PROFILE`, as cli-core does.
