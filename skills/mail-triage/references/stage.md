# mail-triage — check, stage, acknowledge and envelope rules (steps 6 and 7)

## 6. Check, stage once, then acknowledge

Pass review's `key` as `--key`, exactly (`mail-triage:9123`, `mail-triage:9123-r1`); never build one, and leave
`key` out of the JSON. Every finding cites 1–8 emails with the exact `ref` and `fingerprint` from step 1; at most 30 findings
and 5 per sender.

A key takes one input only: once staged, a batch takes nothing more. Build the whole batch for the mailbox first and
check it with `--dry-run`, which stages nothing:

```sh
wcat review findings add '{"schema_version":1,"extractor":"mail-triage/1","findings":[{"id":"t1","kind":"task","type":"chore","title":"Send the signed lease","reason":"Ann’s email asks for it by Friday","commitment":"explicit","evidence":[{"reference":"msg:email/…","fingerprint":"<64 hex from review>"}]}]}' --key <key> --source email:<address> --dry-run --json
```

The answer's `item.valid` says whether staging would take it; `item.problems` lists every finding that would be
refused, with its `finding` id, `kind` and `message` (an unknown field names the fields that kind takes in
`details.allowed`). Fix every problem, or drop that finding, and check again. When `valid` is
true, stage the same JSON once, the same command without `--dry-run`.

An invoice, a payment and an order from one email are three findings, each citing it. Nothing worth proposing:
stage nothing. Then, and only then:

```sh
wcat messages acknowledge --holder mail-triage --cursor <cursor> --source email:<address>
```

If `review findings add` answers `duplicates`, those findings were already stored or are waiting (`duplicate_of` names
where) and were not staged; do not send them again, and do not retry the batch for them.

A refused batch stages nothing. `mail-findings.stale` means an email changed since review: read that mailbox again
from step 1. `mail-findings.key-used` means a batch with other input is already staged under this key: stage nothing
more and say so in the report. Other refusals name the finding at fault: fix or drop it, check again and stage. If it
still fails, leave the mark where it is and say so in the report.

When more mail waits past the cursor (`meta.complete` false), run step 1 again for that mailbox after acknowledging.

## 7. Envelope rules

At most 5 per run, for a sender not the owner, linked to no person, with no open task, whose every email here you
dropped in step 2 as a newsletter, promotion or notice, none asking a change:

```sh
mail <profile> rules add --sender '<email.from.address>' --do envelope --json
```

Or `--list-id '<email.list_id>'`. Only these fields, never email text, and only when they hold lowercase letters,
digits and `. _ + - @`. The profile: `mail session list --json`. Refused (exit 5): leave it. Unsure: report it.

