### Fixed

- **`people scan` no longer merges by one full name a person known only from a tracker, code, WordPress or a documents
  account** (cli-core 3.20.12). It proposes the pair for review instead, since these sources list people you may never
  have met. An e-mail address or the source's own account still joins them, and two contacts with one name still
  merge.
- `search all` finds a tracker user you marked with an alias or a note, a nameless one too (cli-core 3.20.12).
- Built on @wirecat/cli-core 3.20.12 (was 3.20.6). Store version 94; tracker users, code actors and WordPress authors
  are people (cli-core 3.20.11 and 3.20.12).
