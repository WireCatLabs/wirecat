### Fixed

- **`wcat search all` no longer takes a bot, a service account or a company for the person a question names**
  (cli-core 3.20.6). Since 3.12.4 a Telegram private chat counts for its partner, and Telegram keeps bots, its
  service notifications and Replies in private chats too, so a word such as "Telegram" could put the service
  notifications' chat on top as a person's. The person lane now reads only contacts that are people. The bots and
  services stay in the contacts: `tg contacts list kind:bot` (or `kind:service`, `kind:organization`,
  `-kind:person`) finds them.
