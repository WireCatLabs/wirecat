### Fixed

- **`search all --compact` keeps 200 characters of a `later:` line, not 120.** At 120 an agent read "We'll do it on
  Sunday, May 25, at 3" and lost the "pm".
- **`search all` costs less when the question names a person**: about 60 to 80 fewer SQL statements per named
  person, same hits in the same order (cli-core).
- **Built on @wirecat/cli-core 3.8.1** (was 3.8.0).
