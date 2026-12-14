### Fixed

- **A cold `wcat search all` reads far less to rank your own messages.** The lane of your own messages finds them
  through the chat and `outgoing` index instead of every message row, and ranks them through the int8 index among
  their own chunks, reading only the best candidates' full vectors instead of every own message's. No store migration
  (cli-core 3.22.5).
