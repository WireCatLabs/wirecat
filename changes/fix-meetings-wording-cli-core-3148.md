### Fixed

- **Search by meaning starts about a second sooner with embeddinggemma.** cli-core 3.14.8 loads the model's
  tokenizer from a cache written on first use (`tokenizer.cache.v8` beside the model) instead of rebuilding it from
  its 20 MB `tokenizer.json` on every call. On a benchmark store, `wcat search all` went from about 4.3 s to 3.45 s.
- **The archive page says where a phone recorder's calls get their vectors.** They are stored as documents and
  embedded with the notes; the meetings step covers meeting accounts such as the ones `zm` imports
  ([archive](../docs/archive.md)).
