import { NextRequest } from "next/server";
import { KnowledgePack } from "@/lib/types";
import { toMarkdown } from "@/lib/utils";

export async function POST(req: NextRequest) {
  const { format, pack } = (await req.json()) as { format: "json" | "md"; pack: KnowledgePack };
  if (format === "md") {
    return new Response(toMarkdown(pack), { headers: { "Content-Type": "text/markdown" } });
  }
  return Response.json(pack);
}
