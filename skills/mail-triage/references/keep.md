# mail-triage — which emails to keep (step 2)

Keep every email that carries one of these. They always become findings, even with nothing due:

- an invoice, a bill or a payment request, and a receipt or payment confirmation;
- an order confirmation, a shipping or delivery notice, a cancellation or a return;
- account or certificate data: an account id, a login name (never a password or a code), a certificate, licence or
  policy number, a contract number, an expiry or renewal date;
- a request or question to the owner, or a decision he must make;
- a date, deadline, appointment or amount due;
- a promise someone made to the owner, or the owner made (his own sent mail counts);
- a marketplace or service email saying that a person wrote to the owner or asks him to call back: a buyer's or
  seller's message on Avito, a question from a Cian (Циан) manager or client, a callback request from Yandex Go, a
  message on auto.ru, a reply or an invitation on hh.ru, and the like (step 4, marketplace messages);
- a reply in a thread where the owner has an open task (`wcat tasks list --source email:<address> --json`, match by
  the thread's `chat:email/…` or the task's `source`).

Drop only advertising, news, newsletters and pure social notifications (a like, a follow, "someone viewed your profile"). Pure listing alerts from a marketplace stay dropped too: new ads matching a saved search, price drops,
"your ad got 20 views", promotions of the platform itself. Only a message from a person, or a callback request, is
kept. A bare thank-you is dropped. When unsure, keep it.

An `excerpt_only` item is judged by its subject and first lines. When it may be an order, an invoice, a payment, a
delivery, a request from a site form or anything else above, read it whole before you keep it:
`wcat messages show '<ref>' --trimmed --json`; cite it by the item's `ref` and `fingerprint` as usual. A newsletter or
a notification with nothing for the owner is dropped unread.

