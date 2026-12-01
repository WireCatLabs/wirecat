### Security

- **cli-base 3.1.7**, whose cross-spawn 7.1.0 is past GHSA-ghv9-86vm-4v8m (critical). The release audit installs
  the packed package with npm, where the pnpm override does not reach.
