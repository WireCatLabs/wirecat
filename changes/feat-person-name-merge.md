### Added

- **One first and last name now joins people, in one source or across sources.** With cli-core's next release,
  `wcat people scan` and `wcat sync` join a Telegram contact and a mail sender of one full name, short forms read as
  full and namesakes too. A first name alone, `Саша` or `Женя`, a bot, a company and a pair you rejected or undid
  stay apart. `wcat people show` and `wcat context` mark such a person `joined by name only` and print the
  `wcat people unmerge` that undoes it; `--json` gives them as `name_merges`.
