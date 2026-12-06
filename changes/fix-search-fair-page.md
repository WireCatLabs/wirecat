### Fixed

- **`wcat search all` gives the first page to the hits that answer, not to one kind.** With cli-core CORE_VERSION:
  - Documents no longer take six of ten lines. One kind holds at most three things in a block of ten while another
    kind has a hit almost as close, so the mail or message that answers stays on page one.
  - A weak best hit of each source no longer leads the page.
  - Copies of one thing (a document under one title, mails of one thread) stand newest first inside their block of
    ten, with their dates, so the latest version is read first and the older one is still there.
  - `later` now reads mail: an older mail gets its thread's newest mail, and a document gets the newest document under
    its title, however late they came.
  - A long note found by meaning shows the passage of its best chunk instead of its first lines.
