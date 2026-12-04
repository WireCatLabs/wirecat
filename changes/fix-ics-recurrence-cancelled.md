### Fixed

- **`wcat records import calendar.ics` puts each occurrence of a repeating event on its real date.** A weekly meeting
  was one event on its first date, so "the standup on 13 January" could not be found. Each occurrence is now its own
  event, a moved occurrence sits on its new date, and search shows the series once. A series with no end runs to a
  year past the import.
- **A cancelled event in an `.ics` import is kept and marked cancelled,** no longer left out: a cancelled meeting, a
  cancelled occurrence and a removed one (EXDATE). `wcat events list` shows it with `status: cancelled`, so "was the
  Tuesday sync cancelled?" has an answer. A file imported before keeps its old single series record beside the
  occurrences; delete it to drop it. Built on @wirecat/cli-core 3.12.8 (was 3.12.7).
