### Fixed

- **`wcat recordings`, `wcat notifications`, `wcat system-events` and `wcat owner` work through the `wcat` command.**
  The launcher did not know these words and looked for a separate `wcat-recordings` program, so it failed with "no
  wcat-recordings on PATH"; only `wcat-wirecat recordings …` worked. A word the launcher does not know yet now goes to
  wcat whenever no `wcat-<word>` program is installed. So a mistyped tool name (`wcat tgg`) is now wcat's
  `validation_error` (exit 2) instead of `not_found` with reason `tool.not-installed` (exit 6); WireCat's own tool
  names, such as `tg`, still get `tool.not-installed`.
- **`wcat models speech show` reaches this wcat when an older one is also installed.** The launcher started this wcat,
  which then looked itself up on PATH again and could hand the line to an older npm install, which answered "unknown
  command 'speech'". Built on @wirecat/cli-base 3.2.7 (was 3.2.5).
