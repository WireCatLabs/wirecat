### Added

- **`wcat search all` reranks its first 50 messages when the reranker model is on disk** (cli-core 3.22.2). The mMARCO
  cross-encoder reads the question with each of the first message hits, and the merge with mail, notes and events
  keeps its order. On 19 real questions where it changed the page, an agent's answer was right by both judges in 35 of
  38 sessions with it and in 14 of 21 without
  ([cli-testing #561](https://github.com/WireCatLabs/cli-testing/pull/561)). `wcat models download mmarco` fetches the
  model (118 MB); `wcat setup` does not. While it is missing, the order stays as before and stderr says
  `messages not reranked: … — wcat models download mmarco`. `--no-rerank` keeps the old order for one search. The MCP
  server keeps the model loaded between searches.
