### Fixed

- **A long meeting transcript no longer fails `wcat sync`.** The "meetings by meaning" step failed with "Transcript
  exceeds the vector text read budget" once the stored transcripts passed 4 MiB together, so every timer run exited
  1 and raised its desktop alert. cli-core 3.15.0 reads them a page at a time within that budget. A transcript over it
  on its own (over 4 MiB or 10000 lines) is left out: the sync names how many under `left_out` and in `meta.issues`,
  search still finds them by words, and the run exits 0.
