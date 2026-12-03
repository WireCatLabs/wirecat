### Fixed

- **Correction to 3.10.12's note on one organization per company.** Companies merge at the end of
  `wcat records import`. A CRM tool's own sync merges them only once that tool is on cli-core 3.10.2 or later: Bitrix24
  and amoCRM are on 3.9.0 and HubSpot on 3.6.0, so their syncs do not merge yet.
