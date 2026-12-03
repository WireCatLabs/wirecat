### Fixed

- **The wcat skill shows an agent how to read everything about one person.** `wcat search people '<name>' --json`
  gives `person:<id>`, and `wcat context person:<id> --limit 10` lists their messages, mail, events and notes from
  every source. The `search` topic used `telegram:<name>`, which misses mail. When a person is `joined by name only`
  and the records look like two people, the agent tells the owner and never undoes the join itself.
