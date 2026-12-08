import { randomUUID } from "node:crypto";
import { z } from "zod";
import { MAX_NOTE_LENGTH } from "@/lib/contracts";
import { saveExtraction } from "@/lib/db";
import { jsonError, readJsonRequest, RequestBodyError } from "@/lib/http";
import { extractLocalItems } from "@/lib/local-extraction";

export const runtime = "nodejs";

const REQUEST_BODY_TIMEOUT_MS = 2_000;
const requestSchema = z.strictObject({
  text: z.string().max(MAX_NOTE_LENGTH).refine((text) => text.trim().length > 0),
});

export async function POST(request: Request) {
  const startedAt = performance.now();
  const requestId = randomUUID();
  const bodySignal = AbortSignal.any([AbortSignal.timeout(REQUEST_BODY_TIMEOUT_MS), request.signal]);
  let outcome = "invalid_request";
  let noteId: string | undefined;
  let itemCount: number | undefined;

  try {
    // A UTF-16 code unit can use up to six bytes when escaped in JSON.
    const body = await readJsonRequest(request, MAX_NOTE_LENGTH * 6 + 1024, bodySignal);

    const input = requestSchema.safeParse(body);
    if (!input.success) {
      throw new RequestBodyError(`Provide meeting notes as text with 1 to ${MAX_NOTE_LENGTH.toLocaleString("en-US")} characters.`);
    }

    const note = saveExtraction(input.data.text, extractLocalItems(input.data.text));
    outcome = "saved";
    noteId = note.id;
    itemCount = note.items.length;
    return Response.json({ note }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof RequestBodyError) return jsonError(error.message, error.status);
    if (bodySignal.aborted) {
      outcome = "request_timeout";
      return jsonError("The request body took too long to arrive. Try again.", 408);
    }
    outcome = "storage_error";
    return jsonError("The extraction could not be saved. Try again.", 500);
  } finally {
    console.info(JSON.stringify({
      event: "note_extraction",
      at: new Date().toISOString(),
      requestId,
      outcome,
      elapsedMs: Math.round(performance.now() - startedAt),
      noteId,
      itemCount,
    }));
  }
}
