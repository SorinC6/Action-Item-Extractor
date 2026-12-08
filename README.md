# Meeting Follow-up

Turn action items in meeting notes or rough transcripts into a checklist. Once the checklist is saved, request an AI follow-up draft and review its questions against the original checklist items.

This is the portfolio version of the [original take-home project](https://github.com/SorinC6/Action-Item-Extractor/tree/2bb2112a478b684677bbea7f4a0001a0226882fa).

## Try it locally

Use Node.js 24 and two terminals in this directory.

```sh
npm ci
npm run dev
```

Open [the workspace](http://127.0.0.1:3000). Select **Use example**, then **Extract action items**. Review the suggestions against their verbatim source quotes. You can edit titles, owners, and deadlines, add missed tasks, and remove suggestions. Select **Save checklist** to store the original note and the reviewed tasks in SQLite at `data/action-items.sqlite`. Try checking an item off and refreshing the page.

Extraction works with no model or API key. It recognizes requests embedded in a discussion, reported commitments and speaker labels. It can reuse a nearby name or topic when the wording gives it a clear reference. Separate lines and explicit commitments still work best.

```text
- Ana will investigate the export timeout by Friday.
- Design team: review the billing page copy.
- TODO: write the rollback checklist before next week.
```

### Generate a follow-up draft

Copy `.env.example` to `.env.local` and configure `LLM_BASE_URL` and `LLM_MODEL` for an OpenAI-compatible provider that supports JSON object responses. For a hosted provider, set `LLM_API_KEY` to a key you already have. A local HTTP server on loopback can run without a key. Start the worker in the second terminal.

```sh
npm run worker
```

Open **AI follow-up** below a saved checklist and select **Generate AI draft**. The worker sends a snapshot of the titles, owners, and deadlines of open items to the configured model. It validates the draft and checks that each question cites a distinct open item with a missing owner or deadline. Review the draft, its cited items, and its recap before copying the text. The app has no sending integration.

If you set `DATABASE_PATH`, use the same path for both processes. SQLite holds the original notes, checklist, pending snapshot, and latest result. Use sample notes when sharing a demo. Application logs contain status, timings, and IDs.

## Architecture

- **Local extraction.** The workspace calls `POST /notes/preview` to parse action clauses and return suggestions with exact excerpts from the original notes. Preview creates no database entry. Owner and topic references stay inside the same note block, and deadlines come from the action's own wording. The existing `POST /notes/extract` endpoint supports direct extraction and save for API clients.
- **Checklist review.** `POST /api/notes` saves the original text and reviewed tasks in one transaction. Retrying the same review saves one note. `GET /api/notes` reads the saved notes. `PATCH /api/items/:id` toggles an item's completion.
- **Draft workflow.** `POST /api/notes/:id/follow-up` with `X-Follow-Up-Intent: draft` returns HTTP 202. A separate worker claims jobs from SQLite. A second request while a job is queued or running returns the same job. The UI polls the note’s follow-up endpoint with backoff.
- **Retries and recovery.** The worker gives the model 15 seconds per attempt. It retries temporary provider failures up to three total attempts with backoff. Invalid JSON, unsupported citations, and configuration errors end the job with a specific error. Jobs survive a process restart. An expired lease can be reclaimed, and the previous worker’s token cannot overwrite the reclaimed result.
- **Draft review.** The model suggests an introduction and clarification questions. The recap uses reviewed checklist fields from the saved snapshot. The user can regenerate after changes to the checklist. A failed regeneration keeps the previous draft available.

The development and production commands bind to loopback. A shared deployment would need authentication, per-user access control, and retention rules for the SQLite data.

## Checks and evaluation

```sh
npm run lint
npm run typecheck
npm test
npm run eval:extraction
```

The integration tests launch a production build, a worker, and a local model fixture. They cover preview and reviewed save, the original API and SQLite rollback, note privacy, transient failures, restart recovery, and rejected citations. No provider account is needed.

A separate local smoke check used Gemma 4 E4B through llama.cpp. The provider adapter generated a JSON draft for three sample items and returned a clarification question linked to a valid item.

The evaluation reports matches, unmatched candidates, and p95 of the parsing function. A match requires the task, owner, and deadline. This is a regression check for a small sample set.

- Explicit assignments match **4 of 4**, as before.
- The two original rough transcripts now match **8 of 10**, up from **1 of 10** with the previous parser.
- A separate billing handoff transcript matches **5 of 5**, up from **1 of 5** with the previous parser.

All four samples returned zero unmatched candidates in this evaluation. The original labels also count two implied tasks that the parser skips. One transcript describes stale staging data without a reset request. The other predicts that a new operations lead will want a walkthrough without assigning or requesting one.
