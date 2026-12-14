### Fixed

- **The `wcat jobs start` timer survives a Node or package-manager upgrade** (cli-core 3.22.2). Its unit named the
  versioned Node and package folders (`mise/installs/node/24.24.0/…`), which the next upgrade removes. It now starts
  the installer's own `wcat-wirecat` link on PATH where that link finds the Node running now, else Node and the script
  through mise's major-version link (`installs/node/24`). A unit already naming a versioned folder is rewritten at the
  next command. Under mise, global npm packages live inside each Node version, so after a Node upgrade reinstall the
  WireCat CLIs; the timer then follows without a further command.
- **The timer keeps `WIRECAT_CREDENTIAL_STORAGE`.** Set at `wcat jobs start`, it is saved with the timer and written
  into the unit, so a keyring-only computer's timer does not fall back to the file.
