### Fixed

- **Someone who writes to you in a Telegram, WhatsApp or MAX private chat you never answered is a stranger in
  `people list`**, as the owner ruled on 2026-11-29. Mail already worked this way. Your first reply there brings them back as
  a person, and so does a reply in another messenger, mail you wrote them, a meeting, a CRM deal, the address book, a
  small group, a task, or an alias or note you set yourself. `kind:all` and `kind:stranger` still list them. The first
  `people list` after the upgrade works out every kind again. The store moves to version 80, and tools on cli-core 3.0
  to 3.3 still open it.

### Security

- **Search by meaning no longer lets ONNX Runtime report to Microsoft** (cli-core 3.4.0, was 3.3.0). Microsoft's ONNX
  Runtime runs the meaning models once `wcat models download` placed it. Its usage telemetry is on by default: on
  Linux and macOS it kept a device id and an event queue in `~/.cache/Microsoft/DeveloperTools/.onnxruntime/` (macOS:
  `~/Library/Application Support/Microsoft/DeveloperTools/.onnxruntime/`) and sent usage events to Microsoft. wcat now
  turns it off before the runtime loads, for `search all` and every other search by meaning. A folder written before
  this release stays until you delete it. Measured before and after in
  [cli-testing](https://github.com/WireCatLabs/cli-testing/blob/main/performance/search/onnx-telemetry/README.md).
