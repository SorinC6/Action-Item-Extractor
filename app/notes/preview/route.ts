import { randomUUID } from "node:crypto";
import { z } from "zod";
import { MAX_NOTE_LENGTH } from "@/lib/contracts";
import { jsonError, readJsonRequest, RequestBodyError } from "@/lib/http";
import { previewLocalItems } from "@/lib/local-extraction";

export const runtime = "nodejs";

const REQUEST_BODY_TIMEOUT_MS = 2_000;
const requestSchema = z.strictObject({
  text: z.string().max(MAX_NOTE_LENGTH).refine((text) => text.trim().length > 0),
});

export async function POST(request: Request) {
  const bodySignal = AbortSignal.any([AbortSignal.timeout(REQUEST_BODY_TIMEOUT_MS), request.signal]);

  try {
    const body = await readJsonRequest(request, MAX_NOTE_LENGTH * 6 + 1_024, bodySignal);
    const input = requestSchema.safeParse(body);
    if (!input.success) {
      return jsonError(`Provide meeting notes as text with 1 to ${MAX_NOTE_LENGTH.toLocaleString("en-US")} characters.`, 400);
    }

    return Response.json({ reviewId: randomUUID(), items: previewLocalItems(input.data.text) }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof RequestBodyError) return jsonError(error.message, error.status);
    if (bodySignal.aborted) return jsonError("The request body took too long to arrive. Try again.", 408);
    console.error("Could not preview action items.");
    return jsonError("The action items could not be previewed. Try again.", 500);
  }
}
