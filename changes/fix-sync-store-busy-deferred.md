### Fixed

- **A timer run of `wcat sync` no longer fails when another tool holds the store.** When a long write of another
  tool (a large `gthb sync`, for example) kept the store busy past the 5 s wait, a sync step failed as
  `command.crashed` ("this is a bug"), the unit exited 1 and systemd raised its failure alert. Such a step now
  fails as `store.busy`. In a timer run it is listed under `deferred` and in `meta.issues`, the run exits 0 and the
  next run tries again. After 6 such runs in a row, `wcat jobs status` and the notice after each command name it as
  failing until a timer run passes. A sync started by hand still fails, with `store.busy`
  ([installation](../docs/installation.md)).
