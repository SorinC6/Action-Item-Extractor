import {
  MAX_TASKS,
  REVIEW_FIELDS,
  reviewFieldError,
  type ExtractedItem,
} from "../lib/contracts.ts";
import { previewLocalItems } from "../lib/local-extraction.ts";
import { buildDemoFollowUp, formatDemoFollowUp } from "./draft.ts";
import { samples, type DemoSample } from "./samples.ts";

type ReviewTask = ExtractedItem & { id: number; sourceQuote: string | null };
type Review = { tasks: ReviewTask[]; attemptedSave: boolean };

function element<T extends HTMLElement>(id: string) {
  const target = document.getElementById(id);
  if (!target) throw new Error(`Missing demo element: ${id}`);
  return target as T;
}

const picker = element<HTMLElement>("sample-picker");
const notes = element<HTMLElement>("source-notes");
const extractButton = element<HTMLButtonElement>("extract-button");
const reviewPanel = element<HTMLElement>("review-panel");
const form = element<HTMLFormElement>("review-form");
const taskList = element<HTMLElement>("review-tasks");
const taskCount = element<HTMLElement>("task-count");
const addButton = element<HTMLButtonElement>("add-task");
const saveButton = element<HTMLButtonElement>("save-checklist");
const reviewErrors = element<HTMLElement>("review-errors");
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
const reviews = new Map<string, Review>();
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

function fieldId(id: number, name: keyof ExtractedItem) {
  return `task-${id}-${name}`;
}

function showFieldErrors({ tasks, attemptedSave }: Review) {
  let firstInvalid: HTMLElement | null = null;
  for (const task of tasks) {
    for (const name of REVIEW_FIELDS) {
      const id = fieldId(task.id, name);
      const input = element(id);
      const helper = element(`${id}-error`);
      const message = attemptedSave || task[name]?.trim() ? reviewFieldError(name, task[name]) : "";
      if (helper.textContent !== message) helper.textContent = message;
      helper.hidden = !message;
      if (message) {
        input.setAttribute("aria-invalid", "true");
        input.setAttribute("aria-describedby", helper.id);
        firstInvalid ??= input;
      } else {
        input.removeAttribute("aria-invalid");
        input.removeAttribute("aria-describedby");
      }
    }
  }
  const summary = attemptedSave && firstInvalid ? "Check the highlighted fields before saving." : "";
  if (reviewErrors.textContent !== summary) reviewErrors.textContent = summary;
  reviewErrors.hidden = !summary;
  return firstInvalid;
}

function taskField(review: Review, task: ReviewTask, name: keyof ExtractedItem, caption: string, placeholder: string) {
  const field = document.createElement("div");
  field.className = name === "title" ? "task-field task-title" : "task-field";
  const label = document.createElement("label");
  const id = fieldId(task.id, name);
  const input = name === "title" ? document.createElement("textarea") : document.createElement("input");
  const helper = document.createElement("p");
  helper.id = `${id}-error`;
  helper.className = "field-error";
  helper.hidden = true;
  label.textContent = caption;
  label.htmlFor = id;
  input.id = id;
  input.value = task[name] ?? "";
  input.placeholder = placeholder;
  field.append(label);

  if (input instanceof HTMLTextAreaElement) {
    input.rows = 1;
    input.required = true;
    const wrapper = document.createElement("div");
    const mirror = document.createElement("span");
    mirror.setAttribute("aria-hidden", "true");
    mirror.textContent = `${input.value} `;
    wrapper.className = "title-editor";
    wrapper.append(mirror, input);
    field.append(wrapper);
    input.addEventListener("input", () => { mirror.textContent = `${input.value} `; });
  } else {
    input.type = "text";
    field.append(input);
  }

  input.addEventListener("input", () => {
    if (name === "title") task.title = input.value;
    else task[name] = input.value || null;
    reportEdit();
    showFieldErrors(review);
  });
  field.append(helper);
  return field;
}

function focusTitle(id?: number) {
  const target = id === undefined ? addButton : document.getElementById(fieldId(id, "title"));
  target?.focus();
}

function renderTasks(review: Review) {
  const { tasks } = review;
  taskList.replaceChildren();
  taskCount.textContent = `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}`;
  addButton.disabled = tasks.length >= MAX_TASKS;
  saveButton.disabled = tasks.length === 0;
  if (tasks.length === 0) {
    const message = document.createElement("p");
    message.className = "review-empty";
    message.textContent = "Add a task to continue.";
    taskList.append(message);
    showFieldErrors(review);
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
      taskField(review, task, "title", "Task title", "Describe the action"),
      taskField(review, task, "owner", "Owner", "Unassigned"),
      taskField(review, task, "due", "Deadline", "No due date"),
    );

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "task-remove";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove task ${index + 1}`);
    remove.addEventListener("click", () => {
      review.tasks = tasks.filter(({ id }) => id !== task.id);
      reportEdit();
      renderTasks(review);
      focusTitle((review.tasks[index] ?? review.tasks[index - 1])?.id);
    });

    card.append(title, fields);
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
    card.append(remove);

    taskList.append(card);
  }
  showFieldErrors(review);
}

function showSample(sample: DemoSample) {
  selected = sample;
  notes.textContent = sample.text;
  notes.scrollTop = 0;
  reviewStatus.textContent = "";
  clearPreview();
  const review = reviews.get(sample.id);
  reviewPanel.hidden = !review;
  extractButton.textContent = review ? "Review checklist" : "Extract action items";
  if (review) {
    renderTasks(review);
  } else {
    taskList.replaceChildren();
    reviewErrors.hidden = true;
  }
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
  const label = document.createElement("label");
  label.className = "sample-option";
  const option = document.createElement("input");
  const name = document.createElement("span");
  option.type = "radio";
  option.name = "meeting-sample";
  option.value = sample.id;
  option.checked = sample === samples[0];
  option.addEventListener("change", () => showSample(sample));
  name.textContent = sample.name;
  label.append(option, name);
  picker.append(label);
}

showSample(samples[0]);

extractButton.addEventListener("click", () => {
  if (!reviews.has(selected.id)) {
    const tasks = previewLocalItems(selected.text).map((item) => ({ ...item, id: ++nextTaskId }));
    reviews.set(selected.id, { tasks, attemptedSave: false });
    showSample(selected);
    reviewStatus.textContent = `${tasks.length} suggested ${tasks.length === 1 ? "task" : "tasks"} ready to review.`;
  }
  element("review-heading").focus();
});

addButton.addEventListener("click", () => {
  const review = reviews.get(selected.id);
  if (!review || review.tasks.length >= MAX_TASKS) return;
  const id = ++nextTaskId;
  review.tasks.push({ id, title: "", owner: null, due: null, sourceQuote: null });
  reportEdit();
  renderTasks(review);
  focusTitle(id);
});

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const review = reviews.get(selected.id);
  if (!review || review.tasks.length === 0) return;
  review.attemptedSave = true;
  const firstInvalid = showFieldErrors(review);
  if (firstInvalid) {
    firstInvalid.focus();
    return;
  }

  const reviewed = review.tasks.map(({ title, owner, due }) => ({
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
