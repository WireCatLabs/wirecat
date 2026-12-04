### Added

- **A slow computer can give `wcat search` longer than a minute.** `--timeout 2m` on any `wcat search` command sets
  this search's limit, and `WCAT_SEARCH_TIMEOUT=2m` sets it for every search; `0` removes it. The flag wins over the
  variable, and the default stays 60 s. A search that runs out of time now says both ways in its `timeout` error.
