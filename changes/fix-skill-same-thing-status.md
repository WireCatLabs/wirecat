### Fixed

- **The wcat skill keeps "the latest record wins" to records about the same thing.** A newer record about another
  person, event, place or year no longer replaces the answer, and a status question is answered with the current
  state first. Learned from the memory benchmark's misses, not from any one question.
- **`search all --compact` names a calendar event that ranked below a full first page** on one `also:` line under
  the last hit, when its title holds two of the asked words.
- **`wcat sync` no longer says complete when it stopped with records still to make findable by meaning.** A sync cut
  short by its time limit answers `complete: false`; the next one goes on.
