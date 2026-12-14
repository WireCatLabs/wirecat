### Added

- **`wcat search all` reranks its first 50 messages when the reranker model is on disk.** The mMARCO cross-encoder
  reads the question with each of the first message hits, and the merge with mail, notes and events keeps its order.
  On 19 real questions where it changed the page, an agent's answer was right by both judges in 35 of 38 sessions
  with it and in 14 of 21 without ([cli-testing #561](https://github.com/WireCatLabs/cli-testing/pull/561)). It adds
  about 0.2-0.3 s to a search (about 0.45 s with two at once): the model loads and scores while the other sources
  are searched.
  `wcat models download embeddinggemma-gpu` (or any search model) now also fetches it (`mmarco`, 136 MB);
  `wcat models download mmarco` fetches it alone. While it is missing, the order stays as before and stderr says
  `messages not reranked: … — wcat models download mmarco`. `--no-rerank` keeps the old order for one search. The MCP
  server keeps the model loaded between searches (cli-core 3.22.4, cli-base 3.8.2).
