### Fixed

- **`wcat jobs start` says the timer runs only when it does.** After a start that failed, or when you had stopped the
  timer by hand, a second `jobs start` changed nothing and still said "wcat sync runs every 5m". Now each start turns
  the timer on, asks systemd whether it is active, and fails with systemd's message when it is not.
- **`wcat jobs stop` fails when systemd did not stop the timer.** It said the timer was gone. Its files now stay, so
  the next `jobs stop` tries again.
- **A timer sync that skips because another sync runs keeps an earlier failure.** When the files sync had failed
  first, the run ended with exit 0 and `wcat jobs status` did not show it. Now it exits 1 and the failure is recorded.
- **`wcat digest add --text` keeps your brief when the timer cannot be turned on.** The brief was saved last, so it was
  lost.
