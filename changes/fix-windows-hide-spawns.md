### Fixed

- **No black console window flashes on Windows during `wcat sync`.** The messenger syncs and the Files sync that
  `wcat sync` starts now start with `windowsHide`. Started from a process without a console, as WireCat Desktop
  starts wcat, each of them opened a console window for a moment. A test fails when a new start leaves `windowsHide`
  out.
