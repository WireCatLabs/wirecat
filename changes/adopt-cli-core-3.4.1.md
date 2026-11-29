### Fixed

- **A message hit no longer carries `ingested`** (cli-core 3.4.1, was 3.4.0). 3.4.0 added it for mail the server found
  but the store lacks. `found_in: "server"` alone says that now, for mail and messengers alike, and wcat reads only
  the store, so its hits never have it. `search all` hits name `found_in` too.
