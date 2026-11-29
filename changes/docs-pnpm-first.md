### Fixed

- **The install steps show pnpm first**, `pnpm add -g @wirecat/wirecat`, with npm as the alternative. pnpm does not
  run wcat's install script, so the second step is now `wcat-wirecat skill install --for all`: it installs the agent
  skill, and this first start adds the `wcat` command.
