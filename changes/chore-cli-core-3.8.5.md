### Added

- **`wcat records import <folder>` imports a folder of tables in one run.** Each `.csv` or `.json` file's name gives
  its type (`people.csv`, `companies.csv`, `messages.csv`, `events.csv`), so a message's sender in `people.csv` or a
  person's company in `companies.csv` resolves in the same run. `records check <folder>` checks every file in one dry
  run. A file whose name names no table, or another kind of file, refuses the whole folder before anything is
  written, and each refusal names its file, line and column (`refused people.csv:14 email: …`) (cli-core). `--type`
  is not for a folder.
- **A JSON file that holds an array of rows is read as a table** of `--type`, its keys the template's column names
  (`wcat records import people.json --type person --account import:crm`) (cli-core).
- **Messages of any kind and meetings have tables and templates**: a LinkedIn message, a chat or an e-mail with its
  thread, sender and recipients, a meeting with its attendees. They go into an `import:<name>` account (cli-core).
- **A vCard file goes into an import's account** (`--account import:contacts`) as well as a phone's. A card's note is
  kept and found by search (cli-core).

### Fixed

- **`wcat search people <name>` finds a person a records import made.** Before, only a search by e-mail address found
  them (cli-core).
- **A JSON array given without `--type` is refused with a hint to pass it**, instead of an `envelope.invalid` error
  about the envelope. A `--type` sheet saved as `.json` is read as JSON rows, not as CSV. `--region` now also reads a
  table's phone numbers instead of being ignored.
- **A refusal of `records import`, `check` and `match` reads `refused <where>: <message> (<code>)`**, with `:` in place
  of ` · `. With `--json`, a table's refusal names its place in `meta.issues` (`people.csv:14 email`), not `/`.
- **Built on @wirecat/cli-core 3.8.5** (was 3.8.4).
