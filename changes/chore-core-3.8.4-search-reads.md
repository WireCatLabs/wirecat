### Fixed

- **`search all` runs about 130 fewer SQL statements when the question names a person, and about 60 fewer when it
  names nobody.** Each step read the index state and the named chat again; now once per search (cli-core). The hits,
  their order and their `later` records are the same.
- **An ordinary word no longer names a contact.** In "when is the coffee cupping at Boss Shen's shop?", "shop" matched
  a contact saved as "Small appliance shop" and added a hit from that chat (cli-core).
- **`wcat --help` lists hubspot under "Works with"** (cli-core).
- **Built on @wirecat/cli-core 3.8.4** (was 3.8.1).
