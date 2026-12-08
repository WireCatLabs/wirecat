### Added

- **`embeddinggemma-gpu` is the default search model, and `wcat doctor` shows a store's move to it.** With cli-core's
  new default, `wcat models download embeddinggemma-gpu` starts the move: the syncs embed the store again a part at a
  time, and search keeps reading the earlier model's vectors until every text has a new one. `wcat doctor` prints how
  many texts are done, and `--json` gives `search_model.move` (`from`, `to`, `done`, `total`), or `null` when no move
  is under way.
