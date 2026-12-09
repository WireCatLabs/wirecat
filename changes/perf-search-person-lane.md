### Fixed

- **`wcat search all` finds the people of your Telegram private chats** (cli-core 3.20.5). Neither `tg import` nor a
  sync records who is in a private chat, so the search's person lane, which puts a named person's chat on top, found
  nobody in a Telegram account. A private chat with no members recorded now counts as its partner's.
- **`wcat search all` is several times faster on a large Telegram archive** (cli-core 3.20.5). The person lane's
  contacts lookup read every chat of the account for each contact, about 1.5 s for each name-like word of the
  question; it now takes 10–20 ms. The GGUF model (`embeddinggemma-gpu`) now stays loaded in the warm worker, so a
  search no longer loads it on the GPU each time (about 2.9 s). The idle worker holds about 330 MiB of GPU memory and
  820 MiB of RAM, and exits after 10 minutes without a request; `WIRECAT_EMBED_WORKER=0` turns it off. On a
  synthetic store shaped like a Telegram archive, against wcat 3.12.0: 6.0 → 1.4 s for a short question, 14.1 →
  1.9 s for a long one ([results](https://github.com/WireCatLabs/cli-testing/tree/main/performance/search/person-lane-latency)).
  The archive itself was not timed again.
