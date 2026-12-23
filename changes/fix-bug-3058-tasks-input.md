### Fixed

- **The scheduled task triage reads a message that was synced after its last run**, even when it was written before
  it. It chose messages by the time they were written, so such a message was in no run. It still reads at most three
  days back, and now says so when the last good run was earlier.
- **The task triage says what it left out**: how many messages of a chat it did not show, the command that reads them,
  and which texts are cut.
- **`wcat tasks add` refuses an unknown assignee or a wrong `--parent` before it makes the task**, and `tasks update`
  on a task from a message refuses an unknown assignee, category or project, and a due date on a closed task, before
  it changes anything. The error came after the first write, so each try left one more task or half a change.
- **`wcat messages list` on an email thread no longer skips emails of the same second** at the edge of a page. Its
  `--cursor` is an email's reference now, not a time: read the thread again from its first page if you hold an old one.
- `wcat messages show` gives a messenger message's `fingerprint`, as it does an email's, so a finding can cite it.
