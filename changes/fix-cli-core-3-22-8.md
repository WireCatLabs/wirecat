### Fixed

- **A cold `search all` reads less for words.** A question about your own messages (a `from:me` search with words) no
  longer reads the row of every candidate to keep a few: it tests `outgoing` in an index. Mail that may name a
  person in the question is checked from an index, not by reading each mail's body. On a 9.9 GB store these steps
  went from 2.4 s and 194 MB to 0.36 s and 55 MB, and from 1.2 s and 101-319 MB to 0.2-0.3 s and 56-72 MB, with the
  same output. No store migration (cli-core 3.22.8).
- **A private chat named in a question is found in Telegram, MAX and the other messengers.** `search all` looked
  for the chat a name points to in wcat's own notes only, so it never found one. It now looks in every account the
  search reads.
