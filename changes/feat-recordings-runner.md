### Added

- **`wcat recordings start|stop|status`, `wcat recordings rules run|test` and `wcat recordings list|show`.** Your
  recording rules now run: in the background every 15 minutes once you start it (it is off until then), or now with
  `rules run`. `rules test` shows what a rule would take, its tokens and its whole prompt, and saves nothing. `list`
  and `show` are the run log: each step's output, model, tokens and cost. The results are kept on the recording,
  where search finds them, and sent where the rule's `deliver` says: a comment and tasks on the client's contact in
  HubSpot, Attio, Bitrix24 or amoCRM, a page in Notion, or a Markdown note in a folder. `recordings retry` sends a
  failed write again; with `ask_first`, `recordings confirm` sends a proposal and `recordings reject` drops it.
- **`wcat recordings update`** writes your agent's answer for a step with `"model": "agent"`.
- **Every failure says what to do.** A limit names itself with its numbers and reset time, for example: `Rule "sales
  calls": daily token limit reached (18,000 of 19,000 tokens used today)`, then the reason, the exact
  `wcat recordings rules update … --field tokens_per_day=…` command, and how many recordings wait.
