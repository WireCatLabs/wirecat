### Fixed

- **`wcat sync` no longer says complete when it stopped with records still to make findable by meaning.** A sync cut
  short by its time limit answers `complete: false`; the next one goes on.
