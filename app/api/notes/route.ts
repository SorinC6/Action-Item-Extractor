import { z } from "zod";
import { MAX_NOTE_LENGTH, MAX_TASK_FIELD_LENGTH, MAX_TASK_TITLE_LENGTH, MAX_TASKS } from "@/lib/contracts";
import { listNotes, saveReviewedNote } from "@/lib/db";
import { jsonError, readJsonRequest, RequestBodyError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const headers = { "Cache-Control": "no-store" };
const REQUEST_BODY_TIMEOUT_MS = 2_000;
// Every UTF-16 code unit can use up to six bytes in escaped JSON.
const MAX_REVIEW_BODY_BYTES = (MAX_NOTE_LENGTH + MAX_TASKS * (MAX_TASK_TITLE_LENGTH + 2 * MAX_TASK_FIELD_LENGTH)) * 6 + 4_096;

const optionalField = z.string().max(MAX_TASK_FIELD_LENGTH).trim().nullable().transform((value) => value || null);
const reviewSchema = z.strictObject({
  reviewId: z.string().uuid().transform((value) => value.toLowerCase()),
  text: z.string().max(MAX_NOTE_LENGTH).refine((value) => value.trim().length > 0),
  items: z.array(z.strictObject({
    title: z.string().max(MAX_TASK_TITLE_LENGTH).trim().min(1),
    owner: optionalField,
    due: optionalField,
  })).max(MAX_TASKS),
});

export function GET() {
  try {
    return Response.json({ notes: listNotes() }, { headers });
  } catch (error) {
    console.error("Could not list notes.", error);
    return jsonError("Saved action items could not be loaded. Try again.", 500);
  }
}

export async function POST(request: Request) {
  const bodySignal = AbortSignal.any([AbortSignal.timeout(REQUEST_BODY_TIMEOUT_MS), request.signal]);

  try {
    const body = await readJsonRequest(request, MAX_REVIEW_BODY_BYTES, bodySignal);
    const input = reviewSchema.safeParse(body);
    if (!input.success) {
      return jsonError("Check the meeting notes and reviewed action items, then try again.", 400);
    }

    const { reviewId, text, items } = input.data;
    const result = saveReviewedNote(reviewId, text, items);
    if (result.status === "conflict") {
      return jsonError("This review was already saved with different action items or notes.", 409);
    }

    return Response.json({ note: result.note }, { status: result.status === "saved" ? 201 : 200, headers });
  } catch (error) {
    if (error instanceof RequestBodyError) return jsonError(error.message, error.status);
    if (bodySignal.aborted) return jsonError("The request body took too long to arrive. Try again.", 408);
    console.error("Could not save reviewed action items.");
    return jsonError("The reviewed action items could not be saved. Try again.", 500);
  }
}
