import { performance } from "node:perf_hooks";
import { FollowUpError, generateFollowUp } from "../lib/follow-up-model.ts";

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

async function evaluate() {
  if (!process.env.LLM_BASE_URL?.trim() || !process.env.LLM_MODEL?.trim()) {
    console.error("Set LLM_BASE_URL and LLM_MODEL in the worker environment before running this evaluation.");
    process.exitCode = 1;
    return;
  }

  let accepted = 0;
  let modelAccepted = 0;
  let modelCases = 0;
  let citedItems = 0;
  let eligibleItems = 0;

  console.log("Synthetic AI follow-up evaluation");
  for (const { name, items } of cases) {
    const eligible = items.filter(({ owner, due }) => owner === null || due === null).length;
    eligibleItems += eligible;
    if (eligible > 0) modelCases += 1;
    const started = performance.now();

    try {
      const { questions, source } = await generateFollowUp(items);
      accepted += 1;
      if (source !== "checklist") modelAccepted += 1;
      citedItems += questions.length;
      const coverage = eligible > 0 ? `${questions.length}/${eligible} eligible items cited` : "no eligible items";
      console.log(`${name}  accepted (${source === "checklist" ? "local template" : "model"})  ${Math.round(performance.now() - started)} ms  ${coverage}`);
    } catch (error) {
      // The adapter provides bounded public errors. Never print provider bodies or input data.
      const reason = error instanceof FollowUpError ? error.message : "Unexpected evaluation error.";
      console.log(`${name}  rejected  ${Math.round(performance.now() - started)} ms  ${reason}`);
    }
  }

  console.log(`\nAccepted drafts  ${accepted}/${cases.length}`);
  console.log(`Accepted model drafts  ${modelAccepted}/${modelCases}`);
  console.log(`Eligible item coverage across all cases  ${citedItems}/${eligibleItems}`);
  console.log("Acceptance checks output structure and valid item citations. Coverage counts cited items. Neither measures writing quality or question relevance.");
  if (accepted !== cases.length) process.exitCode = 1;
}

await evaluate();
