### Fixed

- **`wcat meetings show` shows the text a recording rule's step wrote.** A step with `output: "text"`, answered by a
  model or by your agent with `wcat recordings update`, looked like an empty summary. Each summary now carries
  `content`, also for summaries saved before (cli-core 3.15.7).
- **`wcat recordings rules run <rule> --meeting <ref>` exits 0 while a step waits for your agent.** The recording is
  listed under `waiting`, and `next` names `wcat recordings show <ref>` and
  `wcat recordings update <ref> "<rule>" <step> --file -` (cli-core 3.15.7).
