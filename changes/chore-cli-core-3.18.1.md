### Fixed

- **A recording rule's `deliver: crm` picks the call's record in one fixed order and skips only when there is
  none** (cli-core 3.18.1). The first level with any record wins: open deal, open lead, contact, closed deal, closed
  lead; inside a level the call's own binding, else the newest. A number with only closed leads, once skipped as
  ambiguous, now gets the note on the newest of them. The run log names the chosen record's level and the other
  candidates, so you or your agent can send the note elsewhere.
