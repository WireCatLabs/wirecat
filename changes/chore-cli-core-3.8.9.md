### Added

- **cli-core 3.8.9: a message's or an event's people by e-mail, phone, page or handle.** In `wcat records import`, a
  `sender`, `recipients`, `organizer` or `attendees` cell may hold `zorvia@acme-test.org`, `Name <address>`, `+34…`,
  a profile page or `handle:<name>`: the person is matched or made by it, never by name, so a `messages.csv` needs no
  `people.csv`. `records templates show message|event --format json` now gives an envelope that imports as it is.
