### Added

- **`embeddinggemma-gpu` is the default search model, and `wcat doctor` shows a store's move to it.** cli-core 3.17.4
  makes EmbeddingGemma's 8-bit GGUF file the default: llama.cpp runs it on the GPU through Vulkan or Metal, and on
  the CPU where no GPU answers. It was checked on Linux, macOS arm64 and Windows. A computer that has not downloaded
  it keeps the model it has. `wcat models download embeddinggemma-gpu` (334 MB, plus 46-89 MB of llama.cpp, with
  progress lines) starts the move. The syncs embed the store again a part at a time. Search keeps reading the earlier
  model's vectors until every text has a new one, then switches and drops the old vectors. `wcat doctor` prints how
  many texts are done; `--json` gives `search_model.move` (`from`, `to`, `done`, `total`), or `null` when no move is
  under way. A model chosen with `wcat models set` never moves.
