### Added

- **A recording rule's `deliver: crm` note goes on the call's own CRM record, or on one chosen among the records under
  the client's number.** cli-core 3.17.6 writes on the record the CRM bound the call to (Bitrix24 keeps it from its
  next release on). Without one it asks the CRM's CLI once a number and picks the latest open lead made by an hour
  after the call, else the one contact; otherwise it skips the place as `ambiguous` with the records found, or as
  `no CRM record`. `wcat recordings rules test <rule> --account <tool>/<profile>` shows that choice for each recording
  and writes nothing.
- **A CRM note starts with the call it is about**, such as `Заметка по звонку 7 декабря, 14:05 МСК (<manager>),
  WireCat:`, then a blank line and the note. The rule's name no longer ends the note.
