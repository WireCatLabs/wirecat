### Added

- **`wcat owner organizations update --remove-domain <domain>` takes a website domain back from one of your own
  companies**, repeat it for more. A domain the company does not have is skipped. Addresses at that domain that mail
  linked to the company stay. See [people](../docs/people.md).
- **`wcat owner companies` is now `wcat owner organizations`** (`list`, `add`, `update`, `remove`), the same word as
  `wcat organizations`. The old name still works and is no longer listed, so WireCat Desktop 0.12 keeps working. A
  saved permission for `owner.companies.*` now covers only the old name: save it again as `owner.organizations.*`.

### Fixed

- **wcat moves to cli-core 3.10.0 and cli-base 3.2.2**, for `removeOrganizationDomains` and the `--remove-domain` flag.
