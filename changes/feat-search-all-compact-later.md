### Added

- **`search all --compact` shows `later`.** Each newer record that may change a hit prints as one indented line under
  it: `  later: <ref> · <time> · <start of its text>`, cut to 120 characters (whole with `--full`). The wcat skill
  tells agents to read with `--compact`, so before this they never saw it.
- **A person named in the question brings up their private chat.** "when is the cupping at Boss Shen's shop?" now
  puts the first hits of the chat with Shen Xinyi on top, the name left out of the search there (cli-core). On a
  synthetic store, 4 questions whose fact and correction were not in the top 50 show both at rank 1 or 2.

### Fixed

- **`search all --quick` leaves out `later`.** Search while typing reads words only.
- **Built on @wirecat/cli-core 3.8.0** (was 3.7.0).
