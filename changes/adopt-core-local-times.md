### Fixed

- **A `--compact` row prints the whole date with its year and your time zone's offset**, now that cli-core 3.9.0
  draws it (wcat moves to cli-core 3.9.0 and cli-base 3.2.0): `2025-06-03 20:15 +02:00` instead of `06-03 18:15`,
  and a day as `2025-06-03`, so an agent no longer reads `06-10` as 6 October. `--json` keeps every UTC field and the
  `<field>_local` beside it, as before.
- **A search answer with more hits says `# more: change the words`**, not `raise --limit`: a wider limit only pays
  for more of the same hits.
