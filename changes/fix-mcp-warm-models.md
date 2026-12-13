### Fixed

- **`wcat mcp serve` keeps the meaning model, and the reranker when a search uses it, loaded between calls.** Where
  the warm embedding worker does not run (no `XDG_RUNTIME_DIR`, as on macOS and Windows, or
  `WIRECAT_EMBED_WORKER=0`), each `search all` loaded EmbeddingGemma again: 470–620 ms a call on a small synthetic
  store, against 100–160 ms now after the first. The model runs in a child process that closes after 10 idle
  minutes and when the server stops. The command server Desktop keeps does the same (cli-core 3.21.5).
