### Fixed

- **One `wcat sync` embeds the whole backlog for search by meaning.** Each step of a sync embedded at most 600
  chunks, scaled down by the model's speed: with EmbeddingGemma, the default model, a sync embedded 97 meeting chunks,
  so 1,500 took about fifteen syncs. Now every step embeds until nothing is left or the sync's time budget is spent:
  `--timeout` when given, otherwise 10 minutes from the start of the sync. Each batch is saved, so a sync stopped by
  the budget answers `left` with the next step `wcat sync`, and the next run goes on. `--no-embed` and a missing
  model work as before. Notes are embedded by the files CLI and keep its own limit per run. A long sync holds the
  sync lock longer, so a `wcat sync` started by hand during a timer run is refused with `sync.running` for up to
  about 10 minutes.
