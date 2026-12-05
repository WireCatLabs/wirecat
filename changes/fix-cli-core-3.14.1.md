### Added

- **Bitrix24 calls are a recording rule source (`b24`).** `wcat recordings rules create` takes
  `{"tool": "b24", "profile": "<profile>"}` in `sources`, and a rule reads the calls `b24 <profile> meetings sync`
  stored, as it reads Beeline's and Asterisk's. A call with no transcript yet is sent to
  `b24 <profile> meetings transcribe`. Built on @wirecat/cli-core 3.14.1 (was 3.12.13).

### Fixed

- **The shipped `crm-note` prompt marks a doubtful number instead of stating it.** It checks each price and sum
  against the conversation and the deal, and every shipped prompt now shows the open deal's amount.
