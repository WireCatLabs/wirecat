### Added

- **wcat searches by meaning through LanceDB when the shared `vector_backend` setting says `lancedb`** (cli-core
  3.21.3). The setting lives in the shared `config.json` and is chosen with `tg <profile> config set vector_backend
  lancedb` or in WireCat Desktop; `wcat config set` does not offer it. The default stays `sqlite`, the int8 index inside
  the store, and a default install downloads nothing new. Choosing `lancedb` downloads the pinned LanceDB engine once
  (90–143 MB for the platform) and copies the vectors into `vectors.lance/` beside the store. The int8 index keeps
  answering whenever that copy is missing, behind or broken, so search never fails on it. The store version does not
  change.

### Fixed

- **A run with wcat's folders moved no longer writes into your real store** (cli-core 3.21.2). With `WCAT_STATE_DIR`, `WCAT_CACHE_DIR`
  or `WCAT_CONFIG_DIR` set but no `WIRECAT_STATE_DIR` or `MESSAGING_STORE`, wcat keeps its own store in the moved
  folder (`wirecat-store`) and says so on stderr. Set `WIRECAT_STATE_DIR` to choose the store yourself.
- **`wcat search all` reads less from disk for a question with words and a filter**: the messages words step went from
  2.3 s to about 0.5 s cold, and the links of found notes from 0.5 s to 0.03 s.
- Built on @wirecat/cli-core 3.21.3 (was 3.21.1). Store version 95, unchanged.
