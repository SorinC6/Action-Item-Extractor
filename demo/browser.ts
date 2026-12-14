import {
  MAX_TASKS,
  REVIEW_FIELDS,
  reviewFieldError,
  type ExtractedItem,
} from "../lib/contracts.ts";
import { previewWithOffsets } from "../lib/local-extraction.ts";
import { setupEditor, element } from "./editor.ts";
import { buildDemoFollowUp, formatDemoFollowUp, type Transcript } from "./draft.ts";
import { samples } from "./samples.ts";

type ReviewTask = ExtractedItem & { id: number; sourceQuote: string | null; sourceStart: number | null };
type FollowUp = ReturnType<typeof buildDemoFollowUp>;
type Review = {
  tasks: ReviewTask[];
  attemptedSave: boolean;
  savedDraft: FollowUp | null;
  needsSave: boolean;
};
type CoverageMetric = "owner" | "due" | "source";

const picker = element<HTMLElement>("sample-picker");
const notes = element<HTMLElement>("source-notes");
const editSource = element<HTMLButtonElement>("edit-source");
const editorPanel = element("editor");
const examplesButton = element("examples");
const customButton = element("custom");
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
const metricTasks = element<HTMLElement>("metric-tasks");
const metricOwners = element<HTMLElement>("metric-owners");
const metricDeadlines = element<HTMLElement>("metric-deadlines");
const metricNeedsDetail = element<HTMLElement>("metric-needs-detail");
const chartSummary = element<HTMLElement>("chart-summary");
const workflowStep = element<HTMLElement>("workflow-step");
const sampleName = element<HTMLElement>("sample-name");
const insightsStatus = element<HTMLElement>("insights-status");
const chartButtons = {
  owner: element<HTMLButtonElement>("chart-owners"),
  due: element<HTMLButtonElement>("chart-deadlines"),
  source: element<HTMLButtonElement>("chart-source"),
};
const chartMetrics = ["owner", "due", "source"] as const;

let selected: Transcript;
let lastExample = samples[0];
const reviews = new Map<string, Review>();
let nextTaskId = 0;

function clearPreview() {
  followUpPanel.hidden = true;
  copyStatus.textContent = "";
}

function savedMessage(count: number) {
  return `Saved ${count} ${count === 1 ? "task" : "tasks"} in this tab.`;
}

const refreshDraftMessage = "Checklist changed. Save it again to refresh the follow-up.";

function reportEdit(review: Review) {
  review.needsSave = true;
  clearPreview();
  const message = review.savedDraft ? refreshDraftMessage : "";
  if (reviewStatus.textContent !== message) reviewStatus.textContent = message;
  insightsStatus.textContent = "";
}

function fieldId(id: number, name: keyof ExtractedItem) {
  return `task-${id}-${name}`;
}

function hasCoverage(task: ReviewTask, metric: CoverageMetric) {
  if (metric === "source") return Boolean(task.sourceQuote);
  return Boolean(task[metric]?.trim()) && !reviewFieldError(metric, task[metric]);
}

function updateCount(counter: HTMLElement, value: number) {
  if (counter.textContent === String(value)) return;
  counter.textContent = String(value);
  counter.classList.add("updated");
  counter.onanimationend = () => counter.classList.remove("updated");
}

function renderDashboard({ tasks, savedDraft, needsSave }: Review) {
  const total = tasks.length;
  const coverage = {
    owner: tasks.filter((task) => hasCoverage(task, "owner")).length,
    due: tasks.filter((task) => hasCoverage(task, "due")).length,
    source: tasks.filter((task) => hasCoverage(task, "source")).length,
  };
  const complete = tasks.filter((task) => hasCoverage(task, "owner") && hasCoverage(task, "due")).length;
  updateCount(metricTasks, total);
  updateCount(metricOwners, coverage.owner);
  updateCount(metricDeadlines, coverage.due);
  updateCount(metricNeedsDetail, total - complete);
  chartSummary.textContent = total
    ? `${complete} of ${total} tasks ${complete === 1 ? "has" : "have"} both an owner and a deadline.`
    : "Add a task to see its coverage.";
  const saved = Boolean(savedDraft && !needsSave);
  workflowStep.classList.toggle("saved", saved);
  workflowStep.textContent = saved ? "Checklist saved" : "In review";

  for (const metric of chartMetrics) {
    const button = chartButtons[metric];
    const fill = button.querySelector<HTMLElement>(".bar-fill");
    const value = button.querySelector<HTMLElement>(".bar-value");
    const count = coverage[metric];
    if (fill) fill.style.width = `${total ? count / total * 100 : 0}%`;
    if (value) value.textContent = `${count} / ${total}`;
  }
}

const metricNames = { owner: "an owner", due: "a deadline", source: "a source quote" };

function inspectMetric(metric: CoverageMetric) {
  const review = reviews.get(selected.id);
  const tasks = review?.tasks ?? [];
  const first = tasks[0];
  if (!first) {
    insightsStatus.textContent = "Add a task to review its details.";
    return;
  }

  const missing = tasks.findIndex((task) => !hasCoverage(task, metric));
  const index = Math.max(0, missing);
  const task = tasks[index];
  const field = metric === "source" ? "title" : metric;
  const detail = metricNames[metric];
  element(fieldId(task.id, field)).focus();

  if (metric === "source") {
    insightsStatus.textContent = missing >= 0
      ? `Task ${index + 1} has no source quote. Tasks added during review have no source quote.`
      : "Every task has a source quote. The quote is below the first task’s fields.";
    return;
  }

  insightsStatus.textContent = missing >= 0
    ? `Task ${index + 1} needs ${detail}.`
    : `Every task has ${detail}. The first task’s field is selected.`;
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
  input.spellcheck = false;
  field.append(label);
  let titleMirror: HTMLSpanElement | undefined;

  if (input instanceof HTMLTextAreaElement) {
    input.rows = 1;
    input.required = true;
    const wrapper = document.createElement("div");
    titleMirror = document.createElement("span");
    titleMirror.setAttribute("aria-hidden", "true");
    titleMirror.textContent = `${input.value} `;
    wrapper.className = "title-editor";
    wrapper.append(titleMirror, input);
    field.append(wrapper);
  } else {
    input.type = "text";
    field.append(input);
  }

  input.addEventListener("input", () => {
    if (titleMirror) titleMirror.textContent = `${input.value} `;
    if (name === "title") task.title = input.value;
    else task[name] = input.value || null;
    reportEdit(review);
    showFieldErrors(review);
    renderDashboard(review);
  });
  field.append(helper);
  return field;
}

function focusTitle(id?: number) {
  const target = id === undefined ? addButton : document.getElementById(fieldId(id, "title"));
  target?.focus();
}

// A single sentence can yield several actions. Cycle through them without
// duplicating the quoted text or losing unrecognized lines between quotes.
function linkTranscript(text: string, tasks: ReviewTask[]) {
  const ranges: { start: number; end: number; ids: number[]; first: number }[] = [];
  for (const [index, { sourceQuote, sourceStart: start, id }] of tasks.entries()) {
    if (!sourceQuote || start === null) continue;
    const previous = ranges.at(-1);
    const end = start + sourceQuote.length;
    if (previous && start < previous.end) {
      previous.start = Math.min(previous.start, start);
      previous.ids.push(id);
      previous.end = Math.max(previous.end, end);
    } else {
      ranges.push({ start, end, ids: [id], first: index + 1 });
    }
  }

  const fragment = document.createDocumentFragment();
  let cursor = 0;
  for (const { start, end, ids, first } of ranges) {
    const link = document.createElement("button");
    link.type = "button";
    link.className = "quote-link";
    link.textContent = text.slice(start, end);
    link.title = ids.length === 1 ? `Review task ${first}`
      : `Review tasks ${first}–${first + ids.length - 1}. Select again for the next task.`;
    link.setAttribute("aria-controls", ids.map((id) => fieldId(id, "title")).join(" "));
    let next = 0;
    link.addEventListener("click", () => focusTitle(ids[next++ % ids.length]));
    fragment.append(text.slice(cursor, start), link);
    cursor = end;
  }
  fragment.append(text.slice(cursor));
  notes.replaceChildren(fragment);
}

function renderTasks(review: Review) {
  const { tasks } = review;
  linkTranscript(selected.text, tasks);
  taskList.replaceChildren();
  taskCount.textContent = `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}${tasks.length === MAX_TASKS ? " · limit reached" : ""}`;
  addButton.disabled = tasks.length >= MAX_TASKS;
  saveButton.disabled = tasks.length === 0;
  renderDashboard(review);
  if (tasks.length === 0) {
    const message = document.createElement("p");
    message.className = "review-empty";
    message.textContent = "No tasks yet. Add one below or edit the notes to include a clear action.";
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
      reportEdit(review);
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

function setMode(mode: "examples" | "editor" | "custom") {
  const editing = mode === "editor";
  const examples = mode === "examples";
  examplesButton.setAttribute("aria-pressed", String(examples));
  customButton.setAttribute("aria-pressed", String(!examples));
  element("example-list").hidden = !examples;
  element("results").hidden = editing;
  editorPanel.hidden = !editing;
  reviewSection.hidden = editing;
  const target = nav[1];
  target.href = editing ? "#preview" : "#review";
  target.textContent = editing ? "Preview" : "Checklist";
  clearPreview();
  markSection();
}

function showSample(sample: Transcript) {
  selected = sample;
  if (sample.draftSource === "local") {
    setMode("custom");
    editSource.textContent = "Edit notes";
    element("case-tip").textContent = "Select an underlined quote to jump to its task.";
  } else {
    lastExample = sample;
    setMode("examples");
    editSource.textContent = "Edit a copy";
    element("case-tip").textContent = sample.tip;
  }
  sampleName.textContent = sample.name;
  notes.parentElement!.scrollTop = 0;
  insightsStatus.textContent = "";
  let review = reviews.get(sample.id);
  if (!review) {
    const tasks = previewWithOffsets(sample.text).map((item) => ({ ...item, id: ++nextTaskId }));
    review = { tasks, attemptedSave: false, savedDraft: null, needsSave: false };
    reviews.set(sample.id, review);
  }
  reviewPanel.hidden = false;
  renderTasks(review);

  if (review.savedDraft && !review.needsSave) {
    reviewStatus.textContent = savedMessage(review.savedDraft.items.length);
    showFollowUp(review.savedDraft);
    return;
  }

  reviewStatus.textContent = review.savedDraft ? refreshDraftMessage : "";
  clearPreview();
}

function showFollowUp(draft: FollowUp) {
  element("draft-origin").textContent = selected.draftSource === "local"
    ? "Built in your browser from the reviewed tasks and their missing details."
    : selected.draftSource === "example" ? "Example follow-up with your reviewed checklist."
    : "Recorded Gemma 4 E4B example with your reviewed checklist.";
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

const motion = element<HTMLButtonElement>("motion");
motion.hidden = false;
motion.addEventListener("click", () => {
  const paused = motion.closest(".intro-art")?.classList.toggle("paused");
  motion.setAttribute("aria-label", paused ? "Play animation" : "Pause animation");
});

for (const button of document.querySelectorAll<HTMLButtonElement>("[data-jump]")) {
  button.addEventListener("click", () => {
    const kind = button.dataset.jump;
    const tasks = reviews.get(selected.id)?.tasks;
    if (!tasks?.length) return focusTitle();
    if (kind === "owner" || kind === "due") return inspectMetric(kind);
    if (kind === "details") {
      const task = tasks.find((item) => !hasCoverage(item, "owner") || !hasCoverage(item, "due"));
      if (task) {
        const missing = hasCoverage(task, "owner") ? "due" : "owner";
        element(fieldId(task.id, missing)).focus();
        return;
      }
    }
    element("review-heading").focus();
  });
}

const nav = document.querySelectorAll<HTMLAnchorElement>(".top-nav a");
const reviewSection = element("review");
let activeSection = "";
function markSection() {
  const section = editorPanel.hidden ? reviewSection : element("preview");
  const current = section.getBoundingClientRect().top < window.innerHeight * 0.45 ? nav[1].hash : "#overview";
  if (current === activeSection) return;
  activeSection = current;
  for (const link of nav) {
    if (link.hash === current) link.setAttribute("aria-current", "location");
    else link.removeAttribute("aria-current");
  }
}

showSample(samples[0]);
markSection();
window.addEventListener("scroll", markSection, { passive: true });
window.addEventListener("resize", markSection);

const editor = setupEditor({
  start: () => setMode("editor"),
  review: (source) => {
    showSample(source);
    if (reviews.get(source.id)?.tasks.length) {
      element("review-heading").focus({ preventScroll: true });
      reviewSection.scrollIntoView({ block: "start" });
    } else {
      focusTitle();
    }
  },
  discard: () => {
    reviews.delete("custom");
    if (selected.draftSource === "local") {
      selected = lastExample;
      notes.replaceChildren();
      taskList.replaceChildren();
    }
    draftItems.replaceChildren();
    questionList.replaceChildren();
  },
});

function openExamples() {
  showSample(lastExample);
  element("overview").scrollIntoView({ block: "start" });
  picker.querySelector<HTMLInputElement>("input:checked")?.focus({ preventScroll: true });
}

element("write-notes").addEventListener("click", editor.open);
element("explore").addEventListener("click", openExamples);
examplesButton.addEventListener("click", openExamples);
customButton.addEventListener("click", editor.open);
editSource.addEventListener("click", () => {
  if (selected.draftSource === "local") editor.open();
  else editor.copyExample(selected.text);
});

for (const metric of chartMetrics) {
  chartButtons[metric].addEventListener("click", () => inspectMetric(metric));
}

addButton.addEventListener("click", () => {
  const review = reviews.get(selected.id);
  if (!review || review.tasks.length >= MAX_TASKS) return;
  const id = ++nextTaskId;
  review.tasks.push({ id, title: "", owner: null, due: null, sourceQuote: null, sourceStart: null });
  reportEdit(review);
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
  review.savedDraft = buildDemoFollowUp(selected, reviewed);
  review.needsSave = false;
  reviewStatus.textContent = savedMessage(reviewed.length);
  renderDashboard(review);
  showFollowUp(review.savedDraft);
  element("follow-up-heading").focus();
});

copyButton.addEventListener("click", async () => {
  const review = reviews.get(selected.id);
  const draft = review?.savedDraft;
  if (!draft || review.needsSave) return;
  let message: string;
  try {
    await navigator.clipboard.writeText(formatDemoFollowUp(draft));
    message = "Draft copied.";
  } catch {
    message = "Clipboard unavailable. You can select and copy the draft text.";
  }
  if (reviews.get(selected.id) === review && review.savedDraft === draft && !review.needsSave) {
    copyStatus.textContent = message;
  }
});
