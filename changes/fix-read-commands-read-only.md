### Fixed

- **Every command that only reads opens the store read-only**, as `wcat search all` does. `wcat search memories`,
  `wcat memories list`, `show`, `context`, `tasks list|show|agenda`, `projects list`, `people list` and the other
  reads opened it writable. On a store an older wcat left at version 81 each of them upgraded it to version 82 and
  built six indexes first, also when sent to `wcat commands --serve`, so WireCat Desktop's search waited for it. They
  now read the store as it is; `wcat store migrate` or the next `wcat sync` builds the indexes.
- **`wcat <group> …` reads the group's accounts read-only** before the command runs.
- **On a store where no base set of stages was made yet, `wcat stages show` lists the default columns without refs**
  instead of making the set. The first change to the stages makes it.
- **Built on @wirecat/cli-core 3.6.3** (was 3.6.2). Its `tasks show|agenda`, `stats tasks show`, `templates` and
  `models consents show`, which wcat mounts, read the store read-only too.
