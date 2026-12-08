import { enqueueFollowUp, readFollowUp } from "@/lib/follow-up-store";
import { jsonError } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const responseHeaders = { "Cache-Control": "no-store" };

export async function GET(_request: Request, { params }: Context) {
  try {
    const followUp = readFollowUp((await params).id);
    if (followUp === undefined) return jsonError("Meeting note not found.", 404);
    return Response.json({ followUp }, { headers: responseHeaders });
  } catch {
    console.error("Could not read the follow-up job.");
    return jsonError("The follow-up could not be loaded. Try again.", 500);
  }
}

export async function POST(request: Request, { params }: Context) {
  // The local API still rejects cross-origin requests that would start provider work.
  if (request.headers.get("sec-fetch-site") === "cross-site" ||
      request.headers.get("x-follow-up-intent") !== "draft") {
    return jsonError("Request a draft from the meeting workspace.", 403);
  }

  try {
    const followUp = enqueueFollowUp((await params).id);
    if (followUp === undefined) return jsonError("Meeting note not found.", 404);
    if (followUp === "empty") return jsonError("This meeting has no open action items to share.", 409);
    return Response.json({ followUp }, { status: 202, headers: responseHeaders });
  } catch {
    console.error("Could not queue the follow-up job.");
    return jsonError("The follow-up could not be queued. Try again.", 500);
  }
}
