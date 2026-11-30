### Added

- **`wcat search all` says which period each messenger and mail account holds, and how to fill a gap.** When the
  query names a period (`date:`, or in words: "in March 2024") or nothing is found, `missing` has one
  `{ field: "coverage", why }` entry per account read, and the terminal prints the same lines. A gap names the sync
  that fills it in the account's own tool, such as `mail personal sync --query 'invoice date:[2024-03-01 TO 2024-04-01}'`
  or `tg <profile> messages sync --all --since-time 2024-03-01`. The wcat skill tells agents to read these lines
  before answering "nothing there", and to run the sync only after the owner agrees. From cli-core's
  `periodGaps` and `heldPeriodLines`.
