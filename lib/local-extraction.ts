import type { ExtractedItem } from "./contracts";

const MAX_ITEMS = 40;
const MAX_TITLE_LENGTH = 240;
const MAX_FIELD_LENGTH = 120;
const listMarker = /^(?:[-*+•]|\d+[.)])\s+/u;
const actionLabel = /^(?:action(?: item)?|task|todo|next step|follow-up):\s*/iu;
const assignment = /^(.+?)(?:\s*:\s*|\s+[—–-]\s+)(.+)$/u;
const commitment = /^(.+?)(?:\s+(?:will|(?:is|are|am) going to|(?:need|needs|agreed|promised) to)\s+|['’]ll\s+|['’](?:s|re|m) going to\s+)(.+)$/iu;
const unnamedOwner = /^(?:i|we|you|he|she|they|somebody|someone|anyone|tbd|unassigned|unknown)$/iu;
const contextLabel = /^(?:agenda|background|blocker|context|decision|discussion|launch|notes?|release|risk|status|summary|topic|update)$/iu;
const personName = /^\p{Lu}[\p{L}\p{M}'’-]*(?: \p{Lu}[\p{L}\p{M}'’-]*){0,3}$/u;
const teamName = /^(?:everyone|(?:the )?[\p{L}\p{M}]+(?: [\p{L}\p{M}]+){0,3} team)$/iu;
const actionVerbs = [
  "add", "align", "allocate", "analy[sz]e", "arrange", "ask", "assign", "audit", "book", "build",
  "call", "capture", "check", "clean", "collect", "compare", "complete", "confirm", "contact", "coordinate",
  "create", "deliver", "deploy", "design", "discuss", "document", "draft", "email", "estimate", "evaluate",
  "export", "file", "finali[sz]e", "find", "finish", "fix", "follow up", "get", "hold", "implement",
  "install", "investigate", "look (?:at|into)", "make", "measure", "meet", "merge", "notify", "open", "order",
  "organize", "plan", "prepare", "publish", "pull", "read", "reconcile", "refactor", "refresh", "release",
  "remove", "reproduce", "request", "research", "reset", "resolve", "review", "run", "schedule", "send",
  "set up", "share", "sign off", "sort", "submit", "sync", "test", "track", "update", "upload",
  "validate", "verify", "write",
];
const actionVerb = new RegExp(`^(?:${actionVerbs.join("|")})\\s+\\S`, "iu");
const statusStatement = /^(?:\S+ (?:is|are|was|were|went|takes?|took|begins?|began|starts?|started|finished|ended|has|had)\b|call (?:w\/|with) .+, \d+ (?:min(?:utes?)?|hours?)\b)/iu;
const reportingClause = /, (?:(?:he|she|they|\p{Lu}[\p{L}\p{M}'’-]*(?: \p{Lu}[\p{L}\p{M}'’-]*){0,3}) )?(?:[Tt]hinks?|[Ss]ays?|[Ss]aid|[Bb]elieves?|[Nn]oted|[Rr]eported|[Mm]entioned)\b.*$/u;

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const monthNames = MONTHS.map((month) =>
  month.length === 3 ? month : `${month.slice(0, 3)}(?:${month.slice(3)})?`,
).join("|");
const monthDate = `(${monthNames}) (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?`;
const calendarDate = new RegExp(`^${monthDate}$`, "iu");
const weekday = "(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)";
const dueDate = [
  "\\d{4}-\\d{2}-\\d{2}",
  monthDate,
  `(?:(?:this|next) )?${weekday}`,
  "(?:this|next) (?:week|month|quarter|year)",
  "(?:the )?end of (?:the |this |next )?(?:day|week|month|quarter|year)",
  "close of business",
  "today|tomorrow|EOD|EOW|COB",
].join("|");
const deadlineSuffix = new RegExp(` (by |before |(?:[—–|;] )?due:\\s*)(${dueDate})$`, "iu");

function* noteLines(text: string): Generator<string> {
  let pending = "";
  let fence: string | null = null;
  for (const rawLine of text.split(/\r?\n/u)) {
    const line = rawLine.trim();
    const marker = /^(`{3,}|~{3,})/u.exec(line)?.[1];
    const wrapped = /^\s/u.test(rawLine) || (
      !/[.!?]$/u.test(pending) && /^\p{Ll}/u.test(line) &&
      (!actionVerb.test(line) || /\bto$/iu.test(pending))
    );
    if (!fence && !marker && pending && line && wrapped && !listMarker.test(line) && !/^[>#]/u.test(line)) {
      pending += ` ${line}`;
      continue;
    }

    if (pending) yield pending;
    pending = "";
    if (marker && !fence) {
      fence = marker;
    } else if (marker && fence && line === marker && marker.startsWith(fence)) {
      fence = null;
    } else if (!fence && !/^[>#]/u.test(line)) {
      pending = line;
    }
  }
  if (pending) yield pending;
}

function parseOwner(text: string): string | null | undefined {
  if (unnamedOwner.test(text)) return null;
  if (text.length > MAX_FIELD_LENGTH || contextLabel.test(text)) return undefined;
  if (personName.test(text) || teamName.test(text) || /^@[\p{L}\p{N}_][\p{L}\p{N}_.-]*$/u.test(text)) {
    return text;
  }
  return undefined;
}

function calendarDay(year: number, month: number, day: number): string | null {
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return null;
  }
  return [String(year).padStart(4, "0"), String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
}

function splitDeadline(text: string): { action: string; due: string | null } {
  const suffix = deadlineSuffix.exec(text);
  if (!suffix) return { action: text, due: null };
  const [, label, phrase] = suffix;
  let due: string | null = /due:/iu.test(label) ? phrase : label + phrase;
  if (/^\d{4}-\d{2}-\d{2}$/u.test(phrase)) {
    const [year, month, day] = phrase.split("-").map(Number);
    due = calendarDay(year, month, day);
  } else {
    const date = calendarDate.exec(phrase);
    if (date) {
      const [, monthName, day, year] = date;
      const month = MONTHS.findIndex((entry) => entry.toLowerCase().startsWith(monthName.toLowerCase())) + 1;
      // Use a leap year to validate a day when the note omits the year.
      const value = calendarDay(year ? Number(year) : 2000, month, Number(day));
      due = value && (year ? value : due);
    }
  }
  return due ? { action: text.slice(0, suffix.index), due } : { action: text, due: null };
}

function parseAction(sentence: string): ExtractedItem | undefined {
  if (sentence.endsWith("?")) return;
  let action = sentence.trim().replace(actionLabel, "");
  let owner = null;
  const assigned = assignment.exec(action);
  const committed = commitment.exec(action);
  for (const match of [assigned, committed]) {
    if (!match) continue;
    const person = parseOwner(match[1].trim());
    if (person === undefined) continue;
    owner = person;
    action = match[2].trim();
    break;
  }

  action = action
    .replace(/^(?:please|let['’]s)\s+/iu, "")
    .replace(reportingClause, "")
    .replace(/[.!]+$/u, "")
    .trimEnd();
  if (!actionVerb.test(action) || statusStatement.test(action) || /(?:,\s*| only )(?:if|unless)\b/iu.test(action)) return;
  const result = splitDeadline(action);
  if (result.action.length > MAX_TITLE_LENGTH) return;
  const title = result.action.charAt(0).toUpperCase() + result.action.slice(1);
  return { title, owner, due: result.due };
}

export function extractLocalItems(text: string): ExtractedItem[] {
  const items: ExtractedItem[] = [];
  const seen = new Set<string>();
  for (const line of noteLines(text)) {
    const content = line.replace(listMarker, "").replace(/\s+/gu, " ");
    if (/^\[[xX]\]\s/u.test(content)) continue;
    // Keep sentences inside a quoted passage together. A quotation by itself is not a task.
    const sentences = content.replace(/^\[ \]\s+/u, "").match(/(?:[^.!?"“”]|"[^"]*"|“[^”]*”|[.!?](?!\s|$))+[.!?]?/gu) ?? [];
    for (const sentence of sentences) {
      const item = parseAction(sentence.trim());
      if (!item) continue;
      const key = JSON.stringify([item.title, item.owner, item.due]).toLowerCase();
      if (seen.has(key)) continue;
      items.push(item);
      if (items.length === MAX_ITEMS) return items;
      seen.add(key);
    }
  }
  return items;
}
