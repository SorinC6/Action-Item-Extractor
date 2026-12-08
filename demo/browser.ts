import {
  MAX_TASK_FIELD_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  MAX_TASKS,
  type ExtractedItem,
} from "../lib/contracts.ts";
import { previewLocalItems } from "../lib/local-extraction.ts";
import { buildDemoFollowUp, formatDemoFollowUp } from "./draft.ts";
import { samples, type DemoSample } from "./samples.ts";

type ReviewTask = ExtractedItem & { id: number; sourceQuote: string | null };

function element<T extends HTMLElement>(id: string) {
  const target = document.getElementById(id);
  if (!target) throw new Error(`Missing demo element: ${id}`);
  return target as T;
}

const picker = element<HTMLSelectElement>("sample-picker");
const notes = element<HTMLElement>("source-notes");
const extractButton = element<HTMLButtonElement>("extract-button");
const reviewPanel = element<HTMLElement>("review-panel");
const form = element<HTMLFormElement>("review-form");
const taskList = element<HTMLElement>("review-tasks");
const addButton = element<HTMLButtonElement>("add-task");
const saveButton = element<HTMLButtonElement>("save-checklist");
const reviewStatus = element<HTMLElement>("review-status");
const followUpPanel = element<HTMLElement>("follow-up-panel");
const draftSubject = element<HTMLElement>("draft-subject");
const draftIntroduction = element<HTMLElement>("draft-introduction");
const draftItems = element<HTMLUListElement>("draft-items");
const draftQuestions = element<HTMLElement>("draft-questions");
const questionList = element<HTMLUListElement>("question-list");
const copyButton = element<HTMLButtonElement>("copy-draft");
const copyStatus = element<HTMLElement>("copy-status");

let selected: DemoSample;
let tasks: ReviewTask[] = [];
let nextTaskId = 0;
let savedDraft: ReturnType<typeof buildDemoFollowUp> | null = null;

function clearPreview() {
  followUpPanel.hidden = true;
  copyStatus.textContent = "";
  savedDraft = null;
}

function reportEdit() {
  if (savedDraft) {
    clearPreview();
    reviewStatus.textContent = "Checklist changed. Save it again to refresh the follow-up.";
  } else {
    reviewStatus.textContent = "";
  }
}

function taskField(task: ReviewTask, name: keyof ExtractedItem, caption: string, placeholder: string) {
  const label = document.createElement("label");
  const input = document.createElement("input");

  label.textContent = caption;
  input.type = "text";
  input.id = `task-${task.id}-${name}`;
  input.value = task[name] ?? "";
  input.placeholder = placeholder;
  input.maxLength = name === "title" ? MAX_TASK_TITLE_LENGTH : MAX_TASK_FIELD_LENGTH;
  input.required = name === "title";
  input.addEventListener("input", () => {
    if (name === "title") task.title = input.value;
    else task[name] = input.value || null;
    reportEdit();
  });
  label.append(input);
  return label;
}

function focusTitle(id?: number) {
  const target = id === undefined ? addButton : document.getElementById(`task-${id}-title`);
  target?.focus();
}

function renderTasks() {
  taskList.replaceChildren();
  addButton.disabled = tasks.length >= MAX_TASKS;
  saveButton.disabled = tasks.length === 0;
  if (tasks.length === 0) {
    const message = document.createElement("p");
    message.textContent = "Add a task to continue.";
    taskList.append(message);
    return;
  }

  for (const [index, task] of tasks.entries()) {
    const card = document.createElement("fieldset");
    card.className = "task";
    const title = document.createElement("legend");
    title.textContent = `Task ${index + 1}`;
    const fields = document.createElement("div");
    fields.className = "task-fields";
    fields.append(
      taskField(task, "title", "Task title", "Describe the action"),
      taskField(task, "owner", "Owner", "Unassigned"),
      taskField(task, "due", "Deadline", "No due date"),
    );

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "task-remove";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove task ${index + 1}`);
    remove.addEventListener("click", () => {
      tasks = tasks.filter(({ id }) => id !== task.id);
      reportEdit();
      renderTasks();
      focusTitle((tasks[index] ?? tasks[index - 1])?.id);
    });

    card.append(title, fields, remove);
    if (task.sourceQuote === null) {
      const manual = document.createElement("p");
      manual.className = "manual-label";
      manual.textContent = "Added during review";
      card.append(manual);
    } else {
      const source = document.createElement("figure");
      source.className = "task-quote";
      const caption = document.createElement("figcaption");
      caption.textContent = "Source quote";
      const quote = document.createElement("blockquote");
      quote.textContent = task.sourceQuote;
      source.append(caption, quote);
      card.append(source);
    }

    taskList.append(card);
  }
}

function showSample(sample: DemoSample) {
  selected = sample;
  notes.textContent = sample.text;
  tasks = [];
  taskList.replaceChildren();
  reviewPanel.hidden = true;
  reviewStatus.textContent = "";
  clearPreview();
}

function showFollowUp(draft: ReturnType<typeof buildDemoFollowUp>) {
  savedDraft = draft;
  draftSubject.textContent = draft.subject;
  draftIntroduction.textContent = draft.introduction;
  draftItems.replaceChildren();
  questionList.replaceChildren();
  copyStatus.textContent = "";

  for (const { title, owner, due } of draft.items) {
    const entry = document.createElement("li");
    const detail = document.createElement("span");
    detail.textContent = `${owner ?? "Unassigned"} · ${due ?? "No due date"}`;
    entry.append(title, detail);
    draftItems.append(entry);
  }

  for (const { title, question } of draft.questions) {
    const entry = document.createElement("li");
    const detail = document.createElement("span");
    detail.textContent = title;
    entry.append(question, detail);
    questionList.append(entry);
  }

  draftQuestions.hidden = draft.questions.length === 0;
  followUpPanel.hidden = false;
  element("follow-up-heading").focus();
}

for (const sample of samples) {
  const option = document.createElement("option");
  option.value = sample.id;
  option.textContent = sample.name;
  picker.append(option);
}

showSample(samples[0]);

picker.addEventListener("change", () => {
  const next = samples.find(({ id }) => id === picker.value);
  if (next) showSample(next);
});

extractButton.addEventListener("click", () => {
  tasks = previewLocalItems(selected.text).map((item) => ({ ...item, id: ++nextTaskId }));
  clearPreview();
  renderTasks();
  reviewPanel.hidden = false;
  reviewStatus.textContent = `${tasks.length} suggested ${tasks.length === 1 ? "task" : "tasks"} ready to review.`;
  element("review-heading").focus();
});

addButton.addEventListener("click", () => {
  if (tasks.length >= MAX_TASKS) return;
  const id = ++nextTaskId;
  tasks.push({ id, title: "", owner: null, due: null, sourceQuote: null });
  reportEdit();
  renderTasks();
  focusTitle(id);
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  if (tasks.length === 0) return;
  const incompleteTitle = tasks.find(({ title }) => !title.trim());
  if (incompleteTitle) {
    reviewStatus.textContent = "Enter a title for each task before saving.";
    focusTitle(incompleteTitle.id);
    return;
  }

  const reviewed = tasks.map(({ title, owner, due }) => ({
    title: title.trim(),
    owner: owner?.trim() || null,
    due: due?.trim() || null,
  }));
  reviewStatus.textContent = `Saved ${reviewed.length} ${reviewed.length === 1 ? "task" : "tasks"} for this demo.`;
  showFollowUp(buildDemoFollowUp(selected, reviewed));
});

copyButton.addEventListener("click", async () => {
  if (!savedDraft) return;
  try {
    await navigator.clipboard.writeText(formatDemoFollowUp(savedDraft));
    copyStatus.textContent = "Draft copied.";
  } catch {
    copyStatus.textContent = "Clipboard unavailable. You can select and copy the draft text.";
  }
});
