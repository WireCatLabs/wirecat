### Added

- **`wcat models speech show|set|unset`: one transcription setting for every tool.** `set local` keeps recordings on
  this computer; `set openai [--model <model>] [--base-url <url>]` sends them to OpenAI or a service that works like
  it. Beeline, Zoom, Asterisk and Bitrix24 follow it once they are on this cli-core; a profile's own
  `transcribe_engine`, `transcribe_model` or `transcribe_url` still wins. Only you can change it.
- **`wcat models ai keys set|remove <address>`** stores or removes the key for one address, typed at a hidden prompt
  or piped on stdin, without choosing an AI model. A transcription failure for a missing or refused key names this
  command.
