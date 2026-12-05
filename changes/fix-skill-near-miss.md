### Fixed

- **The wcat skill no longer answers from a near miss.** An agent searched once, the right record was not in the
  first hits, and it answered from a record on the same topic with another year, event or person. The skill now has
  the agent check each hit against the question's person, event, date and "now", search again with names, other
  words, a `date:[… TO …]` window or `--source` when the hits only nearly fit, and say "not found" with what it
  searched rather than answer from a near record. When records disagree, the latest one that states the value wins,
  and the answer names the older value. A long text is read on through the `--page 2` its answer names, opened alone
  with `wcat show` so it keeps the whole page. The claim that the answer is nearly always in the first five hits is
  gone.
