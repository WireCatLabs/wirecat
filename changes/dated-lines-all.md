### Fixed

- **A question that names a period shows every row of that period.** Under a period named in words ("payments from
  July to September"), a long document's excerpt showed only the dated lines that repeated a word of the question, so a
  row worded differently (a Russian row saying «оплата» for a question saying «платежей») was left out. Now, once one
  dated line holds an asked word, the excerpt shows every line dated in the period: those holding more asked words
  first, then the rest in the record's order. When they do not all fit in 1,000 characters, the excerpt ends with how
  many are left, and the `read: wcat show <ref>` line under the hit reads them. A line dated only by the heading above
  it starts with that day. No store migration (cli-core 3.22.14, which also carries a schedule fix: timers set the
  schedule's PATH so an installer's link finds Node).
