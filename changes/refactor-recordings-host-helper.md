### Fixed

- **A waiting recording step longer than the scheduled agent's input is cut openly**: the input says where it was cut
  and names `wcat recordings show <ref> --json` to read it whole, where the run cut it silently before. The schedule's
  gate and input now come from cli-core's shared `recordingsAgentHooks`. Built on @wirecat/cli-core 3.12.12 (was
  3.12.11).
