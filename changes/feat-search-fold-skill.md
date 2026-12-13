### Changed — may break callers

- **`wcat messages show <msg:ref>` shows the conversation around a message,** a list where it used to print the one
  message. Without `--before-n` or `--after-n` it gives the messages on both sides up to a pause of three hours and
  about 6,000 characters, marks the one opened `opened`, and its `next` says when the chat goes on later (the next
  and the last message's dates, and the command that opens the next). In the owner's real-data benchmark the answer
  sat 1 and 7 messages past a window of five. A caller that wants the one message alone passes `--before-n 0`; an
  email opens as before.
- **For `--json` readers of `messages show` on a chat message:** the answer is now a list, `items`, where it was one
  `item`. The message you opened is the item with `opened: true`. `next` may start with a `chat.later` step that
  opens the chat's next message. In a private chat each item has `direction`, and a bot's message has
  `sender_is_bot: true`. To keep the old single `item`, pass `--before-n 0`.

### Added

- **`wcat search all` without `--limit` lists 20 hits in rank order,** whatever chat they come from, and gives the
  owner's own messages two slots under the page when they score near it. On the owner's real-data set (65 questions)
  the answer was on such a page for 53, against 28 on the old page of 10. `--page 2` at the default limit starts
  after those 20, and `# more:` names `--limit 20`. A `--limit` the caller sets is the page, with no own slots. See
  cli-core's changelog for the thresholds.
- **The wcat skill:** a message is opened with `wcat messages show`; `from:me` finds what the owner himself wrote; a
  hit that matches the question's person, time or topic is opened before it is set aside as a near miss; and when no
  record states the asked value, the answer starts by saying so, with records that come close only after it, under
  "Similar, but not the answer", each saying how it differs. The line that blended near records into the answer is
  gone. A chat the owner names is searched again with `chat:"<its title>"`; when the store holds no such chat or record,
  the agent makes at most one title lookup in the source tool, or suggests a sync, then answers that it is not in
  the records with the date the chat list was last read, instead of reading whole chat lists by hand.

### Fixed

- **Who wrote a message is on every line of `wcat search all`, `messages show` and `messages list`:** in a private
  chat `me → <the other side>` or `<the other side> → me`, and `me` never only in a `# sender_is_me: me` header. The
  chat's title is the other side's name, so an agent read the owner's line under it as theirs.
