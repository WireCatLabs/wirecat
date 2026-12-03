### Fixed

- **`wcat show` gives a long document whole in one call, and a huge one in pages.** It cut each text at 2000
  characters, so an agent opened a 9,000-character document a second time. The texts of one answer now share 10000
  characters: one document gets all of them, several split them, a short one keeps what it has and leaves the rest to
  the longer ones, and each keeps at least 500. A longer text comes in pages: the answer says `page 1 of 4`, the
  number of characters in all, and the exact command for the next page (`wcat show <ref> --page 2`), or that this is
  the last page. `--json` gives `page`, `pages`, `page_chars` and `next_page`, and a `show.page` next step.
  `--max-chars` sets each text's page size. `--compact` now prints the text too.
- **`wcat search all --compact` names who each record is from, and prints a short record whole.** A phone call
  printed as an `event`, often titled only by its number, and no event, issue, comment or note named a person, so an
  agent could not cite the source. A call is now `call` with its other side in the sender column; an event shows its
  organizer (`me` when it is the owner), an issue its assignee or creator, a comment its author, a note or document
  the `author:` of its front matter, and a mail the owner sent `to` whom. A record up to 1200 characters is printed
  whole instead of a 240-character excerpt cut again at 400.
