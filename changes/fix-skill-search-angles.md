### Fixed

- **The wcat skill keeps an agent searching until it has really looked.** It told agents that one or two more
  searches usually do, and they gave up before the record that answered was found. Now each new search takes a new angle: other
  words, the person, one kind, a time window or an account. An agent stops when a record states the fact; otherwise
  after three angles, more only while a hit gives a new lead, and six searches at most. Then it says not found, with
  the closest record. Latest wins, except when the question asks about an earlier moment ("then", "before",
  "originally"). The search topic now lists bank transactions in the `business` lane and no longer teaches
  `--before-time` for searches.
