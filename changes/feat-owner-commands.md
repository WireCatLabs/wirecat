### Added

- **`wcat owner show` tells agents who you are and what your companies do, in one read.** Your name, the text about
  you, your files and folders, and each of your own companies with its domains, your role and position, its text,
  files and folders; `next` names what to read after it. `wcat owner update --name … --text-file …` writes yours, and
  `wcat owner companies list|add|update|remove` your companies: `add` finds the company by its domain, then its exact
  name, before it makes one, and refuses free mail and a domain another organization holds. Only you write them: an
  agent's terminal asks with `--as-owner`, WireCat Desktop passes `--from-app`
  ([people](../docs/people.md#you-and-your-own-companies)).
- **cli-core 3.8.14 and cli-base 3.1.9.** The store calls behind `wcat owner` (the owner's name, the own company found
  by domain or name, website domains with the free-mail and held-domain checks) and the word `companies`. cli-core
  3.8.13 also brings its own changes.
