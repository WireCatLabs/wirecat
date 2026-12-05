### Fixed

- **`wcat sync` embeds meeting transcripts and people.** Meetings that `zm` imported and a phone recorder's
  transcripts were found by words only until someone ran `zm meetings embeddings` for each account. Every sync now
  splits and embeds the transcripts of every meeting account, reports `meetings_embedded {chunks, left}`, and the
  `sync.embed-more` step names meetings while any are left. People get a chunk each with payments, transactions and
  tasks ([archive](../docs/archive.md)).
- **cli-core 3.14.6.** Cancelled calendar events are found, with "Cancelled." in their text; one-to-one chats are
  built for search by meaning after group chats; embedding a meeting batch no longer loses it on a timeout.
