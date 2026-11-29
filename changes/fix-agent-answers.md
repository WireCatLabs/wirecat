### Changed — may break callers

- **A pipe gets JSON, as from every other WireCat CLI.** Without `--json`, wcat printed text when its output went
  to a pipe or a file, so an agent running it in a shell read text meant for a person. Now a terminal gets text and
  anything else gets the JSON answer, the rule every CLI on cli-core follows. A script that reads wcat's text from a
  pipe gets JSON now; `--compact` still prints one line per item.
- **`search all`, `search notes` and `search people` print their `searched:`, `not searched:` and `by words only`
  lines only to a person at a terminal.** A JSON answer already names the accounts read in `meta.accounts` and each
  source left out in `meta.issues`; the sentence why a source was not searched is now in `missing` too, so it is no
  longer lost. `search notes` names a source it could not read in `meta.issues` as well, and says
  `complete: false` then.

### Added

- **`wcat show` gives a note's or a document's text.** It showed only the title and the `files notes show` command,
  so an agent opened each note a second time. The first 2000 characters come with the reference; `--max-chars`
  asks for more, and a cut text has a `show.whole` next step that reads all of it. A document's text is marked
  `untrusted`, as its title is.
- **`wcat sync` names its pointers as next steps.** New people matches give a `people review` step and memories
  whose sources changed a `review list kind:memory_source_review` step, so a JSON answer says what the text says.

### Fixed

- **The MCP server tells an agent to open a note with `show`.** Its instructions named `notes show`, which wcat no
  longer has. The server now answers through the same function as cli-core's servers, so each next step is judged
  safe to run or not by the command it names.
