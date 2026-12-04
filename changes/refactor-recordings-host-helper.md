### Fixed

- **A waiting recording step longer than the scheduled agent's input is cut with a true note**: the input says where
  it was cut and names `wcat recordings show <ref> --json` to read it whole. Before, the run cut it with a note that
  the rest waits for the next run, which gave the same cut step again. The schedule's gate and input now come from
  cli-core's shared `recordingsAgentHooks`. Built on @wirecat/cli-core 3.12.12 (was 3.12.11).
