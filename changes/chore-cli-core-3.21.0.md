### Changed — may break callers

- **`search all` names only the coverage that can change its answer** (cli-core 3.21.0). Beside hits, a `missing`
  coverage entry is given only for an account the hits come from, or one `--source` named, whose held period misses
  the period asked. On an empty answer every account that holds something is still named. `meta.accounts` still names
  every account searched.
- **A chat synced in part no longer reads as the whole account starting late** (cli-core 3.21.0). Such an account gets
  the gap `part` instead of `before`.

### Fixed

- **`search all` is faster on a big store** (cli-core 3.21.0). Counting each organization's members no longer reads
  every link, and mail found by meaning maps a hit to its email without re-reading the whole thread.
- Built on @wirecat/cli-core 3.21.0 (was 3.20.12). Store version unchanged.
