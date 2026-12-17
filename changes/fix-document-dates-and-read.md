### Fixed

- **A document edited after a period is found by the dates in its lines.** A Sheet of payments edited in October,
  with rows dated July to September, dropped out of `date:[2026-07-01 TO 2026-09-30]`, the window the page itself
  offers for a question about that quarter. A `date:` window of up to 400 days now also keeps a note or document edited
  after it when one of its lines holds a day inside (`2026-08-15` or `15.08.2026`, or a line under a heading with such a
  date). Its excerpt shows those lines, not the first rows, and a question that names the period ranks it as inside the
  period. An open window, `-date:` and a document edited before the window still go by the document's own date.
- **A long document hit says how to read the rest.** Under each of the page's first 5 notes and documents whose excerpt
  is only a part, `search all` draws `read: wcat show <ref>` with the full length, the pages, and how many lines are
  dated in the period. No store migration (cli-core 3.22.13, which also carries 3.22.11 and 3.22.12: `search all` no
  longer reads every document body to find a newer copy of a titled document, and `serve` runs with WireCat writes
  off after `setup` turned them off).
