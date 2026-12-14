### Added

- **`wcat setup` downloads the search models and installs your agent's skill.** It fetches the default search model
  with the reranker that orders `search all`'s first messages (about 470 MB, plus llama.cpp on first use) and puts
  wcat's skill where your agent reads it. At a terminal it asks before each step. Without one, as when an agent runs
  it, it downloads the models with progress on stderr and installs no skill unless `--agent` names one, so it never
  waits on a question. `--model <id>` picks another search model and `--model none` skips the download; `--agent
  claude|codex|cursor|gemini|all|none` picks the skill. `wcat models download` still fetches one model on its own,
  and the "not downloaded" hints now name `wcat setup` too. The `wcat` launcher of cli-base 3.8.3 routes `setup` here.
