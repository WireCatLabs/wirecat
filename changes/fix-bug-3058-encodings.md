### Fixed

- **`wcat records import` no longer stores broken letters.** It read every file as UTF-8, so "José" from a bank's
  Windows-1252 statement was saved with a replacement mark and the import said it was complete. It now reads UTF-8,
  UTF-16 and the encoding an OFX or XML file names, inside a zip too. A file in another encoding that it does not name
  is refused (`file.encoding-unknown`): save it as UTF-8 and import it again.
- `wcat owner update --text-file` and `wcat digest brief edit --file` refuse such a file the same way.
