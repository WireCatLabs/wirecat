### Fixed

- **The wcat skill asks the agent to find the line that states the value before it answers.** The agent opens the
  record it answers from and checks that a line states the asked value for the asked person, thing, event and year.
  A value it worked out, a plan given for what happened or events given for a reason no longer count: the agent says
  no record states it and gives what the records do say. Before, "answer from a line whose text is whole and fits"
  let an agent answer from a snippet of a record about something else. The `wcat skill show search` topic carries the
  same check. To stay under the skill's length cap, two pointers moved out of the skill: `wcat doctor --json` (the `mail`
  topic still names `wcat doctor`) and `wcat <command> --help` (still in the `search` topic).
