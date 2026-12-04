### Fixed

- **WireCat Desktop shows the notice for what it runs, and quiet hours hold Desktop's notice too.** In a command
  WireCat Desktop ran, this computer's notice of an alert that also goes to Desktop was marked sent though nothing was
  shown, so Desktop did not know to show its own. It is now marked `suppressed`, and Desktop shows it. A rule's quiet
  hours now hold the `desktop` route as well: the alert is listed at once, and Desktop's notice waits until the quiet
  hours end. Built on @wirecat/cli-core 3.12.11 (was 3.12.10).
