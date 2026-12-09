### Added

- **wcat has its own write switch, as the other WireCat tools do.** `wcat config set writes off` stops every change
  wcat makes, for you, scripts and agents alike, and `wcat config set writes.all off` stops every WireCat tool. Only
  the owner turns one back on: at a terminal or with the switch in WireCat Desktop. An agent's run is refused with the
  reason `permission.owner-only`. A change refused by a switch now says which one is off and gives the command that
  turns it on, with the reason `permission.ceiling`. `wcat config show` lists both switches under `store_settings`, and
  `wcat doctor` shows them in its `writes` field and on a `writes` line.
