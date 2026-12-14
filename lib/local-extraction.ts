import {
  MAX_TASKS as MAX_ITEMS,
  MAX_TASK_TITLE_LENGTH as MAX_TITLE_LENGTH,
  MAX_TASK_FIELD_LENGTH as MAX_FIELD_LENGTH,
  type ExtractedItem,
  type SuggestedItem,
} from "./contracts.ts";

const SHORT_QUOTE_LENGTH = 320;
const listMarker = /^(?:[-*+•]|\d+[.)])\s+/u;
const actionLabel = /^(?:action(?: item)?|task|todo|next step|follow-up):\s*/iu;
const assignment = /^(.+?)(?:\s*:\s*|\s+[—–-]\s+)(.+)$/u;
const commitment = /^(.+?)(?:\s+(?:will|(?:is|are|am) going to|(?:need|needs|agreed|promised) to)\s+|['’]ll\s+|['’](?:s|re|m) going to\s+)(.+)$/iu;
const reportedCommitment = /^(.+?)\s+(?:said|confirmed)\s+(he|she|they)(?:['’](?:d|ll)|\s+(?:would|will))\s+(.+)$/iu;
const request = /^(.+?),?\s+please\s+(?:actually\s+)?(.+)$/iu;
const unnamedCommitment = /^need to\s+(.+)$/iu;
const unnamedOwner = /^(?:i|we|you|he|she|they|somebody|someone|anyone|tbd|unassigned|unknown)$/iu;
const contextLabel = /^(?:agenda|background|blocker|context|decisions?|discussion|fyi|launch|(?:meeting )?notes?|release|risk|status|summary|topic|transcript|update)$/iu;
const personName = /^\p{Lu}[\p{L}\p{M}'’-]*(?: \p{Lu}[\p{L}\p{M}'’-]*){0,3}$/u;
const teamName = /^(?:everyone|(?:the )?[\p{L}\p{M}]+(?: [\p{L}\p{M}]+){0,3} team)$/iu;
const actionVerbs = [
  "add", "align", "allocate", "analy[sz]e", "arrange", "ask", "assign", "attach", "audit", "book", "build",
  "call", "capture", "check", "clean", "collect", "compare", "complete", "confirm", "contact", "coordinate",
  "create", "deliver", "deploy", "design", "discuss", "do", "document", "draft", "email", "estimate", "evaluate",
  "export", "file", "finali[sz]e", "find", "finish", "fix", "follow up", "forward", "get", "hold", "implement",
  "install", "investigate", "log", "look (?:at|into)", "make", "measure", "meet", "merge", "notify", "open", "order",
  "organize", "plan", "prepare", "publish", "pull", "read", "reconcile", "refactor", "refresh", "release",
  "remove", "reproduce", "request", "research", "reset", "resolve", "review", "run", "schedule", "send",
  "set up", "share", "sign off", "sort", "submit", "sync", "test", "track", "update", "upload",
  "validate", "verify", "write",
];
const actionVerb = new RegExp(`^(?:${actionVerbs.join("|")})\\s+\\S`, "iu");
const statusStatement = /^(?:\S+ (?:is|are|was|were|went|takes?|took|begins?|began|starts?|started|finished|ended|has|had)\b|call (?:w\/|with) .+, \d+ (?:min(?:utes?)?|hours?)\b)/iu;
const reportingClause = /, (?:(?:he|she|they|\p{Lu}[\p{L}\p{M}'’-]*(?: \p{Lu}[\p{L}\p{M}'’-]*){0,3}) )?(?:[Tt]hinks?|[Ss]ays?|[Ss]aid|[Bb]elieves?|[Nn]oted|[Rr]eported|[Mm]entioned)\b.*$/u;
const conditionLead = /^(?:if|unless|assuming|provided|once)\b/iu;
const conditionTail = /\s(?:if|unless|provided that|pending approval|once (?:approved|confirmed|ready))\b/iu;
const quotedText = String.raw`"[^"]*"|“[^”]*”`;
const quotedTextPattern = new RegExp(quotedText, "gu");
const sentencePattern = new RegExp(String.raw`(?:[^.!?"“”]|${quotedText}|[.!?](?!\s|$))+[.!?]?`, "gu");
const separators = new RegExp(String.raw`${quotedText}|,\s+|;\s+|\s+(?:--|[—–])\s+`, "gu");
const speakerPrompt = /^(\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s+)?([^:]+):\s+(.+)$/u;
const reportingSubject = /^(.+?)\s+(?:said|says|thinks?|noted|mentioned|raised|reported|reviewed|checked|presented|confirmed)\b/iu;
const embeddedSpeaker = /\b\p{Lu}[\p{L}\p{M}'’-]+\s+(?:said|says|told|asked|would|will|should|thinks?|agreed|promised)\b/u;
const focusedObject = /^(?:the )?([^,:;]{1,120}?)\s+(?:is|are)\s+(?:in|on|attached to)\s+(?:the|our|your|this)\s+\S[^,:;]*$/iu;
const topicQuestion = /^(?:they|we|i|you|[\p{L}]+) asked about\s+([^,:;]{1,120}?)(?:\s+again)?$/iu;
const reviewedObject = /^(.+?)\s+(?:reviewed|checked|presented)\s+((?:the|our)\s+[^,:;]{1,100})$/iu;
const namedBlocker = /\b(?:blocked on|waiting for|held up by)\s+([^,:;]{1,120})$/iu;
const blockerFollowUp = /^(.+?)\s+(?:is|are) (?:chasing|following up)(?:\s+(?:it|this|that))?,\s*said (?:he|she|they)(?:['’]d| would|['’]ll| will) have (?:an?|the) (?:answer|update|response)(.*)$/iu;
const missedMeeting = /^(?:i|we)\s+(?:missed|skipped)\s+(.+?(?:retro(?:spective)?|sync|meeting|review|demo|standup))(?:\s+again)?$/iu;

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

type NoteBlock = { text: string; start: number; end: number };

function* noteLines(text: string): Generator<NoteBlock> {
  let pending: NoteBlock | undefined;
  let fence: string | null = null;
  let nextStart = 0;
  for (const rawLine of text.split(/\r?\n/u)) {
    const start = nextStart;
    const end = start + rawLine.length;
    nextStart = end + (text.startsWith("\r\n", end) ? 2 : text[end] === "\n" ? 1 : 0);
    const line = rawLine.trim();
    const marker = /^(`{3,}|~{3,})/u.exec(line)?.[1];
    const wrapped = /^\s/u.test(rawLine) || (
      pending && !/[.!?]$/u.test(pending.text) && /^\p{Ll}/u.test(line) &&
      (!actionVerb.test(line) || /\bto$/iu.test(pending.text))
    );
    if (!fence && !marker && pending && line && wrapped && !listMarker.test(line) && !/^[>#]/u.test(line)) {
      pending.text += ` ${line}`;
      pending.end = end;
      continue;
    }

    if (pending) yield pending;
    pending = undefined;
    if (marker && !fence) {
      fence = marker;
    } else if (marker && fence && line === marker && marker.startsWith(fence)) {
      fence = null;
    } else if (!fence && line && !/^[>#]/u.test(line)) {
      pending = { text: line, start, end };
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

type Context = {
  speaker: string | null;
  previousSentence: string;
  previousClause: string;
  topics: string[];
};

function isConditional(text: string) {
  const action = text.replace(quotedTextPattern, "").replace(/^(check|confirm|verify) if\s+/iu, "$1 ");
  return conditionLead.test(action) || conditionTail.test(action);
}

function makeItem(rawAction: string, owner: string | null, topics: string[] = []): ExtractedItem | undefined {
  const action = rawAction
    .replace(/^(?:please(?: actually)?|let['’]s)\s+/iu, "")
    .replace(reportingClause, "")
    .replace(/\s+so (?:that )?(?:i|we|you|they) (?:know|can|could)\b.*$/iu, "")
    .replace(/[.!]+$/u, "")
    .trimEnd();
  if (!actionVerb.test(action) || statusStatement.test(action) || /^do not\b/iu.test(action) || isConditional(action)) return;

  const result = splitDeadline(action);
  const [topic] = topics;
  let title = result.action;
  if (topic && topics.every((entry) => entry.toLowerCase() === topic.toLowerCase())) {
    if (/\s(?:it|them|that)\s*$/iu.test(title)) {
      title = title.replace(/\s(?:it|them|that)\s*$/iu, () => ` ${topic}`);
    } else {
      const bareCheck = /^((?:check|confirm|verify) with [\p{L}]+(?: [\p{L}]+){0,3})( before (?:i|we|you|they)\b)/iu;
      title = title.replace(bareCheck, (_, check, timing) => `${check} about ${topic}${timing}`);
    }
  }
  if (title.length > MAX_TITLE_LENGTH) return;
  title = title.charAt(0).toUpperCase() + title.slice(1);
  return { title, owner, due: result.due };
}

function recentSpeaker(sentence: string) {
  const mention = reportingSubject.exec(sentence) ?? commitment.exec(sentence);
  if (!mention || !personName.test(mention[1])) return null;
  const namesOtherPerson = /\b(?:with|told|asked|from|to|and)\s+\p{Lu}[\p{L}\p{M}'’-]+|\b\p{Lu}[\p{L}\p{M}-]+['’]s\b/u;
  const rest = sentence.slice(mention[1].length);
  return embeddedSpeaker.test(rest) || namesOtherPerson.test(rest) ? null : parseOwner(mention[1]) ?? null;
}

function removeDeclinedScope(action: string) {
  return action.replace(/\s+but not\s+[^,;]+$/iu, "");
}

function parseAction(clause: string, context: Context, impliedOwner: string | null): ExtractedItem | undefined {
  const text = clause.replace(actionLabel, "").replace(/[.!]+$/u, "").trim();
  const { speaker, previousClause, previousSentence, topics } = context;
  const blocker = namedBlocker.exec(previousClause)?.[1];
  const followUp = blocker && blockerFollowUp.exec(text);
  if (followUp) {
    const owner = parseOwner(followUp[1]);
    if (owner) return makeItem(`Follow up on ${blocker}${followUp[2]}`, owner);
  }

  if (/^let['’]s not skip (?:it|that) again$/iu.test(text)) {
    const meeting = missedMeeting.exec(previousSentence)?.[1];
    if (meeting) return makeItem(`Hold ${meeting}`, null);
  }

  const reported = reportedCommitment.exec(text);
  if (reported) {
    const owner = parseOwner(reported[1]);
    if (owner && !isConditional(reported[3])) {
      return makeItem(removeDeclinedScope(reported[3]), /^they$/iu.test(reported[2]) ? null : owner, topics);
    }
  }

  for (const match of [assignment.exec(text), commitment.exec(text), request.exec(text)]) {
    if (!match) continue;
    const actor = match[1].replace(/,$/u, "").trim();
    let owner = parseOwner(actor);
    if (/^i$/iu.test(actor)) owner = speaker;
    if (/^(?:he|she)$/iu.test(actor)) owner = recentSpeaker(previousSentence);
    if (owner !== undefined) return makeItem(match[2], owner, topics);
  }

  const unnamed = unnamedCommitment.exec(text);
  return makeItem(unnamed?.[1] ?? text, unnamed || /^please\b/iu.test(text) ? null : impliedOwner, topics);
}

function* actionClauses(sentence: string) {
  let start = 0;
  let segmentStart = 0;
  for (const separator of sentence.matchAll(separators)) {
    if (/^["“]/u.test(separator[0])) continue;
    // To recognize a new clause we need only enough text for a name and a commitment phrase.
    const next = separator.index + separator[0].length;
    const precedingSegment = sentence.slice(segmentStart, separator.index).trim();
    segmentStart = next;
    if (conditionLead.test(precedingSegment)) continue;
    const rest = sentence.slice(next, next + MAX_FIELD_LENGTH + 80);
    const actor = (reportedCommitment.exec(rest) ?? request.exec(rest) ?? commitment.exec(rest))?.[1];
    if (!unnamedCommitment.test(rest) && (!actor || parseOwner(actor.replace(/,$/u, "").trim()) === undefined)) continue;
    yield sentence.slice(start, separator.index).trim();
    start = next;
  }
  yield sentence.slice(start).trim();
}

function normalizeObject(object: string) {
  return object.replace(/^(?:the|an?|our|their)\s+/iu, "").trim().toLowerCase();
}

function splitPartiallyAssignedTask(previous: ExtractedItem, current: ExtractedItem, clause: string) {
  if (previous.owner || !current.owner) return [previous, current] as const;

  const pair = /^(\S+) (.+?) and (.+)$/u.exec(previous.title);
  const scope = /^(\S+) (.+)$/u.exec(current.title);
  const declined = /\s+but not\s+([^,;.!?]+)[.!]?$/iu.exec(clause);
  if (!pair || !scope || !declined || !reportedCommitment.test(clause)) return [previous, current] as const;

  const [, acceptedVerb, object] = scope;
  const acceptedObject = normalizeObject(object);
  const declinedObject = normalizeObject(declined[1]);
  const [, verb, left, right] = pair;
  if (acceptedVerb !== verb && acceptedVerb !== "Do") return [previous, current] as const;
  const leftObject = normalizeObject(left);
  const rightObject = normalizeObject(right);
  const accepted = acceptedObject === leftObject && declinedObject === rightObject ? left :
    acceptedObject === rightObject && declinedObject === leftObject ? right : null;
  if (!accepted) return [previous, current] as const;

  const unassigned = { ...previous, title: `${verb} ${accepted === left ? right : left}` };
  const assigned = acceptedVerb === "Do" ? { ...current, title: `${verb} ${accepted}` } : current;
  return [unassigned, assigned] as const;
}

type BlockItem = { item: ExtractedItem; start: number; end: number };

function sameItem(item: ExtractedItem, comparison: ExtractedItem | undefined) {
  return item.title === comparison?.title && item.owner === comparison.owner && item.due === comparison.due;
}

function* blockItems(text: string, narrowQuotes: boolean): Generator<BlockItem> {
  const tagged = actionLabel.test(text) ? null : speakerPrompt.exec(text);
  const speaker = tagged ? parseOwner(tagged[2].trim()) ?? null : null;
  const content = speaker && tagged ? tagged[3] : text;
  const contentStart = text.length - content.length;
  const context: Context = { speaker, previousSentence: "", previousClause: "", topics: [] };
  let previousTopics: string[] = [];
  let previousSentenceStart: number | undefined;
  let impliedOwner = tagged?.[1] ? null : speaker;

  for (const match of content.matchAll(sentencePattern)) {
    const [sentence] = match;
    const sentenceOffset = contentStart + match.index;
    const sentenceStart = sentenceOffset + sentence.length - sentence.trimStart().length;
    const sentenceEnd = sentenceOffset + sentence.trimEnd().length;
    const source = sentence.trim().replace(/[.!]+$/u, "");
    const topics: string[] = [];
    let previousItem: BlockItem | undefined;
    let previousLocalClause = "";
    if (!source.endsWith("?") && !conditionLead.test(source)) {
      for (const clause of actionClauses(source)) {
        const reviewed = reviewedObject.exec(clause);
        const topic = focusedObject.exec(clause)?.[1] ?? topicQuestion.exec(clause)?.[1] ??
          (reviewed && recentSpeaker(clause) && !/\b(?:and|or|on|at|before|by|with)\b/iu.test(reviewed[2]) ? reviewed[2] : null);
        if (topic) topics.push(topic);
        context.topics = [...topics, ...previousTopics];
        const item = parseAction(clause, context, impliedOwner);
        let current: BlockItem | undefined;
        if (item) {
          let start = 0;
          if (narrowQuotes && previousSentenceStart !== undefined) {
            // Ask the same parser which context is needed before shortening a long quote.
            const needsTurn = speaker === item.owner && speaker !== null &&
              !sameItem(item, parseAction(clause, { ...context, speaker: null }, null));
            const localContext = { ...context, previousSentence: "", previousClause: previousLocalClause, topics };
            if (!needsTurn) start = sameItem(item, parseAction(clause, localContext, impliedOwner))
              ? sentenceStart : previousSentenceStart;
          }
          current = { item, start, end: sentenceEnd };
        }
        impliedOwner = null;
        if (previousItem && current) {
          [previousItem.item, current.item] = splitPartiallyAssignedTask(previousItem.item, current.item, clause);
        }
        if (previousItem) yield previousItem;
        previousItem = current;
        context.previousClause = clause;
        previousLocalClause = clause;
      }
      if (previousItem) yield previousItem;
    } else {
      context.previousClause = "";
    }

    impliedOwner = null;
    context.previousSentence = source.endsWith("?") ? "" : source;
    previousTopics = topics;
    previousSentenceStart = previousSentenceStart === undefined ? 0 : sentenceStart;
  }
}

function* localItems(text: string, withQuotes: boolean) {
  const seen = new Set<string>();
  for (const block of noteLines(text)) {
    const normalized = block.text.replace(listMarker, "").replace(/\s+/gu, " ");
    if (/^\[[xX]\]\s/u.test(normalized)) continue;
    const content = normalized.replace(/^\[ \]\s+/u, "");
    for (const candidate of blockItems(content, withQuotes && block.end - block.start > SHORT_QUOTE_LENGTH)) {
      const { item } = candidate;
      const key = JSON.stringify([item.title, item.owner, item.due]).toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      yield { ...candidate, block, contentOffset: normalized.length - content.length };
      if (seen.size === MAX_ITEMS) return;
    }
  }
}

function quoteRange(rawBlock: string, start: number, end: number, contentOffset: number) {
  if (rawBlock.length <= SHORT_QUOTE_LENGTH) return { from: 0, to: rawBlock.length };

  const trimmedStart = rawBlock.trimStart();
  const rawContent = trimmedStart.replace(listMarker, "");
  const rawPrefixLength = rawBlock.length - rawContent.length;

  function rawOffset(offset: number) {
    const normalizedOffset = contentOffset + offset;
    let reduction = 0;
    for (const space of rawContent.matchAll(/\s+/gu)) {
      if (space.index - reduction >= normalizedOffset) break;
      reduction += space[0].length - 1;
    }
    return rawPrefixLength + normalizedOffset + reduction;
  }

  return { from: start === 0 ? 0 : rawOffset(start), to: rawOffset(end) };
}

export function extractLocalItems(text: string): ExtractedItem[] {
  return Array.from(localItems(text, false), ({ item }) => item);
}

// Keep exact offsets for editor selection, even if the same words also occur
// in a quoted email, completed task or code block earlier in the transcript.
export function previewWithOffsets(text: string) {
  return Array.from(localItems(text, true), ({ item, block, start, end, contentOffset }) => {
    const { from, to } = quoteRange(text.slice(block.start, block.end), start, end, contentOffset);
    const sourceStart = block.start + from;
    return { ...item, sourceStart, sourceQuote: text.slice(sourceStart, block.start + to) };
  });
}

export function previewLocalItems(text: string): SuggestedItem[] {
  return previewWithOffsets(text).map(({ title, owner, due, sourceQuote }) => ({ title, owner, due, sourceQuote }));
}
