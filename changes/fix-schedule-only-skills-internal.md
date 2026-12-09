### Fixed

- **The scheduled skills are no longer offered as agent skills.** `mail-triage`, `morning-digest` and `task-triage`
  are written for a run that `wcat schedule agent` starts: they assume a schedule, a mark and one wcat command per
  call. An interactive agent that picked one up on "check my mail" followed the wrong instructions. Their `SKILL.md`
  now carries `metadata.internal: true`, so the Claude Code plugin, `npx skills add` and the wirecat.dev skill index
  leave them out. `wcat skill show <name>` still prints them for a scheduled run, and `wcat skill install` installs
  only the `wcat` skill, as before. See [mail](../docs/mail.md).
