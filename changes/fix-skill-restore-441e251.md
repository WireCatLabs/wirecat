### Fixed

- **The wcat skill is back to the text that answered most questions in the memory benchmark.** The instructions
  agents read (`SKILL.md` and `wcat skill show search`) are again those of 3.10.33. An agent starts with the owner's
  whole question, checks each hit against the question's details, searches again on a near miss and lets the latest
  record win. The not-found wording added in 3.10.34 is gone: on held-out questions the older text answered more.
