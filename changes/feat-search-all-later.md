### Added

- **`wcat search all --json` shows the newer records that may correct a hit, under it.** Each of the first five hits
  can carry `later`: up to 2 newer records that mention the same rare words or follow in the same chat, so a plan
  that changed shows its update. Search ranks by match, not by date, so an old booking often came first and its
  cancellation far below or not at all. On by default; `--no-later` leaves them out. `--compact` does not show them
  yet.

### Fixed

- **A note hit's excerpt goes on past a short line.** A heading such as "Note: New parking space" now shows the lines
  after it, up to about 240 characters, so the answer is in the hit.
- **Built on @wirecat/cli-core 3.7.0** (was 3.6.3).
