### Fixed

- **`wcat meetings passage --compact` prints the passage's lines.** It printed only the passage's metadata and
  `items: 2 — --json shows them`, though `search all`'s next step suggests exactly that command. Each line now
  prints as a row with its ref, speaker and text; the read limits and byte counts are left to `--json`.
