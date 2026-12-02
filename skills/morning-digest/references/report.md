# morning-digest — the report

Answer with **one JSON object and nothing else**: no text before or after it (one ```json fence around it is
accepted). WireCat renders it for Telegram, mail and the terminal, with the headings, emoji, dates and layout; you
write only the content. A document that breaks this shape is not delivered: the owner gets one line saying so.

```json
{
  "format": "wirecat.report/1",
  "kind": "morning-digest",
  "date": "2026-11-07",
  "summary": "Три ответа ждут вас, один платёж просрочен.",
  "sections": [
    { "kind": "today", "items": [
      { "type": "reply", "who": "Анна Котова", "topic": "аренда склада",
        "action": "ответить, подходит ли подписание в пятницу", "since": "2026-11-06T09:12:00+01:00",
        "quote": "Сможем подписать в пятницу?", "channel": "mail", "priority": "high", "refs": ["msg:…"] } ] }
  ],
  "scope": { "from": "2026-11-06T08:30:00Z", "to": "2026-11-07T08:30:00Z",
    "sources": [ { "kind": "telegram", "accounts": 2 }, { "kind": "mail", "accounts": 3 } ],
    "counts": { "chats": 31, "mail": 12, "tasks": 4, "meetings": 1 } },
  "tasks": { "overdue": 1, "today": 2, "tomorrow": 0, "new": 1, "new_since": "2026-11-06T08:31:12Z",
    "undated": 91 },
  "health": [ { "source": "MAX", "account": "Анна Котова", "reason": "sync-failed", "since": "2026-11-05T04:45:00Z",
    "stale_hours": 51, "failure": "auth.expired", "refs": [] } ],
  "internal": { "gaps": [
    { "what": "Анна Котова ждёт ответа в WhatsApp, а в подборке дня этого чата не было", "section": "owed",
      "refs": ["chat:…"] } ] }
}
```

- `date`: today, `YYYY-MM-DD` (the `backfill:` day for a past day's digest). `summary`: at most one sentence (120
  characters), or `null`.
- Every text field (`summary`, `who`, `topic`, `action`, `detail`, `quote`) is in the owner's language: the language
  of their own recent messages, Russian when unclear. Keep names of people and companies as written. Address the
  owner politely ("вы" in Russian). No Markdown in any field.
- `sections[].kind`, in this order, each only when it has items (an item goes in the first that fits):
  `today` (replies owed, questions to the owner, tasks due or overdue, serious problems), `decisions` (proposals by
  kind with a `count`, decisions someone asked for), `money` (invoices, payments due or received), `meetings` (today's,
  and yesterday's with a transcript or an open follow-up), `projects` (one item per project that moved), `mail`
  (personal mail worth a look that is not owed and not in a project). Order items by importance, the most urgent first:
  the Telegram message shows the first ones of each section and fits 4096 characters, and counts the rest; WireCat
  Desktop shows them all. `more`: how many you knew of and left out.
- Depth: a `reply` item for **every** person in `owed` (and every mail from a new sender who is a person writing to
  him, not a pitch or a list); a `projects` item for **every** project that moved, with what moved in `detail`; a
  `meeting` item for each event today and tomorrow, and for each meeting that ended with a transcript, what was
  agreed in `detail`; a `mail` item for personal mail worth a look. Leave out only what needs nothing from him.
- The agenda's `calendar` items go in `meetings` as `meeting` items with channel `meeting`; a `crm` deal or lead in
  `money` when its amount or stage matters, else in `projects`; a `drive` document in `projects` when it belongs to
  one, else leave it out. Put the agenda's `event:`, `deal:`, `lead:` or `document:` reference first in `refs`.
- `scope`, `tasks` and `health`: the JSON of the agenda's `scope:`, `tasks:` and `health:` lines, exactly as printed.
  Never count, add or drop anything in them yourself; `"health": []` when the agenda's is empty.
- One `task` item for each item of the agenda's `tasks` section, in `today`: `topic` the task in a few words, `due` its
  due time (`null` when it has none), `who` who asked, `detail` who does it when the agenda names someone,
  `priority: "high"` when it is overdue, `channel: "task"`, and `refs` the `task:` reference the agenda printed.
- `refs` also name who and what an item is about, so the owner can open them: `person:<id>` for the person in `who`
  and `project:<key>` for its project, each only when wcat printed that reference (the agenda's `watched person:<id>`
  lines, `wcat context`, `wcat search people "<name>"`, a project's key in `projects` or `projects status`). Put the
  reference of where it happened (`msg:`, `chat:`, `task:`, `proposal:`) first. Never guess an id; a lookup
  counts against the 20 calls.
- `owed` holds people only. A bot, a channel, a service chat or list mail is never a `reply`; it may be a `mail` item
  when it is worth a look.
- `items[].type` and the fields each one needs (others are optional, `null` or left out):
  `reply` who, topic, action, and since when you know when they wrote · `question` who, topic, action · `task` topic
  · `fact` topic, detail · `risk` topic, detail, action · `money` who, topic, amount · `decision` topic, action ·
  `meeting` topic, time.
- Times (`since`, `due`, `time`) are ISO 8601 with the offset, or a date. `amount`:
  `{ "value": 48000, "currency": "RUB", "direction": "out" }`. `priority`: `"high"` for what is late or serious, else
  leave it out. `channel`: `telegram`, `max`, `whatsapp`, `mail`, `meeting` or `task`. `quote`: at most one line of
  someone's words (100 characters).
- A quiet day is `"sections": []` with the `health` it has; WireCat writes the quiet-day line.
- `internal.gaps`: one entry for each thing you found by following a lead that the agenda did not show, `[]` when
  there is none. `what` is one line (160 characters) in the owner's language that names the person or topic and what
  the agenda left out, with no reference, command or agenda word; `section` is the agenda section it belonged in
  (`watch`, `owed`, `mail`, `meetings`, `calendar`, `drive`, `crm`, `tasks`, `projects`, `proposals`); `refs` are the
  references wcat printed for it. The digest never shows `internal`; once a week WireCat sends the owner the week's
  gaps as one message.
