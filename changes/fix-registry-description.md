### Fixed

- **The MCP Registry entry fits the registry's limit.** Its description was 108 characters and the registry takes
  at most 100, so 1.1.0 reached npm but not the MCP Registry. The next release publishes it there.
