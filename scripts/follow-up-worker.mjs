import { setTimeout as delay } from "node:timers/promises";
import { FollowUpError, generateFollowUp } from "../lib/follow-up-model.ts";
import { claimFollowUp, completeFollowUp, failFollowUp } from "../lib/follow-up-store.ts";

let stopping = false;
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => { stopping = true; });
}

console.info("Follow-up worker is polling for queued jobs.");

while (!stopping) {
  try {
    const claim = claimFollowUp();
    if (!claim) {
      await delay(500);
      continue;
    }

    try {
      const draft = await generateFollowUp(claim.items);
      if (completeFollowUp(claim, draft)) {
        console.info(JSON.stringify({ event: "follow_up_ready", id: claim.id, attempt: claim.attempts }));
      }
    } catch (error) {
      const expected = error instanceof FollowUpError;
      const message = expected ? error.message : "The worker could not finish this attempt.";
      const retryable = !expected || error.retryable;
      if (failFollowUp(claim, message, retryable)) {
        console.warn(JSON.stringify({ event: "follow_up_attempt_failed", id: claim.id, attempt: claim.attempts, retryable }));
      }
    }
  } catch {
    console.error("Could not access the follow-up queue. Retrying shortly.");
    await delay(1_000);
  }
}
