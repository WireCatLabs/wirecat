### Fixed

- **A question about a named person shows their mail on top, next to their chat.** `wcat search all` already put a
  named person's chat first; their mail now joins it there instead of sinking below other people's records.
- **`wcat search all` puts a hit that holds every word of the question above one that holds only some.** Each source's
  best hit still leads its lane.
- **A short record given whole shows its hidden characters again.** Search dropped a byte order mark (U+FEFF) from
  it, so the agent saw neither the character nor the `﻿` that marks it. It is shown as `﻿` again.
