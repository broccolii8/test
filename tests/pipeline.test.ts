import { describe, expect, it } from "vitest";
import { runPipeline } from "../lib/pipeline";
import { clampCitationSpan, toMarkdown, validateLabel } from "../lib/utils";
import { KnowledgePack } from "../lib/types";

describe("pipeline guardrails", () => {
  it("sources=0 정상 종료", async () => {
    const out = await runPipeline(
      { topic: "x", depth: "standard", max_sources: 0, time_budget_sec: 30, language: "ko" },
      { onEvent: () => {} },
    );
    expect(out.pack.sources.length).toBe(0);
    expect(out.pack.metrics.num_sources).toBe(0);
  });

  it("span out-of-range 처리", () => {
    expect(clampCitationSpan("abcdef", [0, 99])).toEqual([0, 6]);
    expect(clampCitationSpan("abcdef", [9, 10])).toBeNull();
  });

  it("label enum 검증", () => {
    expect(validateLabel("SUPPORTED")).toBe(true);
    expect(validateLabel("INVALID")).toBe(false);
  });

  it("export JSON/MD 생성", () => {
    const pack = {
      topic: "t",
      run_id: "r1",
      generated_at: new Date().toISOString(),
      language: "ko",
      sources: [],
      fact_items: [],
      followup_queries: [],
      open_questions: [],
      summary: "ok",
      metrics: { num_sources: 0, num_facts: 0, elapsed_ms: 1, openai_calls: 0, tavily_calls: 0, token_usage: { input: 0, output: 0 }, cost_estimate_usd: null },
      errors: [],
    } as KnowledgePack;
    expect(JSON.stringify(pack)).toContain('"topic":"t"');
    expect(toMarkdown(pack)).toContain("# Knowledge Pack");
  });

  it("Abort 시 중단", async () => {
    const ac = new AbortController();
    ac.abort();
    const out = await runPipeline(
      { topic: "x", depth: "standard", max_sources: 20, time_budget_sec: 30, language: "ko" },
      { onEvent: () => {}, signal: ac.signal },
    );
    expect(out.pack.errors.some((e) => e.message.includes("Aborted"))).toBe(true);
  });

  it("비용/호출 상한 초과 시 중단", async () => {
    const out = await runPipeline(
      { topic: "x", depth: "standard", max_sources: 20, time_budget_sec: 30, language: "ko", cost_budget_usd: 0.000001 },
      { onEvent: () => {} },
    );
    expect(out.pack.errors.some((e) => e.message.includes("budget exceeded") || e.message.includes("limit exceeded"))).toBe(true);
  });
});
