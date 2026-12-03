### Added

- **`wcat organizations list` pages with `--limit` (500 by default, as before) and `--page`, says `has_more`, and gives
  each organization's `categories`**; `organizations show` and `context` name its `sources`, the source accounts whose
  records it joins (under a group lock, only the group's).
- **`wcat deals list person:"person:12"`** and `wcat leads list person:` keep the deals or leads that person is on, in
  any role.
