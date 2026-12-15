### Fixed

- **WireCat Desktop no longer shows wcat as a tool to sign in.** 3.15.5's manifest stated `setup` for Desktop, which
  reads it as an account's setup: its Sign in step listed wcat with "no account", and wcat's page offered a new
  profile. wcat has no accounts, so with cli-base 3.8.4 its manifest states none again. `wcat setup` itself is
  unchanged.
- **`wcat setup` names the files CLI's install when it is missing.** Notes folders belong to the files CLI, a package
  of its own, so for someone who installed only wcat the next steps now start with
  `npm install -g @wirecat/files-cli`, and the answer's `next.files` holds it.
