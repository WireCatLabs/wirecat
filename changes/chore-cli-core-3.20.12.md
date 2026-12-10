### Changed

- **Tracker users, code actors and WordPress authors are people, with their issues, pull requests and posts on their
  timelines** (cli-core 3.20.11 and 3.20.12). They stay off the default `people list` and out of the person results
  of `search all`.
- **A CRM sync links the user it signs in as to you** (cli-core 3.20.10), so the contacts of your own deals and leads
  stop being strangers.

### Fixed

- **`people scan` no longer merges by one full name a person known only from a tracker, code, WordPress or a documents
  account** (cli-core 3.20.12). It proposes the pair in `people review` instead, since these sources list people you
  may never have met. An email address or the source's own account still joins them, and two contacts with one name
  still merge.
- `search all` finds a tracker user you marked with an alias or a note, even one with no name (cli-core 3.20.12).
- You are never your own contact, and a Telegram person you only wrote to is no longer a stranger (cli-core 3.20.8).
- Built on @wirecat/cli-core 3.20.12 (was 3.20.6). Store version 94.
