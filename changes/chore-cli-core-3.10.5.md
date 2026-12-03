### Added

- **wcat moves to cli-core 3.10.5, store version 88.** The shared store gets system events (version 87): wcat's
  scheduled runs record `schedule.finished` or `schedule.failed`, and an upgrade of the store records
  `store.migrated`, for the coming notifications and Desktop's activity view. Recording rules and their prompts
  (version 88) add `wcat templates create` and `wcat templates delete`. Other WireCat CLIs that use the store need
  a version that speaks 88; the first open says so and names `<cli> upgrade`.
