### Fixed

- **A schedule's run ends when its command ends**, not when every process it left behind has closed its output. A run
  whose program is not there is recorded with the cause, and a new schedule whose timer cannot be turned on is not kept.
- **A crashed server whose PID went to another process no longer counts as running** (Linux), and `mcp server stop` no
  longer says `stopped: true` while the server still runs.
- **An import no longer stores letters replaced by `\uFFFD`.** Contacts, call logs, chats and calendars are read in the
  encoding the file names, and refused when it names none.
- **Two copies of one chat are merged without losing the later edit**, and the merged chat no longer counts as complete
  with history missing.
