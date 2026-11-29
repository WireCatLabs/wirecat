### Fixed

- **A global install runs no install script.** pnpm 10 and later answered `pnpm add -g @wirecat/wirecat` with
  "Ignored build scripts … Run pnpm approve-builds -g", and npm 12 blocks the script with a warning. The script
  only wrote the `wcat` command and, when asked, the agent skill. `wcat-wirecat skill install --for all` does both,
  as the install steps already said.

### Removed

- **`WCAT_INSTALL_AGENT`.** It asked the install script for the agent skill; `wcat skill install --for all` installs it.
