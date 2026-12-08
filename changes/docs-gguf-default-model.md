### Fixed

- **The docs and `wcat models download --help` name the new default search model.** They still said
  `wcat models download embeddinggemma` (about 220 MB). That got the earlier model, and the store never moved to the
  default. They now name `embeddinggemma-gpu` (334 MB plus 46-89 MB of llama.cpp) and say how a store moves to it.
