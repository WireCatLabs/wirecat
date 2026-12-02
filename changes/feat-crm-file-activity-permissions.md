### Security

- **`search all` honours the CRM CLIs' `files.list` and `activities.list` keys.** Set to `deny` in wcat's config file
  or on `wcat mcp serve --permission`, they leave the text of downloaded CRM files out, and find no deal by its
  activities: the meaning search stops now, and the word search stops once wcat moves to the next cli-core. An agent
  sent from a CRM CLI to wcat reads no more than its CRM profile allows; the owner at a terminal still reads
  everything ([configuration](../docs/configuration.md)).
- **`transactions.list` set to `deny` keeps wallet transactions out of `search all`**, ready for the cli-core that
  finds them.
