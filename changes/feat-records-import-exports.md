### Added

- **`wcat records import` reads the exports of other apps as they are**: a LinkedIn archive (the zip or its folder),
  a Google Contacts CSV, an `.ics` calendar (a file, or a folder or zip of them) and a WhatsApp chat (`.txt` or its
  zip). The kind is told from the files' names and shape;
  `--format linkedin|google-contacts|vcard|ics|whatsapp|tables|envelope`
  names it instead. Each goes into an import account you name (`--account import:linkedin`), and `records check`
  reads it in one dry run. The receipt prints what the export held but the import left out or read differently, one
  `notice <file>:<line>: …` each (cli-core).
- **WhatsApp options**: `--me "<your name in the chat>"` makes your messages outgoing, `--date-order dmy|mdy` reads a
  chat whose dates cannot tell day from month (such a chat is refused without it, never guessed), and `--timezone`
  names the zone of its times, this computer's by default; the receipt says which. A chat comes from its file or
  zip, not stdin, so it never becomes a second thread.

### Fixed

- **Built on @wirecat/cli-core 3.8.7** (was 3.8.6).
