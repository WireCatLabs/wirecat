### Fixed

- **A month in a question no longer pushes the answer off the page.** With cli-core's next release, `wcat search`
  moves a hit dated inside the month or date the question names past only the hit right above it, not past up to 50.
  "The court booking in August" now finds the mail written in June about it.
- **A mail is found by the name of the person it was sent to.** `wcat search "Арсений бронь корта"` finds the mail you
  sent to Арсений, not only the mails he wrote.
