### Fixed

- **3.14.0's number for the `search all` page of 20 hits is recounted.** The page scorer missed pages where every hit
  came from one chat ([cli-testing#556](https://github.com/WireCatLabs/cli-testing/pull/556)). On the owner's
  real-data set (65 questions) the answer is on such a page for 55, against 37 on the old page of 10, not 53 against
  28. No code changed.
