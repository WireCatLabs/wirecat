### Fixed

- **`search all` runs about 340 fewer SQL statements per search.** The notes it ranks were read one statement per
  note, three times a search; now one statement per table (cli-core). On a synthetic test store a search runs 360 to
  550 statements instead of 705 to 890, and every hit and its order are the same.
- **Built on @wirecat/cli-core 3.8.6** (was 3.8.5).
