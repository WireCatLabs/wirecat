### Fixed

- **Every search by meaning asks the int8 vector index first, then rescores by the full vectors.** Memories, calendar
  events, records, document pictures, meeting transcripts, and notes and messages under a filter that keeps more than
  4,096 vectors now use the index that messages, mail and notes already used, instead of reading every full vector.
  Until a model's index is full, each search scans as before. No store migration (cli-core 3.22.3).
