### Fixed

- **`wcat sync` no longer holds the store's write lock in "meetings by meaning" when no meeting changed.** The step
  swept for passages of deleted meetings inside a write for every account, and for a mail or messenger account that
  read every chunk of the account under the lock: 3 to 8 s on each timer run, longer than the 5 s another process
  waits. It now looks only at meeting passages, outside the lock. The same release bounds the writes that cut mail
  attachments, the word and passage index of mail, notes, documents and events, and the passages of posts, tracker
  items and CRM activities to about 1 MB of text each, with a pause between them (cli-core 3.16.1).
