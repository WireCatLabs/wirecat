# mail-triage — what to propose (steps 4 and 5)

## 4. Propose

Prefer few, sure findings: tasks and closes first; facts, memories and links only when the email states them.

- `task` — the owner must do something, or someone promised him something. `commitment: explicit` when the email
  says it, `inferred` otherwise. A date the email gives: `"due_at":"2026-11-09T09:00:00Z"` with
  `"due_evidence":["<ref>"]`, the refs as plain strings. No `project` → the mailbox's inbox project.
- Marketplace messages (step 2) — always a `task` "Reply on <platform> to <name>" (such as "Reply on Avito to Ivan
  about the café ad"), `type: chore`, `commitment: explicit`. One per counterpart per day: several emails from the
  same person on the same platform that day are one task citing them all (up to 8), and when
  `wcat tasks list --source email:<address> --json` already shows an open task with the same `external_id` made
  today, stage none for them, or a `task_update` `detail` when the new message adds something. Set:
  - `source_url` — the conversation or listing link the email gives, http or https, copied exactly; leave it out
    when the email has none.
  - `external_id` — `<platform>:<id>` when the email shows the platform's own id, such as the Avito ad number
    (`avito:4512345678`), the Cian listing id (`cian:301234567`) or the hh.ru vacancy or response id
    (`hh:98765432`). The platform part is lower case: `avito`, `cian`, `yandex-go`, `autoru`, `hh`. Leave it out when
    the email shows no id; never make one up.
- `task_update` — on an open task: `change: close` when the owner answered or the thing is done ("you replied on
  <date>"); `due` for a new date; `detail` for new facts the task needs.
- `fact` — a decision, agreement or stated detail about a person, organization or project (`subject` or `project`).
- `memory` — a longer summary worth keeping about a person or project.
- `link` — address → person, person → organization, thread → project; only when the mail shows it.
- `invoice` — a bill the owner must pay (`direction: payable`) or one he sent (`receivable`). `counterparty` is a
  `person:` or `organization:` already linked. When the store holds none, give `counterparty_name` instead: the
  company or person the invoice names, spelled as the invoice spells it, and `counterparty_email` only when it is
  that party's own address and it sent or received the cited email. The owner's accept finds the organization or
  makes one. `currency` (ISO 4217, such as RUB), `lines` (`description` and `amount`; one line with the total is
  fine), and `number`, `issue_date`, `due_date` (`YYYY-MM-DD`) and `total` when the mail gives them.
- `payment` — money that moved: a receipt or a bank confirmation. `direction: out` when the owner paid, `in` when he
  was paid; `amount`, `currency`, `date`; `payee` or `payer` as a `person:` or `organization:`, or `payee_name` or
  `payer_name` (with an optional `_email`) as for an invoice; `reference` for the receipt number. `allocations`
  (`invoice`, `amount`) only for an invoice already stored: `wcat invoices list number:<number> --json`.
- `order` — an order confirmation. `purpose`: `personal` (for the owner himself), `business`, `client` (bought for a
  client) or `other`. `supplier_name` is the shop as the mail names it; `supplier` its `organization:` or `person:`
  when linked; `customer` (or `customer_name`) only when it is for someone else than the owner; `number`, `total`
  with `currency`, `order_date`, and `status` (`placed` by default). `source_url` is the order's page at the shop when the mail links
  it (http or https, copied exactly).
- One order is proposed once. Before an `order`, look it up: `wcat orders list number:<number> --json`. Stored →
  no `order`; an `order_update` only when the mail gives a status other than the stored one. The check of step 6
  also refuses an order already stored (`order.duplicate`) or one waiting for the owner in an earlier batch
  (`order.proposed`): drop that finding, and stage nothing for that order until it is stored.
- `order_update` — a later mail about a stored order: `status` `shipped`, `delivered` (with `date`), `cancelled` or
  `returned`, with the order's `supplier_name` and `number`. Not stored and not waiting → an `order` with the newest
  status instead.
- Account and certificate data → a `fact` (`type: fact`): the statement names what it is, the number and the expiry
  date, such as "E-signature certificate 12-345 from <issuer>, expires 2027-03-01". `subject` is the organization
  or person it belongs to when linked.

Every finding gives a one-line `reason`; only a `task` has a `title`. `wcat review findings add --help` lists each
kind's fields. A list takes `field:value` terms, never a bare word: `number:FACT-2026-00012`.

## 5. New senders, among kept emails

For every email you kept in step 2 whose item has `new_sender: true`:

- Look for them, quoted as step 3 says: `wcat search people '<display name>'`, `wcat context 'email:<address>' --trimmed`.
- Found as a person under another identity → a `link` from `contact:email/<address>` to `person:<id>`.
- Not found, a real person → a `new_contact` only if the email's text gives a better name than the sender line.
- A sender who claims a role ("your accountant", "from the bank") gets no link on that claim alone; say so in
  `reason`.

