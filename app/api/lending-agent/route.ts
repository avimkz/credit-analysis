import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { LendingContextSchema, LendingRequestSchema } from "@/lib/lending/context";
import { runLendingAgent, type AgentEvent } from "@/lib/lending/agent";

export const runtime = "nodejs";
// A full run is several model turns at high effort.
export const maxDuration = 300;

const Body = z.object({ context: LendingContextSchema, request: LendingRequestSchema });

/**
 * Runs the lending agent and streams its progress as newline-delimited JSON:
 * one line per calculator call, then the recommendation or an error.
 *
 * Nothing is stored. The figures in the request go to Anthropic's API for
 * the duration of the run and are not written anywhere by this app.
 */
export async function POST(req: Request) {
  let body: z.infer<typeof Body>;
  try {
    body = Body.parse(await req.json());
  } catch {
    return Response.json({ error: "The request did not contain a valid credit report." }, { status: 400 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const emit = (e: AgentEvent) => controller.enqueue(encoder.encode(JSON.stringify(e) + "\n"));
      try {
        await runLendingAgent(body.context, body.request, emit, req.signal);
      } catch (err) {
        console.error("lending agent:", err);
        emit({ type: "error", message: describe(err) });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson", "Cache-Control": "no-store" },
  });
}

function describe(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) {
    return "The Anthropic API key is missing or invalid. Set ANTHROPIC_API_KEY in .env.local and restart the server.";
  }
  if (err instanceof Anthropic.RateLimitError) return "The Anthropic API is rate limiting requests. Try again shortly.";
  if (err instanceof Anthropic.APIConnectionError) return "Could not reach the Anthropic API.";
  if (err instanceof Anthropic.APIError) return `The Anthropic API returned an error (${err.status}).`;
  // Raised before any request is sent, most often because no credentials
  // are configured. The SDK's own message names what it looked for.
  if (err instanceof Error) {
    return `The lending agent could not run: ${err.message}. If no API key is set, add ANTHROPIC_API_KEY to .env.local and restart the server.`;
  }
  return "The lending agent failed unexpectedly.";
}
