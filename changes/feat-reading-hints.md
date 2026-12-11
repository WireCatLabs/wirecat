### Added

- **`wcat search all --compact` says how it read a month or a date word, and when hits are one conversation.** A
  question with "в октябре" moves hits from that month up without dropping others; `# next:` now names the window
  it used and the exact `date:[… TO …]` command for that period alone. When three or more hits come from one chat
  within a few hours, `# next:` points at `messages show` around the first one, to read them together.
- **A message a bot sent is marked `bot`** in `search all` and in `messages show` and `messages list`, and `--json`
  carries `sender_is_bot`. A bot's summary that names a person is not that person's message.
- **`wcat context` says first when there is no direct chat with the person.** The new `summary` line (also the first
  field in `--json`) says the store holds no message to or from them, or that they wrote only in groups, with the last
  group and date. A private chat shown by `messages show` or `messages list` where every message is the owner's says
  so too.
- **The wcat skill** tells the agent to read on in the chat that holds the answer to the end of the asked period, to
  pick the namesake with a direct chat, and to give every option or payment it found in a list answer, marking the
  unconfirmed ones. Kinds that were not searched for one reason share one `# missing:` line.
