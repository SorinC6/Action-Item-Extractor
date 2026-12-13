"use client";

import { useEffect, useRef, useState } from "react";
import type { ActionItem } from "../lib/contracts";
import type { FollowUp, FollowUpDraft } from "../lib/follow-up-contracts";

const INITIAL_POLL_MS = 1_000;
const MAX_POLL_MS = 8_000;
const POLL_LIMIT_MS = 120_000;

type Props = {
  noteId: string;
  items: ActionItem[];
  savingItems: boolean;
  formatDue: (due: string) => string;
};

function isActive(followUp: FollowUp | null) {
  return followUp?.status === "queued" || followUp?.status === "running";
}

async function requestFollowUp(
  url: string,
  controller: AbortController,
  method: "GET" | "POST",
): Promise<FollowUp | null> {
  const response = await fetch(url, {
    method,
    headers: method === "POST" ? { "x-follow-up-intent": "draft" } : undefined,
    signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)]),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || typeof data !== "object" || !("followUp" in data)) {
    throw new Error(
      typeof data?.error === "string" ? data.error : "Couldn’t load the follow-up. Try again.",
    );
  }
  return data.followUp;
}

export default function FollowUpPanel(props: Props) {
  const [expanded, setExpanded] = useState(false);
  const panelId = `follow-up-${props.noteId}`;

  return (
    <div className="follow-up">
      <button
        type="button"
        className="follow-up-toggle"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded(!expanded)}
      >
        AI follow-up
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        >
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      <div id={panelId} hidden={!expanded}>
        {expanded && <FollowUpContent {...props} />}
      </div>
    </div>
  );
}

function FollowUpContent({ noteId, items, savingItems, formatDue }: Props) {
  const [followUp, setFollowUp] = useState<FollowUp | null>(null);
  const [checking, setChecking] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [pollPaused, setPollPaused] = useState(false);
  const [requestError, setRequestError] = useState("");
  const [copyStatus, setCopyStatus] = useState("");
  const postController = useRef<AbortController | null>(null);
  const url = `/api/notes/${encodeURIComponent(noteId)}/follow-up`;
  const disclosureId = `follow-up-disclosure-${noteId}`;
  const staleNoticeId = `follow-up-stale-${noteId}`;

  useEffect(() => {
    const controller = new AbortController();
    const deadline = performance.now() + POLL_LIMIT_MS;
    let delay = INITIAL_POLL_MS;
    let timer: ReturnType<typeof setTimeout>;

    async function checkStatus() {
      try {
        const job = await requestFollowUp(url, controller, "GET");
        if (controller.signal.aborted) return;
        setFollowUp(job);
        setRequestError("");
        if (isActive(job)) {
          if (performance.now() >= deadline) {
            setPollPaused(true);
          } else {
            timer = setTimeout(checkStatus, delay);
            delay = Math.min(delay * 2, MAX_POLL_MS);
          }
        }
      } catch (error) {
        if (controller.signal.aborted) return;
        setRequestError(error instanceof Error ? error.message : "Couldn’t load the follow-up.");
      } finally {
        if (!controller.signal.aborted) setChecking(false);
      }
    }

    void checkStatus();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [url, refresh]);

  useEffect(() => () => postController.current?.abort(), []);

  function checkAgain() {
    setChecking(true);
    setPollPaused(false);
    setRequestError("");
    setRefresh((attempt) => attempt + 1);
  }

  const openItems = items.filter(({ done }) => !done);
  const hasMissingDetails = openItems.some(({ owner, due }) => !owner || !due);
  const active = isActive(followUp);
  const draft = followUp?.draft ?? null;
  const citedItems = new Map(draft?.items.map((item) => [item.id, item]));
  const stale = draft !== null && (
    draft.items.length !== openItems.length ||
    openItems.some(({ id, title, owner, due }) => {
      const source = citedItems.get(id);
      return !source || source.title !== title || source.owner !== owner || source.due !== due;
    })
  );
  const cannotRequest = checking || submitting || active || savingItems ||
    openItems.length === 0 || Boolean(requestError);

  async function generate() {
    if (cannotRequest || postController.current) return;
    const controller = new AbortController();
    postController.current = controller;
    setSubmitting(true);
    setCopyStatus("");
    try {
      const job = await requestFollowUp(url, controller, "POST");
      if (controller.signal.aborted) return;
      setFollowUp(job);
      checkAgain();
    } catch (error) {
      if (controller.signal.aborted) return;
      setRequestError(error instanceof Error ? error.message : "Couldn’t queue the follow-up.");
    } finally {
      postController.current = null;
      if (!controller.signal.aborted) setSubmitting(false);
    }
  }

  async function copyDraft(draft: FollowUpDraft) {
    const recap = draft.items.map(({ title, owner, due }) =>
      `- ${title} (${owner || "Unassigned"}, ${due ? formatDue(due) : "No due date"})`,
    );
    const questions = draft.questions.map(({ itemId, question }) =>
      `- ${citedItems.get(itemId)?.title || "Action item"}: ${question}`,
    );
    const text = [
      `Subject: ${draft.subject}`,
      draft.introduction,
      ["Open action items", ...recap].join("\n"),
      ...(questions.length ? [["Questions", ...questions].join("\n")] : []),
    ].join("\n\n");

    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("Draft copied.");
    } catch {
      setCopyStatus("Clipboard unavailable. You can select and copy the draft text.");
    }
  }

  return (
    <div className="follow-up-content">
      <p className="follow-up-notice" id={disclosureId}>
        {hasMissingDetails
          ? "Requesting an AI draft sends only open items that need an owner or deadline. The provider receives their IDs, titles, and any owner or deadline already set. The transcript and source quotes stay in the app."
          : "A checklist draft is generated locally when every open item has an owner and deadline."}
      </p>
      <div className="follow-up-status" role="status">
        {followUp?.status === "queued"
          ? followUp.attempts > 0
            ? "The provider was unavailable. Another attempt is queued."
            : "Queued. The follow-up worker must be running to process this draft."
          : followUp?.status === "running"
            ? "Drafting the follow-up…"
            : checking
              ? "Checking for a saved draft…"
              : null}
        {pollPaused && <p>Automatic status checks paused. Check again to see if the draft is ready.</p>}
      </div>
      {requestError && <p className="message error" role="alert">{requestError}</p>}
      {followUp?.status === "failed" && (
        <p className="message error" role="alert">
          {followUp.error || "The follow-up could not be drafted."}
        </p>
      )}
      {draft && (
        <div className="follow-up-preview">
          {followUp?.status !== "ready" && <p className="follow-up-notice">Showing the last successful draft.</p>}
          {draft.source === "checklist" && <p className="follow-up-notice">Checklist draft generated locally.</p>}
          <h4>{draft.subject}</h4>
          <p>{draft.introduction}</p>
          <h5>Open action items</h5>
          <ul>
            {draft.items.map(({ id, title, owner, due }) => (
              <li key={id}>
                {title}
                <span>{owner || "Unassigned"} · {due ? formatDue(due) : "No due date"}</span>
              </li>
            ))}
          </ul>
          {draft.questions.length > 0 && (
            <>
              <h5>Questions</h5>
              <ul>
                {draft.questions.map(({ itemId, question }) => (
                  <li key={itemId}>
                    {question}
                    <span>{citedItems.get(itemId)?.title || "Action item"}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      )}
      {stale && (
        <p className="follow-up-notice" id={staleNoticeId}>
          The checklist changed since this draft was requested. Regenerate the draft before copying it.
        </p>
      )}
      {draft && <p className="follow-up-notice">Review the draft before sharing it.</p>}
      {!active && openItems.length === 0 && (
        <p className="follow-up-notice">No open action items to draft a follow-up for.</p>
      )}
      <div className="follow-up-actions">
        {draft && (
          <button
            type="button"
            className="secondary-button"
            aria-describedby={stale ? staleNoticeId : undefined}
            disabled={stale || savingItems}
            onClick={() => void copyDraft(draft)}
          >
            Copy draft
          </button>
        )}
        {!active && openItems.length > 0 && (
          <button
            type="button"
            className="secondary-button"
            aria-describedby={disclosureId}
            disabled={cannotRequest}
            onClick={() => void generate()}
          >
            {submitting ? "Queuing…" : draft ? "Regenerate draft" : hasMissingDetails ? "Generate AI draft" : "Generate checklist draft"}
          </button>
        )}
        {(pollPaused || requestError) && (
          <button type="button" className="text-button" onClick={checkAgain}>Check status</button>
        )}
      </div>
      <p className="follow-up-notice" role="status">{stale || savingItems ? "" : copyStatus}</p>
    </div>
  );
}
