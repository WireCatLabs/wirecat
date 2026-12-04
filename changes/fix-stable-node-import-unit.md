### Fixed

- **The `wcat jobs` timer names Node by the stable link and stops rewriting a working unit.** When
  `~/.local/share/wirecat/node` leads to the Node that runs wcat, `wcat-import.service` names the link in `ExecStart`
  and its PATH, so `nvm uninstall` of an old version no longer breaks the timer. A unit whose `ExecStart` already runs
  the same Node and the same wcat by another path (a link the owner set by hand) is left as it is: before, every wcat
  command wrote the versioned path back. The unit gets `OnFailure=wirecat-alert@%n.service` when that template unit is
  installed. On cli-core 3.12.9.
