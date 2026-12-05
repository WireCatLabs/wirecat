### Added

- **`wcat sync` embeds posts for search by meaning.** The posts and pages a content CLI keeps in the store (WordPress,
  LinkedIn) get their vectors in every sync, a bounded batch a run, as memories and calendar events do, and the
  answer says `posts by meaning: N chunks embedded`. `posts search` in those CLIs and `wcat search all` then find a
  post by what it means, not only by its words. See [the archive guide](../docs/archive.md).
