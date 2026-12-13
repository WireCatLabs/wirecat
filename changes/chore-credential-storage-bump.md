### Added

- **`WIRECAT_CREDENTIAL_STORAGE` decides where wcat keeps the keys it saves, such as a model provider's key.** `file`
  keeps them in a private file only, for a computer with no keyring. `keyring` keeps them in the keyring only: a
  locked keyring is an error that asks to unlock it, and nothing is written to the file. Unset, the keyring is tried
  first with the file behind it, as before. Every WireCat CLI reads the same variable (cli-base 3.7.1, cli-core
  3.21.6).
