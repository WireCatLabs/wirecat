### Fixed

- **`wcat sync` embeds messages imported through wcat.** A WhatsApp chat or SMS brought in with `wcat records import`
  was never split into chunks, so it had no vectors and was found by words only. Every sync now embeds them after
  the calendar events, reports `messages_embedded {chunks, left}`, and the `sync.embed-more` step names imported
  messages while any are left ([archive](../docs/archive.md)).

### Added

- **Payments, bank transactions and tasks are found by meaning.** Every `wcat sync` embeds each of them as one chunk
  of its own fields, reports `records_embedded {chunks, left}`, and `search all` finds them by meaning as well as by
  words ([archive](../docs/archive.md)).
