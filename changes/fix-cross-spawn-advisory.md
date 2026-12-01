### Security

- **cross-spawn 7.1.2 instead of 7.0.6** (GHSA-ghv9-86vm-4v8m, critical). cli-base and the MCP client pin 7.0.6
  exactly, so a pnpm override lifts every copy until cli-base ships the bump.
