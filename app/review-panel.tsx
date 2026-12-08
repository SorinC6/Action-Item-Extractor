"use client";

import { useEffect, useRef } from "react";
import {
  MAX_TASK_FIELD_LENGTH,
  MAX_TASK_TITLE_LENGTH,
  MAX_TASKS,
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

export default function ReviewPanel({ text, tasks, saving, error, onChange, onBack, onSave }: Props) {
  const heading = useRef<HTMLHeadingElement>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const titleFields = useRef(new Map<string, HTMLInputElement>());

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

  return (
    <section className="panel review-panel" aria-labelledby="review-heading">
      <div className="panel-heading">
        <h2 id="review-heading" ref={heading} tabIndex={-1}>Review action items</h2>
      </div>
      <details className="review-original">
        <summary>Original notes</summary>
        <p>{text}</p>
      </details>

      <form onSubmit={(event) => {
        event.preventDefault();
        onSave();
      }}>
        {tasks.length === 0 && <p className="review-empty">No tasks to review. Add a task or save the notes on their own.</p>}
        <div className="review-tasks">
          {tasks.map((task, index) => (
            <fieldset key={task.id} className="review-task" disabled={saving}>
              <legend>Task {index + 1}</legend>
              <div className="review-task-header">
                <label htmlFor={`review-title-${task.id}`}>Task title</label>
                <button
                  type="button"
                  className="text-button review-remove"
                  aria-label={`Remove task ${index + 1}`}
                  onClick={() => removeTask(task.id)}
                >
                  Remove
                </button>
              </div>
              <input
                id={`review-title-${task.id}`}
                ref={(input) => {
                  if (input) titleFields.current.set(task.id, input);
                  else titleFields.current.delete(task.id);
                }}
                required
                maxLength={MAX_TASK_TITLE_LENGTH}
                value={task.title}
                onChange={(event) => editTask(task.id, "title", event.target.value)}
              />
              <div className="review-fields">
                <label>
                  Owner
                  <input
                    value={task.owner ?? ""}
                    placeholder="Unassigned"
                    maxLength={MAX_TASK_FIELD_LENGTH}
                    onChange={(event) => editTask(task.id, "owner", event.target.value)}
                  />
                </label>
                <label>
                  Deadline
                  <input
                    value={task.due ?? ""}
                    placeholder="No due date"
                    maxLength={MAX_TASK_FIELD_LENGTH}
                    onChange={(event) => editTask(task.id, "due", event.target.value)}
                  />
                </label>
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
          ))}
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
