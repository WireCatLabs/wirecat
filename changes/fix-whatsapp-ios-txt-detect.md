### Fixed

- **`wcat records import` tells an iOS WhatsApp chat `.txt` without `--format`.** Its lines start with
  `[13/4/26, 10:01:02]`, and the leading `[` made wcat read the file as JSON rows and ask for `--type`.
