### Fixed

- **The wcat skill asks the agent to search with the owner's whole question**, typos and names kept, instead of a
  few key words. It answers from the compact lines when their text is whole and opens a record only when its line
  ends with `…`. A second search stays on `wcat search all`, since one kind (`search messages`) needs every word, and
  a `later:` line is opened before its sender is named. In a benchmark the agent with the old skill picked the wrong
  sender from a `later:` line and found nothing with `search messages`.
