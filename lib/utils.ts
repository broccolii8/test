import { FactItem, FactLabel, KnowledgePack, SourceItem } from "./types";

export function getDomain(url: string): string {
  try {
    const host = new URL(url).hostname;
    const parts = host.split(".");
    return parts.slice(-2).join(".");
  } catch {
    return "unknown";
  }
}

export function clampCitationSpan(snippet: string, span: [number, number]): [number, number] | null {
  if (!Number.isInteger(span[0]) || !Number.isInteger(span[1])) return null;
  const start = Math.max(0, Math.min(span[0], snippet.length));
  const end = Math.max(start, Math.min(span[1], snippet.length));
  if (start === end) return null;
  return [start, end];
}

export function excerptFromAnchorOrSpan(snippet: string, anchor: string | null, span?: [number, number]): string {
  if (anchor && snippet.includes(anchor)) return anchor;
  if (span) {
    const clamped = clampCitationSpan(snippet, span);
    if (clamped) return snippet.slice(clamped[0], clamped[1]);
  }
  return snippet.slice(0, Math.min(160, snippet.length));
}

export function validateLabel(label: string): label is FactLabel {
  return ["SUPPORTED", "CONFLICTED", "NEEDS_MORE", "REJECTED"].includes(label);
}

export function sortSources(sources: SourceItem[]): SourceItem[] {
  return [...sources].sort((a, b) => b.score - a.score);
}

export function toMarkdown(pack: KnowledgePack): string {
  const lines = [
    `# Knowledge Pack: ${pack.topic}`,
    `- Run ID: ${pack.run_id}`,
    `- Generated: ${pack.generated_at}`,
    "",
    "## Summary",
    pack.summary,
    "",
    "## Facts",
  ];

  pack.fact_items.forEach((f: FactItem) => {
    lines.push(`- [${f.label}] ${f.statement} (confidence: ${f.confidence.toFixed(2)})`);
  });

  lines.push("", "## Sources");
  pack.sources.forEach((s) => {
    lines.push(`- ${s.title} (${s.domain}) - ${s.url}`);
  });

  if (pack.followup_queries.length) {
    lines.push("", "## Follow-up Queries");
    pack.followup_queries.forEach((q) => lines.push(`- ${q}`));
  }

  return lines.join("\n");
}
