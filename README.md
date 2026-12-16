# Meeting Follow-up

Turn meeting notes and rough transcripts into a reviewed checklist. Each suggested action shows the passage it came from. After saving the checklist, you can ask an AI model to draft a follow-up and identify missing owners or deadlines.

[Try the interactive demo](https://sorinc6.github.io/Action-Item-Extractor/). Select **Use my notes** to paste or write English notes, or explore six examples. **Daily standup** shows how repeated updates become one task. **Event setup** skips checked items. Select **Edit a copy** to change an example and watch the results update.

Select a task in the live preview to highlight the original line. Choose **Review tasks** to check the source quotes or **Need details** to jump to a missing owner or deadline. Save the checklist to copy a follow-up based on the tasks you reviewed.

The public demo processes up to 12,000 characters and suggests up to 40 tasks. Your text and edits stay in memory in this tab and disappear on reload. For your own notes, the demo builds the recap and questions locally without a model.

## Try it locally

Use Node.js 24.

```sh
npm ci
npm run dev
```

Open [the workspace](http://127.0.0.1:3000), select **Use example**, then **Extract action items**. Compare the suggestions with their source quotes. Edit titles, owners, and deadlines, add missed tasks, or remove suggestions. Select **Save checklist** to save the original notes and the reviewed tasks.

Extraction uses local rules and needs no model or API key. It recognizes explicit and reported commitments, speaker labels, and some references within the same paragraph or bullet. Similar wording can have different meanings in a transcript, so review is part of the workflow.

### Run the AI worker

Copy `.env.example` to `.env.local` and set `LLM_BASE_URL` and `LLM_MODEL` for an OpenAI-compatible Chat Completions provider with JSON object output. Set `LLM_API_KEY` for a hosted provider. A compatible HTTP endpoint on loopback can run without a key. Gemma 4 E4B via llama.cpp is a verified local option for this project.

```sh
npm run worker
```

Open **AI follow-up** below a saved checklist. **Generate AI draft** sends the configured provider only the IDs, titles, owners, and deadlines of open items that need clarification. The worker builds the recap from all open items on the app server. The original transcript and source quotes stay on the server. With a fully assigned checklist, the entire draft is generated locally. Review and copy the draft from the workspace.

SQLite uses `data/action-items.sqlite` by default. If you set `DATABASE_PATH`, use the same path for the web process and worker.

## How it works

- **Preview.** `POST /notes/preview` extracts action items and returns their verbatim source quotes. Preview creates no database entry.
- **Review and save.** `POST /api/notes` saves the note and corrected checklist in one SQLite transaction. Retrying the same save returns the existing note. The results panel reads the saved checklist and supports completion toggles.
- **Draft.** An explicit request adds a job to the SQLite queue. The worker validates the model's JSON and requires at least one question when an owner or deadline is missing. Every question must cite a different open item with incomplete details. The recap uses saved checklist fields.
- **Recover.** Jobs can survive a restart and an expired lease can be reclaimed. Temporary failures get up to three attempts with backoff and a 15-second timeout per attempt. A failed regeneration keeps the previous successful draft.

Completing or reopening a task stops pending drafts for that meeting. The worker skips queued attempts and discards late results. A request already in flight may still reach the provider. Request a new draft to use the updated checklist.

The original `POST /notes/extract` endpoint also supports direct extraction and save for API clients.

## Verify the app and model

Pull requests to `main` run lint, type checks, the production app and demo tests, the extraction benchmark, and the scripted follow-up evaluation on Node.js 24. The checks use synthetic data and run without a live model or provider credentials.

```sh
npm run lint
npm run typecheck
npm test
npm run eval:extraction
```

The tests cover verbatim quotes, edited saves, concurrent retries, SQLite rollback, and worker failures. The extraction evaluation matched **8 of 10** labeled items across the two original rough transcripts, **5 of 5** on a separate billing transcript, and **4 of 4** on the explicit sample. It produced zero unmatched candidates on those samples. The two misses were implied tasks without a clear request.

With a model configured, run the follow-up evaluator on four synthetic checklists.

```sh
npm run eval:follow-up
```

The evaluation expects a local draft for the complete checklist and a model draft for each of the three cases with missing details. It compares every recap against the original checklist, including task order, owners and deadlines. A question that cites an unknown, fully specified or repeated item rejects the entire draft. Rejected drafts contribute zero to coverage.

The report shows latency and how many distinct tasks received a clarification question. The worker and evaluator check that each question fits on one line, contains at least one letter and ends in a question mark. The length after trimming must be 4–200 characters. One malformed question disqualifies the whole draft, even if it cites a valid task.

Each model case needs at least one valid question to pass. For example, asking about one of three incomplete tasks passes that case with 1/3 coverage. Review the wording and relevance of each question separately.

To check the same workflow with scripted responses from a local fixture, run `node scripts/evaluate-follow-up.mjs --fixture`. This needs no provider configuration and exercises the adapter and coverage check without measuring live model quality or latency.

A local run with Gemma 4 E4B via llama.cpp accepted **3 of 3** model drafts and cited **4 of 5** eligible items. The model calls took **1.68–2.55 seconds** on that run. The complete checklist used the local recap. These are sample results from one run.

## Deployment

### Recruiter demo

GitHub Pages serves a static bundle from `dist/demo` with the same local parser as the workspace. Release planning, customer handoff and support triage replay drafts recorded with local Gemma 4 E4B. The three other examples use written sample drafts. All six use your reviewed checklist and remove recorded questions when the corresponding tasks change. The demo has no backend, model calls or API keys. The Pages workflow tests and publishes demo changes on `main`.

```sh
npm run build:demo
npm run test:demo
```

### Private pilot

1. Build on a Node.js 24 host with `npm ci` and `npm run build`.
2. Run `npm start` and `npm run worker` as supervised processes on the same host. Set the same absolute `DATABASE_PATH` for both on a durable, writable local volume and back up the database.
3. Put the loopback web server behind an HTTPS reverse proxy with an access gate or VPN. Keep provider credentials in the worker environment and confirm the provider's handling of checklist data before using real notes.
4. Save a sample, restart both processes, and verify that the note, checklist, and queued follow-up survive the restart.

See the [Next.js self-hosting guide](https://nextjs.org/docs/app/guides/self-hosting) and [SQLite WAL deployment constraints](https://sqlite.org/wal.html). Keep the web server and worker on the same machine while using SQLite WAL.

### Production for teams

- Add sign-in and enforce workspace ownership for note, item, and job reads and writes. Add deletion, retention, backup restore, and a clear disclosure about which fields go to the model.
- Move the notes and job queue to shared PostgreSQL before running web and worker as separate services or scaling across hosts. Keep transactional saves, lease expiry, and retry deduplication. See [PostgreSQL row locking](https://www.postgresql.org/docs/current/sql-select.html#SQL-FOR-UPDATE-SHARE).
- Cap model input, output, concurrency, and daily spend per workspace. Track queue age, failure rate, p95 latency, and validated draft coverage. Compare a local model and a hosted model on the same synthetic cases, then review the wording and usefulness by hand. See [Groq structured output](https://console.groq.com/docs/structured-outputs) and [provider data controls](https://console.groq.com/docs/your-data).
