"use client";

import { useEffect, useRef, useState } from "react";
import {
  MAX_TASKS,
  REVIEW_FIELDS,
  reviewFieldError,
  type ExtractedItem,
} from "../lib/contracts";

export type ReviewTask = ExtractedItem & {
  id: string;
  sourceQuote: string | null;
};

type Props = {
  text: string;
  tasks: ReviewTask[];
  saving: boolean;
  error: string;
  onChange: (tasks: ReviewTask[]) => void;
  onBack: () => void;
  onSave: () => void;
};

const supportingFields = [
  { field: "owner", label: "Owner", placeholder: "Unassigned" },
  { field: "due", label: "Deadline", placeholder: "No due date" },
] as const;

function fieldId(id: string, field: keyof ExtractedItem) {
  return `review-${field}-${id}`;
}

export default function ReviewPanel({ text, tasks, saving, error, onChange, onBack, onSave }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const titleFields = useRef(new Map<string, HTMLTextAreaElement>());
  const [saveAttempted, setSaveAttempted] = useState(false);

  const invalidTask = tasks.find((task) => REVIEW_FIELDS.some((field) => reviewFieldError(field, task[field])));

  useEffect(() => {
    heading.current?.focus();
  }, []);

  function editTask(id: string, field: keyof ExtractedItem, value: string) {
    onChange(tasks.map((task) => task.id === id ? { ...task, [field]: value } : task));
  }

  function addTask() {
    if (tasks.length >= MAX_TASKS) return;
    const id = crypto.randomUUID();
    onChange([...tasks, { id, title: "", owner: null, due: null, sourceQuote: null }]);
    requestAnimationFrame(() => titleFields.current.get(id)?.focus());
  }

  function removeTask(id: string) {
    const index = tasks.findIndex((task) => task.id === id);
    const nextTask = tasks[index + 1] ?? tasks[index - 1];
    onChange(tasks.filter((task) => task.id !== id));
    requestAnimationFrame(() => {
      const field = nextTask && titleFields.current.get(nextTask.id);
      (field || addButton.current)?.focus();
    });
  }

  function visibleError(task: ReviewTask, field: keyof ExtractedItem) {
    const value = task[field];
    return saveAttempted || value?.trim() ? reviewFieldError(field, value) : "";
  }

  return (
    <section className="panel review-panel" aria-labelledby="review-heading">
      <div className="panel-heading">
        <h2 id="review-heading" ref={heading} tabIndex={-1}>Review action items</h2>
      </div>
      <details className="review-original">
        <summary>Original notes</summary>
        <p>{text}</p>
      </details>

      <form noValidate onSubmit={(event) => {
        event.preventDefault();
        if (saving) return;
        if (invalidTask) {
          setSaveAttempted(true);
          const invalidField = REVIEW_FIELDS.find((field) => reviewFieldError(field, invalidTask[field]));
          if (invalidField) {
            requestAnimationFrame(() => document.getElementById(fieldId(invalidTask.id, invalidField))?.focus());
          }
          return;
        }
        onSave();
      }}>
        {saveAttempted && invalidTask && <p className="message error review-validation" role="alert">Fix the highlighted fields before saving.</p>}
        {tasks.length === 0 && <p className="review-empty">No tasks to review. Add a task or save the notes on their own.</p>}
        <div className="review-tasks">
          {tasks.map((task, index) => {
            const titleId = fieldId(task.id, "title");
            const titleError = visibleError(task, "title");
            return (
              <fieldset key={task.id} className="review-task" disabled={saving}>
                <legend>Task {index + 1}</legend>
                <div className="review-task-header">
                  <label htmlFor={titleId}>Task title</label>
                  <button
                    type="button"
                    className="text-button review-remove"
                    aria-label={`Remove task ${index + 1}`}
                    onClick={() => removeTask(task.id)}
                  >
                    Remove
                  </button>
                </div>
                <div className="review-title-editor">
                  <textarea
                    id={titleId}
                    ref={(input) => {
                      if (input) titleFields.current.set(task.id, input);
                      else titleFields.current.delete(task.id);
                    }}
                    rows={1}
                    required
                    value={task.title}
                    placeholder="Describe the action"
                    aria-invalid={Boolean(titleError) || undefined}
                    aria-describedby={titleError ? `${titleId}-error` : undefined}
                    onChange={(event) => editTask(task.id, "title", event.target.value)}
                  />
                  <span className="review-title-mirror" aria-hidden="true">{task.title} </span>
                </div>
                {titleError && <p id={`${titleId}-error`} className="review-field-error">{titleError}</p>}
                <div className="review-fields">
                  {supportingFields.map(({ field, label, placeholder }) => {
                    const id = fieldId(task.id, field);
                    const fieldError = visibleError(task, field);
                    return (
                      <div className="review-field" key={field}>
                        <label htmlFor={id}>{label}</label>
                        <input
                          id={id}
                          value={task[field] ?? ""}
                          placeholder={placeholder}
                          aria-invalid={Boolean(fieldError) || undefined}
                          aria-describedby={fieldError ? `${id}-error` : undefined}
                          onChange={(event) => editTask(task.id, field, event.target.value)}
                        />
                        {fieldError && <p id={`${id}-error`} className="review-field-error">{fieldError}</p>}
                      </div>
                    );
                  })}
                </div>
                {task.sourceQuote === null ? (
                  <p className="review-source-label">Added manually</p>
                ) : (
                  <figure className="review-evidence">
                    <figcaption className="review-source-label">Source quote</figcaption>
                    <blockquote>{task.sourceQuote}</blockquote>
                  </figure>
                )}
              </fieldset>
            );
          })}
        </div>

        <div className="review-add">
          <button
            type="button"
            ref={addButton}
            className="secondary-button"
            disabled={saving || tasks.length >= MAX_TASKS}
            onClick={addTask}
          >
            Add task
          </button>
          {tasks.length >= MAX_TASKS && <p>Up to {MAX_TASKS} tasks per note.</p>}
        </div>

        {error && <p className="message error" role="alert">{error}</p>}
        <div className="review-footer">
          <button type="button" className="text-button" disabled={saving} onClick={onBack}>
            Back to notes
          </button>
          <button type="submit" className="primary-button" disabled={saving}>
            {saving ? "Saving…" : tasks.length ? "Save checklist" : "Save note"}
            {saving && <span className="spinner" aria-hidden="true" />}
          </button>
        </div>
      </form>
    </section>
  );
}
