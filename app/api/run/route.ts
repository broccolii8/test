import { NextRequest } from "next/server";
import { runPipeline } from "@/lib/pipeline";
import { RunInput } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const input = (await req.json()) as Partial<RunInput>;
  const normalized: RunInput = {
    topic: input.topic ?? "",
    depth: input.depth ?? "standard",
    max_sources: input.max_sources ?? 20,
    time_budget_sec: input.time_budget_sec ?? 120,
    cost_budget_usd: input.cost_budget_usd,
    language: input.language ?? "ko",
  };

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (name: string, data: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      try {
        const ac = new AbortController();
        req.signal.addEventListener("abort", () => ac.abort(), { once: true });
        const result = await runPipeline(normalized, { onEvent: send, signal: ac.signal });
        send("final_result", result);
      } catch (e) {
        send("run_error", { stage: "runtime", message: e instanceof Error ? e.message : String(e) });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  });
}
