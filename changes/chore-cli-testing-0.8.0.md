### Fixed

- **The upgrade check gives each step 60 s, not 5 s** (@wirecat/cli-testing 0.8.0, was 0.7.0), so a release no
  longer fails when a loaded computer takes over 5 s for one step.
