### Added

- **`wcat recordings rules` and recording prompts.** Save, check, list, change, export and import your rules for
  what WireCat makes of recorded calls and meetings: which sources and recordings, the steps with their prompt, model
  and output, where results go, and the limits (1,000,000 tokens a day per rule by default,
  `update --field tokens_per_day=<n>`). A rule that fails its check saves nothing and lists each problem with its
  fix. Prompts are `wcat templates … prompt/<name>`, five built in, with the new `templates create` and `delete`.
  Changing a rule or a prompt is the owner's alone. Running rules comes in the next releases.
