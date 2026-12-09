### Fixed

- **`wcat search all` no longer takes a bot, a service account or a company for the person a question names**
  (cli-core 3.20.6). Since 3.12.4 a Telegram private chat counts for its partner, and Telegram keeps bots and its
  service notifications in private chats too, so a word such as "Telegram" could put the service notifications' chat
  on top as a person's. The person lane now reads only contacts that are people. It knows a bot or a service by the
  marks tg writes on the chat: a sync has always written a bot's, and tg-cli 0.147.3 writes them on `tg import` too.
  A store imported with an older tg gets them at the next sync of the chat list. The bots and services stay in the
  contacts: `tg contacts list kind:bot` (or `kind:service`, `kind:organization`, `-kind:person`, tg-cli 0.147.3)
  finds them.
