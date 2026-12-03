### Added

- **`wcat recordings start|stop|status`, `wcat recordings rules run|test` and `wcat recordings list|show`.** Your
  recording rules now run: in the background every 15 minutes once you start it (it is off until then), or now with
  `rules run`. `rules test` shows what a rule would take, its tokens and its whole prompt, and saves nothing. `list`
  and `show` are the run log: each step's output, model, tokens and cost. The results are kept on the recording,
  where search finds them; sending them to a CRM, Notion or a folder comes next.
- **Every failure says what to do.** A limit names itself with its numbers and reset time, for example: `Rule "sales
  calls": daily token limit reached (18,000 of 19,000 tokens used today)`, then the reason, the exact
  `wcat recordings rules update … --field tokens_per_day=…` command, and how many recordings wait.
