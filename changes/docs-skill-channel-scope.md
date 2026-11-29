### Fixed

- **The agent skill is now the first stop for any question about the owner's past, people, agreements or files that
  names no channel**: who said what, what was agreed, find the document, what do I know about someone. It starts with
  `wcat search all` and sends an agent to the channel's own tool (`tg`, `max`, `wa`, `mail`) only to send, sync or
  read a chat the owner named. The channel tools' skills now start only for requests about their own channel.
