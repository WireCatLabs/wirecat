### Fixed

- **A `wcat` command stops on SIGTERM or Ctrl-C.** The signal only asked the command to stop, and a search went on to
  its end; one `wcat search all` that looped ran for 11 hours and survived SIGTERM. Now wcat ends with 143 (SIGTERM)
  or 130 (Ctrl-C) at most 5 s after the signal, and a second signal ends it at once. A sync still stops at its next
  safe point after one signal.
- **A `wcat search` ends within a minute.** Past it the search fails with a `timeout` error (`command.timed-out`)
  instead of running on.
