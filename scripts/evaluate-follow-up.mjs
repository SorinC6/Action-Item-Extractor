import { performance } from "node:perf_hooks";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { FollowUpError, followUpQuestionsSchema, generateFollowUp } from "../lib/follow-up-model.ts";
import { completionBody, startProvider } from "../tests/provider-fixture.mjs";

const cases = [
  {
    name: "Complete checklist",
    items: [
      { id: "00000000-0000-4000-8000-000000000001", title: "Review the sample release notes", owner: "Ana", due: "Friday" },
      { id: "00000000-0000-4000-8000-000000000002", title: "Check example accessibility labels", owner: "Jo", due: "Monday" },
    ],
  },
  {
    name: "Missing owner",
    items: [
      { id: "00000000-0000-4000-8000-000000000003", title: "Prepare a sample walkthrough", owner: null, due: "Thursday" },
    ],
  },
  {
    name: "Missing deadline",
    items: [
      { id: "00000000-0000-4000-8000-000000000004", title: "Check the example export", owner: "Lee", due: null },
      { id: "00000000-0000-4000-8000-000000000005", title: "Refresh the sample screenshots", owner: "Noor", due: "Tuesday" },
    ],
  },
  {
    name: "Mixed missing fields",
    items: [
      { id: "00000000-0000-4000-8000-000000000006", title: "Amend the example checklist", owner: null, due: "Friday" },
      { id: "00000000-0000-4000-8000-000000000007", title: "Run the sample import", owner: "Sam", due: null },
      { id: "00000000-0000-4000-8000-000000000008", title: "Write sample handoff notes", owner: null, due: null },
    ],
  },
];

export async function evaluateFollowUps(draftFor = generateFollowUp, log = console.log) {
  let accepted = 0;
  let modelAccepted = 0;
  let modelCases = 0;
  let modelCasesWithQuestions = 0;
  let citedItems = 0;
  let eligibleItems = 0;

  for (const { name, items } of cases) {
    const remaining = new Set(items
      .filter(({ owner, due }) => owner === null || due === null)
      .map(({ id }) => id));
    const eligible = remaining.size;
    eligibleItems += eligible;
    if (eligible > 0) modelCases += 1;
    const started = performance.now();

    try {
      // Keep the reference checklist independent, even if the adapter mutates its input.
      const { questions, source, items: recap } = await draftFor(structuredClone(items));
      const expectedSource = eligible === 0 ? "checklist" : undefined;
      if (source !== expectedSource) {
        throw new FollowUpError("The draft source did not match the checklist's missing details.");
      }
      if (!isDeepStrictEqual(recap, items)) {
        throw new FollowUpError("The recap did not preserve the original checklist.");
      }
      if (!followUpQuestionsSchema.safeParse(questions).success) {
        throw new FollowUpError("The list of clarification questions was missing or malformed.");
      }
      for (const { itemId } of questions) {
        if (!remaining.delete(itemId)) {
          throw new FollowUpError("A question cited an unknown, complete, or repeated item.");
        }
      }

      accepted += 1;
      if (eligible > 0) {
        modelAccepted += 1;
        if (questions.length > 0) modelCasesWithQuestions += 1;
      }
      citedItems += questions.length;
      const coverage = eligible > 0 ? `${questions.length}/${eligible} eligible items cited` : "no eligible items";
      log(`${name}  accepted (${source === "checklist" ? "local template" : "model"})  ${Math.round(performance.now() - started)} ms  ${coverage}`);
    } catch (error) {
      // The adapter provides bounded public errors. Never print provider bodies or input data.
      const reason = error instanceof FollowUpError ? error.message : "Unexpected evaluation error.";
      log(`${name}  rejected  ${Math.round(performance.now() - started)} ms  ${reason}`);
    }
  }

  log(`\nAccepted drafts  ${accepted}/${cases.length}`);
  log(`Accepted model drafts  ${modelAccepted}/${modelCases}`);
  log(`Model cases with a clarification question  ${modelCasesWithQuestions}/${modelCases}`);
  log(`Eligible item coverage across all cases  ${citedItems}/${eligibleItems}`);
  log("Acceptance checks routing, recap fidelity, question format and citations. Coverage counts distinct eligible items in accepted drafts. Review question relevance and wording separately.");
  if (modelCasesWithQuestions !== modelCases) {
    log("Coverage check failed: every model case needs at least one clarification question.");
  }
  return accepted === cases.length && modelCasesWithQuestions === modelCases;
}

async function evaluateWithFixture() {
  const provider = await startProvider();
  process.env.LLM_BASE_URL = provider.baseUrl;
  process.env.LLM_MODEL = "synthetic-fixture";
  delete process.env.LLM_API_KEY;

  try {
    return await evaluateFollowUps((items) => {
      const questions = items.filter(({ owner, due }) => owner === null || due === null)
        .map(({ id, owner }) => ({
          itemId: id,
          question: owner === null ? "Who should own this action?" : "When should this action be due?",
        }));
      if (questions.length > 0) {
        provider.reply({ body: completionBody(JSON.stringify({
          subject: "Meeting follow-up",
          introduction: "Here are the open items from our discussion.",
          questions,
        })) });
      }
      return generateFollowUp(items);
    });
  } finally {
    await provider.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values: { fixture } } = parseArgs({ options: { fixture: { type: "boolean" } } });
  if (!fixture && (!process.env.LLM_BASE_URL?.trim() || !process.env.LLM_MODEL?.trim())) {
    console.error("Set LLM_BASE_URL and LLM_MODEL in the worker environment before running this evaluation.");
    process.exitCode = 1;
  } else {
    console.log(fixture ? "Synthetic AI follow-up evaluation (scripted local fixture, no live model)" : "Synthetic AI follow-up evaluation");
    const passed = fixture ? await evaluateWithFixture() : await evaluateFollowUps();
    if (!passed) process.exitCode = 1;
  }
}
