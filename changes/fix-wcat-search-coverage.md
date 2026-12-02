### Added

- **`wcat search all` points at the tasks that hold your words.** Tasks are not a kind it ranks, so when open tasks
  hold the words in their title or description, `next` names `wcat tasks list <words>`, which lists them. See
  [search](../docs/search.md).
- **`wcat documents show` names the organizations a document names**, matched by their whole name in all of its text,
  as `files sources mentions` matches them; the people it names were already there.
- **`wcat people link` takes `person:<uid>` and `me`.** `wcat people link telegram:<your id> me` marks you, and
  `wcat people link email:<address> person:<uid>` joins a mail address to a person. Only you mark who you are. The
  hints of `wcat context` and of `person:me` now name these commands instead of `tg <profile> contacts link`.
- **The `mail-triage` and `morning-digest` skills are under 6 KB each**, with the rest in parts that
  `wcat skill show mail-triage-keep`, `mail-triage-propose`, `mail-triage-stage`, `morning-digest-compare` and
  `morning-digest-report` print. A scheduled mail-triage run still gets the whole skill in its input.

### Fixed

- **`wcat search all --help` and the search guide say what CRM search reads.** Deals and leads are found by their
  title, company, contacts, the notes, calls, emails and tasks a CRM CLI copied onto them, and the text of downloaded
  CRM files; the help said "title only".
