### Fixed

- **A write refused because WireCat writes are off says how to turn them on.** It sent the owner to `tg setup`,
  which may not be installed. It now names the switch in WireCat Desktop, or `config set writes.all on` in another
  WireCat tool (wcat's own config has no such setting yet).
