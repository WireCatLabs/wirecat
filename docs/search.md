# Search

Find what was said about anything, wherever it was said: in a note, an email, a chat or a meeting. Your agent
searches everything on your computer at once, quotes the matching text and shows where each result came from, so you
can open the original and check it.

A search reads only what is stored. A chat that was never downloaded, or a meeting that was never saved, is not
there, so an empty answer does not prove that something never happened. The answer says what it could not search.

**On this page:**

1. Ask your agent
2. Choose where to search
3. Search words
4. Narrow down your notes
5. Search mail
6. Search stored meetings
7. Gather a project's meeting context
8. Search by meaning
9. Search harder
10. What a result shows
11. Give your agent the sources
12. Meeting reader scope

## Ask your agent

```text prompt
Use wcat CLI to find what was agreed about the Harbour budget, in my notes, mail and messages.
Quote the matching text, show the source of each result and tell me what you could not search.
```

Your agent picks the search, reads the matching text and shows you the sources. You can check each
one with `wcat show <ref>`, which gives the stored text of a message, email, note or document, or in the original
app. `wcat messages show <ref>` gives a message with the conversation around it, up to a pause of three hours and
about 6,000 characters, and says when the chat goes on later; `--before-n 5 --after-n 5` takes a fixed count instead.
`wcat messages list <chat>` reads a whole chat. In a private chat each line says who wrote to whom: `me → Ann` or
`Ann → me`.

## Choose where to search

| Where it is | Command |
|---|---|
| You do not know | `wcat search all 'budget'` |
| Your notes and files | `wcat search notes 'budget'` |
| Your email | `wcat search mail 'budget'` |
| Telegram or MAX messages | `wcat search messages 'budget'` |
| Stored meeting transcripts and summaries | `wcat search meetings 'budget' --source zoom:work` |
| A person, by name, username or alias | `wcat search people kai` |
| Invoices, contracts, products and other business data | `wcat search all 'budget' --only business` |

`search all` looks in messages, mail, notes, calendar events, CRM deals and leads,
[business data](./business.md#find-it-again) and meetings together. Deals and leads are
found by the words of their title, company and contacts, by the notes, calls, emails and tasks a CRM CLI copied onto
them (with its `activities` setting on), and by the text of the CRM files it downloaded; once the CRM CLI's
`sync` or `wcat sync` built their vectors, by the meaning of those activities too. The CRM's own custom fields are not
searched. `--only crm` searches them alone. Your tasks are found by the words of their title, key and description,
and payments, bank transactions, tasks, people and meeting transcripts by meaning too once `wcat sync` embedded them.
One `wcat sync` embeds every kind any WireCat CLI stored, the messages of tg, max, slk and wa included, until its time
budget; its answer's `remaining` counts the chunks still without a vector, and 0 means every record is found by
meaning;
`--only tasks` searches tasks
alone. When open tasks hold the words, `next` also names `wcat tasks list <words>`, which lists them. When wcat's
[`permissions`](configuration.md#permissions) deny `deals` or `leads`, `search all` leaves them out and says so.
A question about who someone is or how things relate reads better from `wcat context person:<id>`,
`wcat organizations context` or `wcat relationships list` first; search for the evidence after. Events come from every calendar
gcal stored; the answer names each calendar it read, and `--only events` searches them alone. An event's title,
description and place are written by whoever sent the invitation, and `--json` names those fields in the hit's
`untrusted`. `wcat events show <ref>` opens an `event:` reference, and `wcat events list` lists the events of
every calendar account, phone calls included.

Meetings come from every stored meeting account, through each account's search index; in a group, from the group's
meeting accounts only. A meeting gives at most 3 hits. A transcript hit has `cue_ref`, and the answer's `next` names
the `wcat meetings passage` command that opens it. Search all never builds the index: when `missing` names an
account, `next` gives `wcat search meetings <query> --source <provider>:<account>`, which builds it.
`--source zoom:work,notes` reads only the accounts it names; a kind it names none of is left out.
`--only meetings,crm` reads only those kinds. When your permissions set `search.meetings` or `meetings.passage` to
`deny` or `ask`, search all leaves meetings out and says so in `missing`.

It does not search people, memories, projects or tasks; use `wcat search people`, `wcat context`, `wcat search
memories` and `wcat tasks list` for those.
When you know where something is, its own search is better, because it understands more search
words.

## Search words

A search finds results that contain **every** word you type, including other forms of the word
(`meeting` also finds `meetings`).

| To find | Type |
|---|---|
| All of these words | `budget venue` |
| An exact phrase | `"budget review"` |
| One word or another | `budget OR invoice` |
| Without a word | `budget NOT cancelled` |
| With a tag | `tag:follow-up` |
| On a day, or from a day on | `date:2026-10-08`, `date:[2026-09-01 TO *]` |
| From or to someone (mail and messages) | `from:kai`, `to:kai@example.com` |
| In the subject or a mail folder (mail) | `subject:invoice`, `mailbox:important` |
| Inside an attached file (messages and mail) | `content:invoice`, `filename:*.pdf` |

`content:` narrows a search to the text of files and `filename:` to their names:
`wcat search messages 'content:invoice'`. A file's text is there once tg or max has read it
(`tg personal attachments extract`) or an agent has written it.

Put the search in single quotes so the terminal passes it to wcat as it is:
`wcat search notes '"budget review" NOT cancelled'`. `--exact` matches words only as written.

## Narrow down your notes

```sh
wcat search notes 'budget' --filter 'tag:work'          # only notes with a tag
wcat search notes 'budget' --source notes:2              # only one folder, by the id a hit shows
wcat search notes 'budget source:internal'               # only notes you wrote in wcat
wcat search notes 'budget' --filter 'date:2026-10-08'    # and a second condition
```

`source:file` shows only notes from files. The query field `source:` is the note's own source; the `--source`
option is different: it chooses which folders are read. Results come 20 at a time; when there are more, `--page 2`
shows the next page, and the answer's `page.next_page` says which page that is.

A field in the query works like `--filter`: `wcat search notes 'budget tag:work'` finds by meaning only notes tagged
`work`. Only the words are searched by meaning, so `wcat search notes 'date:today'` lists just today's notes, newest
first. For a Google Drive document, `date:` and the date a result shows are its last edit on Drive. For a note file
they are its front matter `date` (a bare day is midnight where you are), else the file's modification time; the next
`wcat sync` dates a note imported before this.

## Search mail

```sh
wcat search mail 'from:kai subject:invoice'
wcat search mail 'mailbox:important budget'
wcat search mail 'budget' --source email:you@example.com
```

`mailbox:` finds a mail folder or a Gmail label, such as `inbox`, `important` or `starred`. Without
`--source`, wcat searches every mailbox; `--source email:a@example.com,email:b@example.com` searches those two. Mail
synced by `mail` keeps text and headers only, so it has no attachment text.

## Search stored meetings

Once `zm` has saved your Zoom meetings in the local store, wcat can find matching transcript passages,
meeting titles, summaries and chat text there, offline. It does not contact Zoom or send text to a model.
Use your stored account name in place of `zoom:work`. `--source zoom` also works when the store has
exactly one Zoom account; an ambiguous selection lists the accounts to choose from:

```sh
wcat search meetings 'budget' --source zoom:work --project HRB --since-time 2026-10-01 --limit 10 --json
wcat meetings passage 'meeting:1/42/3/0' --source zoom:work --before-n 2 --after-n 2 --json
```

Copy a hit's `ref` into the passage command. A transcript hit has a cue reference such as
`meeting:1/42/3/0`, its parent meeting reference and `offset_ms`. A title, summary or chat hit points
to the meeting; passage reading requires a transcript cue. The passage includes nearby cues, speaker
labels, revision and fingerprints so an agent can cite exactly what it read. Preserve a null speaker
as unknown; a label alone does not establish a person's identity.

`--project` accepts a project key, name or recorded alias and selects confirmed meeting links.
The MCP `search_meetings` tool also accepts `tag` and `topic` with existing labels and their aliases.
A project word in a transcript does
not link the meeting to that project. To discover unlinked meetings, search the project's different
names separately without `--project`, then review the matches. MCP `identity_id` and `person_id`
select meetings with observed participants; they do not restrict results to that person's speech.

Meeting search uses its own word query and flags; the mail/message query fields above do not apply.
Use `wcat search meetings --help` for date and project options; MCP also has event and series selectors.
JSON answers have the standard
`items`, `page`, `next` and `meta.accounts`; use the returned cursor with the same account and filters.
The `missing` field reports unknown archive completeness. Even when indexing is ready, an empty search
cannot prove that no meeting discussed the subject. If passages changed during indexing, rerun the
search as its next step suggests. A transcript that is not stored yet must first be saved with `zm`.

Next, [turn cited meeting passages into findings for review](recipes.md#review-a-meetings-decisions-and-follow-ups).

## Gather a project's meeting context

When preparing for a project discussion, gather its different names across your selected accounts.
This finds transcript cues even before a meeting has been linked to the project. Ask your agent:

```text prompt
Use wcat CLI to gather Harbour project evidence from my work meeting account and Telegram.
Search the last 60 days using the project's recorded aliases. Show cited passages, separate
reported facts from suggested follow-ups, and tell me which sources or transcripts are missing.
Do not confirm findings or create tasks.
```

For direct command use, replace the project key and account names with yours:

```sh
wcat projects evidence HRB --source zoom:work,telegram:1 --since-time 60d --json
```

To compare runs over the same time window, set an exact exclusive end with `--before-time`:

```sh
wcat projects evidence HRB --source zoom:work,telegram:1 --since-time 60d --before-time 2026-10-01T12:00:00Z --json
```

Days back are counted from that timestamp. An explicit `--since-time` start date also keeps this end;
the start is included and the end is excluded. Use a real timestamp with `Z` or a UTC offset, not a date
alone. Text output prints the exact cutoff. Keep `--before-time` and the other options unchanged when using
`--cursor`. A fixed window does not freeze source contents, registered aliases or account selection:
later imports, edits or deletions can still change the evidence.

Each name or alias is a separate search: every word of it must appear in one text, in any order, as whole
words; hits are joined. Every message of a chat confirmed as the project's is read too when `--source` holds
its account. Those items are labelled `linked-chat`: they name nothing, they belong to the chat. One run takes at
most a share of the item limit from each linked chat (50 for one chat at the default 100, 20 from four chats up);
a chat with more is listed as capped and `--cursor` reads the rest. A linked chat
outside `--source` is listed as not read. People confirmed as members of the project (`wcat relationships add
person:<id> project:<id>`) are read the same way as `--contact person:<id>` below, without being named, but without
their aliases; a person you also pass with `--contact` is read once. At most 16 lanes run in all, so when members do
not fit, the rest are listed as not read (`member-limit`), in a fixed order. `--contact person:<id>` reads every message and mail that person's
stored identities wrote in `--source`, labelled `sender` (matched by who wrote it, not by words), and searches
the aliases you gave them; their messenger display name is not searched, since texts rarely spell it out. A
literal `--contact "<name>"` is searched as words. A meeting hit retains its
exact cue reference and uses the meeting start date, so an old meeting imported today stays old.
Read a relevant cue and its neighbours with `wcat meetings passage` before drawing conclusions.
Gathering does not create project links, establish attendees or save extracted facts and tasks.

To see who is involved, read `people` in the `--json` result (text output prints one "people who wrote these" line):
who wrote this run's messages and emails, counted from the stored contacts, never by matching names in the text. A
person's identities in several messengers and mail count as one entry when they are linked ([link a person's accounts](people.md#link-a-persons-accounts));
an identity linked to no one is its own entry. Your own messages are left out. Each run counts only its own new items,
so add the counts up across `--cursor` runs.

A document hit includes short paragraphs around the first paragraph naming a searched word. They
help locate the passage; they do not establish that a conclusion is supported. If `oversized` lists
a document, gathering did not read its text: open its returned reference with `wcat show` when
needed. Keep the unread source in the result rather than calling that evidence absent.

If `units` reports a pending meeting index, run `wcat search meetings` for the same account through
the [meeting search workflow](#search-stored-meetings), then gather again. Mail/document catch-up
does not index transcript cues. Missing transcripts must first be archived by their meeting tool;
finished pagination still leaves archive completeness unknown.

Use a returned checkpoint with the same options and `--cursor` to continue a bounded run. Check
whether sources actually made progress: repeated empty pages with the same failed source state do
not establish complete coverage. Keep the unresolved sources in the answer rather than retrying forever.

For facts and follow-ups supported by stored messages, imported mail or files,
[review project proposals with their evidence](recipes.md#review-project-facts-and-follow-ups).
Transcript cue references use the separate
[meeting findings review](recipes.md#review-a-meetings-decisions-and-follow-ups), which requires confirmed
meeting-to-project links. Gathering itself creates neither kind of proposal.

## Search by meaning

With the search model on your computer, wcat also searches by meaning, so `holiday` can find a note
about a vacation. Download the model once, with `wcat setup` or on its own. tg, max and the other WireCat tools share
it:

```sh
wcat models download embeddinggemma-gpu
```

The model runs on your computer: on the GPU through llama.cpp (Vulkan or Metal), and on the CPU where
there is none. The download is 334 MB, plus llama.cpp, 46-89 MB by system. It also fetches `mmarco` (136 MB), which reads
the question with each of `search all`'s first 50 messages and puts the best answers first. After the download, run `wcat sync` so your notes are prepared
for it. Each result says whether it was found by words, by meaning or both. Without the model,
wcat says "Searched by words only" and searches stored notes by words.

After a search, the model stays loaded in a background process, so the next search skips the 2-3 s load. It holds
about 330 MB of GPU memory and 820 MB of RAM, and exits after 10 minutes without a search. To load the model in each
command instead, set `WIRECAT_EMBED_WORKER=0`.

### Choosing another model

There are four search models. `wcat models list` shows them, their size on disk and which one is in use:

| Model | Size | On disk | Licence | Speed |
| --- | --- | --- | --- | --- |
| `embeddinggemma-gpu` | medium, the default | 334 MB | [Gemma Terms of Use](https://ai.google.dev/gemma/terms) | finds the most in other words; about 40 pieces a second on a GPU, 5-10 without |
| `embeddinggemma` | medium, the default before December 2026 | 218 MB | [Gemma Terms of Use](https://ai.google.dev/gemma/terms) | the same model as a 4-bit file, about 5-8 pieces a second |
| `e5-small` | small | 135 MB | MIT | about 6 times faster |
| `e5-large` | large | 579 MB | MIT | about 8 times slower |

To use another one, download it, then choose it:

```sh
wcat models download e5-small
wcat models set e5-small
```

The choice is shared: tg, max and the other WireCat tools use the same model. wcat then says how many
pieces of text the new model still has to read and about how long that takes. The next `wcat sync`
runs do that work a part at a time. Until they finish, search by meaning finds only what the new
model has read, and search by words finds the rest. The old model's work is kept, so going back to
it with `wcat models set <model>` is instant. A computer that has only an earlier default (`embeddinggemma` or
e5-small) keeps using it until `embeddinggemma-gpu` is downloaded. Then the syncs read the store again a part at a
time, search by meaning keeps reading the earlier model's work until every piece has a new one, and then the earlier
work is deleted to free the space. `wcat doctor` shows how far it got. A model chosen with `wcat models set` never
moves.

`wcat models add` adds a model of your own from Hugging Face; `wcat models add --help` shows what it
needs.

## Search harder

`wcat search all --harder` asks a hosted model to read your question with the first 30 results and put the ones that
answer it first. On synthetic data, over wcat's own search, it raised the share of right records in the first ten
from 0.79 to 0.88 on questions worded unlike their records, and from 0.32 to 0.39 on a sample of 59 LifeBench
questions (Claude Haiku). It costs about $0.0003 and a second or two a search.

It is off until you allow it, because it sends your words out of your computer. You choose the provider:

```sh
wcat models search-consents set anthropic          # says what it sends; changes nothing
wcat models search-consents set anthropic --yes    # allow it: Claude Haiku
wcat models search-consents set openai --yes       # or OpenAI: gpt-4o-mini
wcat models keys set anthropic                     # the provider's API key, typed at a hidden prompt
wcat search all 'what did we agree about the server price?' --harder
wcat models search-consents revoke                 # stop it
```

Another OpenAI-compatible service, such as OpenRouter, takes its address and the model's name:
`wcat models search-consents set openai --base-url https://openrouter.ai/api/v1 --model deepseek/deepseek-chat --yes`.
If you already allowed enrichment (`wcat models consents`), `show` proposes the same provider, but you still allow
this one yourself.

**What is sent:** your question and the first 30 results: for each one its date, title and the short excerpt the
result shows (at most 400 characters). They go to the provider you chose, only on a search with `--harder`. A search
without it sends nothing. The model answers only with the numbers of the results it picks.

If the model does not answer within 5 seconds, or anything else goes wrong, wcat shows the results in the usual order
and says why. It never fails the search. Only the first page is reordered. When a permission hides some kinds of
results (an MCP server started with `--permission`), `--harder` sends nothing. An agent cannot allow it for you.

With `--json`, `meta.ranking` says what happened, for a program such as WireCat Desktop: `applied` (whether the
model's order was used), `reason_id` when it was not (`harder.no-consent`, `harder.timeout`, …), `provider`, `model`,
`endpoint`, `sent` (results sent), `cost_usd` (`null` for a model with no known price), `usage` (input and output
tokens, when the model answered) and `ms`. A search the permissions kept from the model has no `meta.ranking`; its
`missing` says why.

## What a result shows

For a note, a result shows the file and the first matching line. Below the results, wcat lists the
notes and people that the results link to:

```text
Projects/Budget.md
  # Budget review

Linked from these notes
  Kai Sample  (nobody by that name yet)  (1)
```

`nobody by that name yet` means the note links to a name that is not a known person in the local
store yet. Add `--json` to get each result's reference, its links and how it was found.

## When a search takes too long

A search stops after 60 seconds and fails with a `timeout` error. On a slow computer, give it longer:

```bash
wcat search all "budget review" --timeout 2m   # this search only
export WCAT_SEARCH_TIMEOUT=2m                  # every search from this shell
```

The value is a duration with a unit (`90s`, `2m`, `1h`). `0` removes the limit. `--timeout` wins over
`WCAT_SEARCH_TIMEOUT`.

## Give your agent the sources

`wcat answers create` collects the sources for a question, so your agent can answer and cite them:

```sh
wcat answers create 'What is the Harbour budget?' 'Harbour budget' --all
```

The words after the question are what wcat searches for; without them, wcat searches for the whole
question, and every word must match. `--all` searches every account; use `--source telegram:1` for one
account. The answer lists each source with its reference and text, what was searched and whether
anything was left out. wcat does not answer the question itself and does not save the answer.

wcat can also send the sources to an AI provider you set up and return its answer: add `--analyze`,
and `--allow-remote` for a provider outside your computer. See
[configuration](configuration.md#environment-variables). The provider's answer is generated text:
check it against the sources.

Next: [see everything about one person](people.md), or [turn what you found into a task](tasks.md).

## Meeting reader scope

wcat and zm share cli-core's meeting search selectors and parsers: meeting, identity, person, event and
series ids; project, tag and topic; time bounds, cursor and read budget. wcat selects tags/topics in
the native query (`tag:` and `topic:`); stored topic labels can also use the shared `--topic-name` selector. For example:

```sh
wcat search meetings "draft topic:finance" --source zoom:work --meeting-id 12
```

Their account selection differs: wcat needs one stored `--source provider:account`; zm selects its account
with its profile argument. wcat's `meetings passage` reuses the shared passage grammar, and `meetings prepare`
reuses the shared preparation builder and answer schema. Their JSON evidence and coverage retain the shared
shape; the text summaries describe each tool's actual reads.

wcat reads stored archives. Its preparation summary leaves the next meeting time unverified because it does
not read a provider calendar. zm can use its selected provider connection to check that schedule.
zm also adds optional semantic search and remote embedding settings around the shared search grammar;
wcat's meeting search is the stored word-search path. Those options require a separate embedding workflow
and are not part of wcat's current meeting reader. wcat's `search notes` and `search all` still support the
shared local meaning model for notes and mail.
