### Changed

- **`wcat search memories` searches as every other search does.** It held a memory only when it had every word, so a
  question such as "Where do I buy my coffee beans these days?" found none. Now it takes the query language (`OR`,
  `-word`, `"phrases"`, `word*`), ranks by bm25, finds the memories holding some words of a question, and, once
  `wcat sync` has embedded them, memories close in meaning. Each hit says `found_by`. `--exact` searches the words as
  written. `--limit` says its real cap, 200. See [memories](../docs/memories.md).

### Added

- **`wcat sync` embeds memories for search by meaning**, beside mail, bounded per run like mail.

### Fixed

- **A note's front matter no longer shows as its text** in a project's evidence context, a key document's title and
  the notes an answer reads, and the cited text a source review shows.
- **Your notes in `wcat context` show what they say, not their front matter**, in text, `--compact` and JSON alike;
  `wcat notes show` keeps the whole note.
- **`wcat search all` says when memories were searched by words only**, as it says for notes and events.
- **A query of dates alone names no lane it could not ask.** `wcat search all 'date:[2024-03-01 TO 2024-04-01}'`
  printed eight "not searched" lines for people, tags, projects, organizations, memories, posts, CRM and business
  records; they are named now only when `--only` asks for them.
