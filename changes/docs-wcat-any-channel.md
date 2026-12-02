### Added

- **`wcat search` finds a message by its chat's title, its sender's name and its date as well as its text**;
  messenger CLIs re-embed their messages on the next `conversations embed`. wcat moves to cli-core 3.10.1.

### Fixed

- **The wcat skill takes every question about the owner's data, even one that names a channel.** Its description
  and first line now say wcat answers questions about messages, mail, the calendar, calls and meetings, documents,
  notes and the CRM, even when the question names Telegram, WhatsApp, MAX, mail or the calendar, and that sending,
  syncing or changing something stays with that channel's tool. Before, it claimed only questions that named no
  single channel, so an agent asked about a Telegram chat or a meeting picked that channel's tool and never searched
  wcat.
