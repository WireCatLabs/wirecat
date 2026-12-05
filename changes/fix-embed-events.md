### Fixed

- **`wcat sync` embeds calendar events for search by meaning.** Events imported with `wcat records import` (an `.ics`
  file or a call log) were split into chunks but never got vectors, so `wcat search` found them by words only. The
  sync also said nothing was left while they had none. Each sync now embeds them as it embeds mail and memories,
  reports them under `events_embedded`, and reports `left` until every event chunk has a vector
  ([archive](../docs/archive.md)).
