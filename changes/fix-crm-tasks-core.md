### Fixed

- **A recording rule that sends tasks to a CRM whose tool cannot make them is refused when you save it.** 3.10.16
  said a rule sends a comment and tasks to HubSpot, Attio, Bitrix24 or amoCRM. That was wrong for tasks: only HubSpot
  and Attio took them then, and in Bitrix24 and amoCRM each task failed only when it was sent. amoCRM takes tasks
  from amo-cli 0.8.4. Bitrix24 takes comments only for now. `wcat recordings rules create`, `update` and `import` now
  ask the installed CRM tool what it takes, and refuse `tasks` (or a comment) it cannot make, with the fix: remove
  them from the rule, or install a version that takes them. Built on @wirecat/cli-core 3.12.7 (was 3.12.5), which
  also keeps a meeting's files on `meetings sync --meeting`.
