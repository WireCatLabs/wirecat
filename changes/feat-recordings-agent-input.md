### Added

- **`wcat schedule agent recordings-agent <agent> "<prompt>" --every 15m --on-pending-recordings` writes the recording
  steps a rule leaves to your agent.** It starts only when a step waits for that agent, so a check every few minutes
  costs no model call, and the agent reads each waiting step (its prompt, its shape and the exact
  `wcat recordings update … --file -` command) as its first input. `wcat recordings status` says under `agent` how
  many steps wait and, when none is scheduled, the command that starts one.

### Fixed

- **Recording rules hand a CRM comment to the CRM's CLI on stdin**, never on its command line, where other programs
  could read it. A CRM CLI too old for that is refused when the rule is saved, and a send from an existing rule to it
  fails, both with `<tool> upgrade`: upgrade every CRM CLI a rule sends to.
- **`wcat recordings show` reports what a skipped CRM write ended in once it was sent** (`failed`, `proposed`), not
  `done`.
