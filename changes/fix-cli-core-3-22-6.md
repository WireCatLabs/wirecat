### Fixed

- **The LanceDB vector backend reads less and keeps one version of its folder.** With `vector_backend lancedb`, a
  search checks 20 full vectors per candidate instead of 100 (a cold `search all` replay read 512 MB instead of
  788 MB), no search by meaning asks about a kind and account that hold no vectors, and upkeep removes the versions a
  compaction replaced: an existing folder shrinks on its next upkeep. No store migration (cli-core 3.22.6).
