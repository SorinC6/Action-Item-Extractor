import { MAX_NOTE_LENGTH, MAX_TASKS } from "../lib/contracts.ts";
import { previewWithOffsets } from "../lib/local-extraction.ts";
import type { Transcript } from "./draft.ts";

export function element<T extends HTMLElement>(id: string) {
  const target = document.getElementById(id);
  if (!target) throw new Error(`Missing demo element: ${id}`);
  return target as T;
}

const limit = MAX_NOTE_LENGTH.toLocaleString("en-US");

export function noteError(text: string) {
  const excess = text.length - MAX_NOTE_LENGTH;
  if (excess > 0) return `Remove ${excess.toLocaleString("en-US")} ${excess === 1 ? "character" : "characters"} to continue.`;
  return text.trim() ? "" : "Write a note or insert an example line first.";
}

type UserNotes = Extract<Transcript, { draftSource: "local" }>;

export function setupEditor(actions: {
  start: () => void;
  review: (source: UserNotes) => void;
  discard: () => void;
}) {
  const input = element<HTMLTextAreaElement>("own-notes");
  const count = element("preview-count");
  const hint = element("preview-hint");
  const length = element("note-length");
  const error = element("note-error");
  const suggestions = element("suggestions");
  const empty = element("preview-empty");
  const extract = element<HTMLButtonElement>("extract-button");
  const cancel = element<HTMLButtonElement>("cancel-edit");
  const clear = element<HTMLButtonElement>("clear-notes");
  const dialog = element<HTMLDialogElement>("confirm-change");
  let previous: UserNotes | undefined;
  let timer: number | undefined;

  function confirmChange(title: string, detail: string, action: string, proceed: () => void) {
    element("confirm-title").textContent = title;
    element("confirm-detail").textContent = detail;
    element("replace").textContent = action;
    dialog.onclose = () => { element("replace").onclick = null; };
    element("replace").onclick = () => {
      dialog.close();
      proceed();
    };
    dialog.showModal();
  }
  element("keep").onclick = () => dialog.close();

  function preview() {
    const text = input.value;
    const items = noteError(text) ? [] : previewWithOffsets(text);
    const total = items.length;
    count.textContent = total === 1 ? "1 task" : `${total} tasks`;
    empty.hidden = total > 0;
    suggestions.hidden = total === 0;
    element("limit-warning").textContent = total === MAX_TASKS
      ? `Showing the first ${MAX_TASKS} tasks. Split longer notes into smaller batches.` : "";
    if (!total) {
      hint.textContent = text.length > MAX_NOTE_LENGTH ? "Shorten your notes to resume the preview."
        : text.trim() ? "No clear tasks yet. Try “TODO: Send the plan” or add a task during review."
        : "Tasks appear here as you type. Try one of the example lines.";
    }
    element("preview-help").hidden = !total;
    const rows = items.map(({ title, owner, due, sourceStart, sourceQuote }) => {
      const row = document.createElement("li");
      const jump = document.createElement("button");
      jump.type = "button";
      jump.title = "Select the original line in your notes";
      jump.addEventListener("click", () => {
        if (input.value !== text) return;
        input.focus();
        input.setSelectionRange(sourceStart, sourceStart + sourceQuote.length);
      });
      const label = document.createElement("strong");
      label.textContent = title;
      const meta = document.createElement("span");
      meta.textContent = `${owner ?? "Unassigned"} · ${due ?? "No due date"}`;
      jump.append(label, meta);
      row.append(jump);
      return row;
    });
    suggestions.replaceChildren(...rows);
    if (!previous || previous.text !== text) {
      extract.textContent = !total && text.trim() && !noteError(text) ? "Add tasks manually" : "Review tasks";
    } else {
      extract.textContent = "Return to checklist";
    }
  }

  function update(immediate = false) {
    window.clearTimeout(timer);
    const text = input.value;
    length.textContent = `${text.length.toLocaleString("en-US")} / ${limit}`;
    const invalid = Boolean(text.length && noteError(text));
    error.textContent = invalid ? noteError(text) : "";
    input.setAttribute("aria-invalid", String(invalid));
    clear.disabled = !text.length && !previous;
    extract.disabled = invalid || !text.length;
    cancel.hidden = !previous;
    if (immediate || extract.disabled) preview();
    else timer = window.setTimeout(preview, 150);
  }

  input.addEventListener("input", () => update());
  for (const button of document.querySelectorAll<HTMLButtonElement>("[data-line]")) {
    button.addEventListener("click", () => {
      const line = button.dataset.line!;
      const end = input.value.length;
      const prefix = end && !input.value.endsWith("\n") ? "\n" : "";
      input.setRangeText(prefix + line, end, end, "end");
      input.focus({ preventScroll: true });
      input.scrollTop = input.scrollHeight;
      update(true);
    });
  }

  function open() {
    actions.start();
    update(true);
    element("overview").scrollIntoView({ block: "start" });
    input.focus({ preventScroll: true });
  }

  function reset(text: string) {
    previous = undefined;
    actions.discard();
    input.value = text;
    open();
  }

  clear.addEventListener("click", () => {
    confirmChange("Clear your notes?", "This removes your text, checklist and follow-up from this tab. The examples stay intact.", "Clear notes", () => reset(""));
  });
  cancel.addEventListener("click", () => {
    if (!previous) return;
    input.value = previous.text;
    actions.review(previous);
  });

  function applyNotes() {
    const text = input.value;
    if (noteError(text)) return;
    if (text !== previous?.text) {
      actions.discard();
      previous = { id: "custom", name: "My notes", draftSource: "local", text };
    }
    actions.review(previous);
  }
  extract.addEventListener("click", () => {
    if (previous && input.value !== previous.text) {
      confirmChange("Rebuild your checklist?", "Extracting the changed notes will replace your previous tasks and follow-up, including manual edits.", "Rebuild checklist", applyNotes);
    } else {
      applyNotes();
    }
  });

  function copyExample(text: string) {
    if (input.value || previous) {
      confirmChange("Use this example instead?", "This will replace your own notes, tasks and follow-up with an editable copy.", "Use example", () => reset(text));
    } else {
      reset(text);
    }
  }

  return { open, copyExample };
}
