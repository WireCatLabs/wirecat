### Fixed

- **`search all` shows the answer that comes a few messages after a hit.** In a chat the hit is often the question, and
  the answer follows a few messages later with no word of the question in it. `later` now reads the next 5 messages
  of the chat under each of the page's first 20 hits, not one message under the first 5. In a big group a reply to
  the hit stays, and the hit's sender or yours only until another post comes. A record shows once, under the
  best-ranked hit it follows. On one person's real Telegram questions (one search each) the first page held an
  answer for 67 of 80 instead of 58, with none lost; a page is about 2.5 times as many tokens. No store migration
  (cli-core 3.22.10, which also carries 3.22.9: `serve` ends at once with no session bus).
