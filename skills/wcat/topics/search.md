# wcat — Searching in depth: angles, reading, answers, fields and sources

One command's options: `wcat <command> --help`, or its contract by path: `wcat commands search notes --json`.
`wcat guide` lists scenarios, command sequences for common tasks (`wcat guide person-brief --json`).
`wcat skill show` prints the installed binary's instructions; `wcat skill install` refreshes copies.

## Search strategy: angles, and when to stop

**Search again when no hit is about the question or the hits answer only part of it,** or when they only nearly
fit: the same topic with another person, event or year is not the answer. Each new search takes a new angle, one
that changes what the search can match:

| Angle | How |
|---|---|
| Other words | a synonym, the sender's term, a name or title alone, the missing part alone, the other language |
| The person | `wcat search people '<name>' --json`, then `wcat context person:<id> --limit 10`; or `from:<name>` |
| One kind | `--only mail` (`messages`, `meetings`, `events`, `business`, `notes`, `tasks`), or the kind's search |
| A time window | `date:[2026-08-01 TO 2026-08-31]` or `date>=2026-08-01`; none when the date may be wrong |
| An account | `--source email`, `--source telegram:1`, `--source group:<name>` |

Not a new angle: a higher `--limit` (further down the same order) or the same words reordered. When other kinds
crowd the hits out, `--only <kind>` is the better look. Reading does not count as an angle: `wcat show <ref>` and
its next page, a `later:` line, the messages around a hit, a meeting passage.

**When to stop.** At once, when a record states the asked fact for the asked person, event and date and no `later:`
line changes it. Otherwise after three angles; go on only while a hit gives a new lead (a name, a title, a date, a
chat), six searches at most. Angles that return the same near records mean the record is likely not there. Before
"not found", read the `# missing: coverage:` line: it gives the period each account holds.

**Kind-specific searches.** `wcat search mail|messages|notes` needs every word in one record, so give it key
words, not the whole question. Meeting transcripts: `wcat search meetings '<words>' --source <provider>:<account>`
(the account from a hit or from `missing`); give the words a speaker would say, `from:"Name"` for who said it,
`--since-time` and `--until-time` for a period. Events and calls: `wcat events list 'starts_at:[2026-11-02 TO 2026-11-07}'`.
Memories the owner kept: `wcat search memories '<words>'`. A paraphrase can miss even with search by meaning.

## Answer from what the records state

**Answer from records that state the facts your answer rests on** for the person, event and date the question
names. Several records may each state a part, and a judgement (free or not, a clash, a count) may be worked out from
what they state. A record on the same topic that states the fact for another person, another occasion (the new time
of a moved event when the owner asked for the original one) or another kind of event (a message when a call was
asked) does not count. When, after searching again, no record states it, answer "not found", then name the closest
record, if any, by its reference and how it differs; do not answer from a near record. A record that states the
asked fact is the answer, even when near records surround it.

**When records disagree or a value may have changed** (a price, a time, a plan), the latest record that states the
value wins. Answer with it and name the older value in a few words. A question about an earlier moment ("then",
"before", "at first", "originally") asks for the value at that moment: answer it, and name a later change.

## Accounts, fields and references

**Honor account scope.** A read names accounts with `--source`: `telegram:1`, `email:work`, a provider, a kind or
`group:<name>`. A write names the one account it acts as with `--account telegram:1`. Reuse the owner's selected
account; if wcat refuses an ambiguous selection and lists candidates, ask which one. Cross-account reads state their
coverage in `meta.accounts`. A group word first (`wcat <group> search all …`) reads only that group's accounts;
`all` is every account; bare `--source personal` is the owner's own messenger accounts, not a group.
`wcat groups list` shows which accounts each group holds.

**A client, a person or a deal.** Resolve one ref: `wcat search people <name>`, `wcat organizations list`,
`wcat deals list`. Read its context: `wcat context person:<id>`, `wcat organizations context <ref>`,
`wcat deals context <ref> --brief`. Follow only the relationships the question needs
(`wcat relationships list kind:reports-to to:<ref>`), then search for evidence with `wcat search all '<words>'`.
Cite the refs and name each gap in `coverage`. `reported` is a CRM's word only: say so. Never guess a gap.

**`content:` narrows a search to the text of files, `filename:` to their names.** Whether a plain word
also reads file text and voice transcripts depends on the version.

**Every answer is `item` (one thing) or `items` with `page` (a list), plus `meta`.** Pass a reference back
unchanged. `--json=ref,excerpt` keeps those fields and refuses one the search does not have; it reduces output, not
the work scanned. `missing` says what was not searched and why. A list narrows by field:value terms after its
arguments, not by flags: `wcat facts list kind:decision status:proposed`; its `--help` names the fields.

```sh
wcat search people <name> --json                 # who: person:<id> for --contact, across every account
wcat context person:<id> --limit 10 --json       # one person, every source: messages, mail, events, notes, tasks
wcat projects context <key> --json               # one project: key documents first
wcat projects status <key> --compact             # whose move, open asks, money; next names the chats to read
wcat search all '<words>' --project <key> --json # everything, the project's key documents first
wcat search all '<words>' --only meetings --json  # every meeting account; next opens each transcript hit
wcat search messages 'content:invoice' --json    # inside files
wcat search mail '<words>' --source email:<name> --json # add NOT mailbox:bulk when newsletters crowd it
wcat show msg:<ref> note:<id>                    # what any reference is, with its text and the wcat command that opens it
wcat messages show msg:<ref> --before-n 5 --after-n 5 # a message with the stored messages around it
wcat messages list chat:<ref> 'date>=7d'        # a chat's or email thread's stored messages, oldest first
wcat projects evidence <project> --source all --compact # the evidence as rows, every reference kept
wcat events list --compact                       # events and calls, newest first; event_type:call for calls only
```

**Business data is a lane of `search all`** (`--only business`): invoices, payments, orders, contracts,
subscriptions, products, wallets and bank transactions, found by the words of their numbers and names, so a query
with an operator (`inv?ice`, `-budget`, `budg*`) leaves them out with a reason in `meta.issues`. A hit an import made
names its source's provider and account. `wcat transactions list` filters transactions by field. Deals and leads are
their own lane. When the owner denies `business.list` to the MCP server, the lane is left out and `meta.issues` says
so; `--only business` is then refused.

`wcat show <ref>` tells what any reference is and the wcat command that opens it, and gives the text of a message,
email, note, document or tracker item: up to 10000 characters, shared by the texts of one call, so open a long text
alone. A longer text says `page 1 of N` and the `wcat show <ref> --page 2` that reads the next: read on until you
reach the value. A bare number is refused with the reference it may mean. Only a reference shown `unavailable` (not
stored) names its source CLI, to fetch it. Read with `--compact`: one line per item, every reference kept, paging
and next steps as `#` lines; `--json` when you need the fields.

`wcat projects status` and `wcat projects evidence` take `--before-time <ISO time>` (MCP `before_time`) to repeat
an exact exclusive end time; keep it on continuation. `wcat context --before-time` pages back through the history
before that time.

**Before reporting a bug, compare `wcat --version` with `npm view @wirecat/wirecat version`.** An
older install may lack the fix.

**When something seems missing or broken, run `wcat doctor --json` first.** It reads this computer only and
lists each problem with the command that fixes it. A sync failure with reason `mail.throttled` means Gmail is
limiting the account: wait an hour or more, do not retry in a loop.

## Sources the owner hands you

Pasted text, a call's notes: `printf '%s' '<text>' | files sources add - --title '<title>' --subject <ref> --json`. It
answers a `document:<id>` you can cite; your subjects wait for the owner. A file or a public page the owner
names: `files sources add <path|url>` (over MCP, text only). Only the owner removes a source. `wcat documents show <ref>` gives its text and the people
and organizations it names. `files sources suggest <ref> --json`
has the reader the owner chose propose facts, each quote checked against the text, as a batch only the owner
confirms; never pass `--provider` or `--model`, and never run `sources readers set` or `models keys`.
