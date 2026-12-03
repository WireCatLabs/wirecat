### Added

- **One company seen in several sources is one organization.** After a CRM sync or `wcat records import`, organizations
  with the same website or company mail domain, tax id or registration number merge, and so do ones with the same name
  and a shared person or phone. A shared name alone waits in `wcat review kind:organization_merge`. Every merge is
  listed with its reason in `wcat organizations show`, and `wcat organizations unmerge` takes it back exactly; the
  owner merges by hand with `wcat organizations merge`.
- **`wcat organizations list` and `show` give each organization's domains and tax ids, its people and its open deals.**
- **`wcat search people` finds people by their company or position**, and shows where each works.
- wcat moves to cli-core 3.10.3.
