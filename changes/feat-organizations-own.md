### Added

- **`wcat organizations update <organization> --own on|off` marks one of your own companies, or says it is not one.**
  A CRM's own-company flag never undoes your word. Only you say it: an agent's terminal is refused unless
  `--as-owner` gets a yes, and WireCat Desktop passes `--from-app`. `organizations list` and `show` now say `own` and
  `own_by` (`owner` or `crm`), and `own:true` lists your own companies ([people](../docs/people.md#organizations-and-projects)).
- **cli-core 3.8.12 and cli-base 3.1.8.** A CRM sync makes its users employees, and its company types customers,
  suppliers or partners, of every own company you marked, beside the ones that CRM flags; another CRM's own company
  stays that CRM's. cli-core 3.8.10 to 3.8.12 also bring their own fixes.

### Fixed

- **`wcat organizations show` finds an organization by its id in any store.** It looked among the first 500 by name, so
  in a larger store some were reported as not found.
