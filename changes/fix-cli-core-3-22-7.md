### Fixed

- **A cold `search all` reads less and ends sooner.** Five steps no longer read rows they never keep: people on the
  page no longer list every recipient of every sent mail, a chat named in the question is counted from the scope
  index, the messages lane no longer counts hits past its page, the meetings lane checks whether any passage has a
  vector instead of counting them, and a "later" question finds its rare words through the full-text index. On a
  9.7 GB store a replay of these changes took three cold questions from 13.7-19.6 s to 10.1-16.7 s and from
  1.7-1.9 GB read to 1.0-1.3 GB, with the same output. No store migration (cli-core 3.22.7).
