### Added

- **A long `wcat` call over MCP answers a client that supports tasks with a task**; other clients get today's answer
  (cli-core 3.16.0).

### Fixed

- **`wcat meetings review` shows the text a recording rule's step wrote.** A step with `output: "text"` (a CRM note,
  say) looked like an empty summary there. The summary now carries `content`, as `wcat meetings show` does
  (cli-core 3.16.0).
- **`wcat search` shows a long record's best matching line in context**, and names an event that ranked just below the
  page on one `also:` line (cli-core 3.16.0).
- **`wcat sync` stops scanning for messages without vectors at its deadline**, instead of finishing the scan first
  (cli-core 3.16.0).
