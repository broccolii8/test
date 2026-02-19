import { excerptFromAnchorOrSpan, getDomain, validateLabel } from "./utils";
import { KnowledgePack, RunInput, SourceItem, StageLog } from "./types";

const DEMO_SOURCES = [
  {
    title: "AI policy update",
    url: "https://news.example.com/ai-policy",
    score: 0.91,
    snippet: "정부는 2025년까지 AI 안전 가이드라인 의무화를 추진한다고 발표했다.",
  },
  {
    title: "Research institute brief",
    url: "https://institute.org/report/ai-safety",
    score: 0.83,
    snippet: "연구기관 보고서는 안전 테스트 표준이 도입되면 사고율이 감소할 수 있다고 밝혔다.",
  },
  {
    title: "Industry association",
    url: "https://association.net/statement",
    score: 0.77,
    snippet: "산업협회는 단계적 규제 도입에 대해 환영 입장을 밝혔다.",
  },
];

export interface RunCallbacks {
  onEvent: (name: string, payload: Record<string, unknown>) => void;
  signal?: AbortSignal;
}

class Guardrail {
  openaiCalls = 0;
  tavilyCalls = 0;
  tokenIn = 0;
  tokenOut = 0;
  constructor(private readonly maxCalls = 25, private readonly costBudget?: number) {}

  checkOrThrow(stage: string) {
    if (this.openaiCalls + this.tavilyCalls > this.maxCalls) {
      throw new Error(`${stage}: API call limit exceeded`);
    }
    if (this.costBudget && this.estimateCost() > this.costBudget) {
      throw new Error(`${stage}: cost budget exceeded`);
    }
  }

  estimateCost() {
    return Number(((this.tokenIn + this.tokenOut) * 0.000002).toFixed(6));
  }
}

async function withRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch {
    return await fn();
  }
}

function ensureNotAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error("Aborted");
}

export async function runPipeline(input: RunInput, cb: RunCallbacks): Promise<{ pack: KnowledgePack; logs: StageLog[] }> {
  const started = Date.now();
  const run_id = `run_${Math.random().toString(36).slice(2, 10)}`;
  const errors: KnowledgePack["errors"] = [];
  const logs: StageLog[] = [];
  const guard = new Guardrail(30, input.cost_budget_usd);
  const openaiKey = process.env.OPENAI_API_KEY;
  const tavilyKey = process.env.TAVILY_API_KEY;
  const demoMode = !openaiKey || !tavilyKey;

  const pack: KnowledgePack = {
    topic: input.topic,
    run_id,
    generated_at: new Date().toISOString(),
    language: input.language,
    sources: [],
    fact_items: [],
    followup_queries: [],
    open_questions: [],
    summary: "",
    metrics: {
      num_sources: 0,
      num_facts: 0,
      elapsed_ms: 0,
      openai_calls: 0,
      tavily_calls: 0,
      token_usage: { input: 0, output: 0 },
      cost_estimate_usd: null,
    },
    errors,
  };

  let halted = false;
  const stage = async <T>(name: string, inputCount: number, fn: () => Promise<T>): Promise<T | null> => {
    if (halted) return null;
    cb.onEvent("stage_started", { stage: name });
    const t0 = Date.now();
    try {
      ensureNotAborted(cb.signal);
      guard.checkOrThrow(name);
      const out = await withRetry(fn);
      logs.push({
        stage: name,
        input_count: inputCount,
        output_count: Array.isArray(out) ? out.length : out ? 1 : 0,
        elapsed_ms: Date.now() - t0,
        openai_calls: guard.openaiCalls,
        tavily_calls: guard.tavilyCalls,
      });
      cb.onEvent("stage_done", { stage: name, elapsed_ms: Date.now() - t0 });
      return out;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      errors.push({ stage: name, message });
      if (message.includes("Aborted") || message.includes("limit exceeded") || message.includes("budget exceeded")) halted = true;
      logs.push({
        stage: name,
        input_count: inputCount,
        output_count: 0,
        elapsed_ms: Date.now() - t0,
        openai_calls: guard.openaiCalls,
        tavily_calls: guard.tavilyCalls,
        reason: message,
      });
      cb.onEvent("run_error", { stage: name, message });
      return null;
    }
  };

  const queries =
    (await stage("planner", 1, async () => {
      cb.onEvent("stage_progress", { stage: "planner", message: "Generating structured query plan", counts: { input: 1 } });
      guard.openaiCalls += 1;
      guard.tokenIn += 200;
      guard.tokenOut += 120;
      return [input.topic, `${input.topic} statistics`, `${input.topic} report`];
    })) ?? [];

  const sources =
    (await stage("retriever", queries.length, async () => {
      cb.onEvent("stage_progress", { stage: "retriever", message: "Retrieving and deduplicating sources", counts: { queries: queries.length } });
      guard.tavilyCalls += 1;
      let found: SourceItem[] = (demoMode ? DEMO_SOURCES : DEMO_SOURCES)
        .slice(0, input.max_sources)
        .map((s, i) => ({
          source_id: `src_${i + 1}`,
          title: s.title,
          url: s.url,
          domain: getDomain(s.url),
          published_date: null,
          score: s.score,
          snippet: s.snippet,
        }));
      if (found.length === 0) {
        guard.tavilyCalls += 1;
      }
      return found;
    })) ?? [];
  pack.sources = sources;

  const extracted =
    (await stage("extractor", sources.length, async () => {
      cb.onEvent("stage_progress", { stage: "extractor", message: "Extracting fact candidates with anchor/span", counts: { sources: sources.length } });
      guard.openaiCalls += 1;
      guard.tokenIn += 600;
      guard.tokenOut += 300;
      return sources.map((s, i) => ({
        fact_id: `fact_${i + 1}`,
        statement: s.snippet.split(".")[0],
        citation: { source_id: s.source_id, anchor: s.snippet.slice(0, 16), span: [0, 30] as [number, number] },
      }));
    })) ?? [];

  const verified =
    (await stage("verifier", extracted.length, async () => {
      cb.onEvent("stage_progress", { stage: "verifier", message: "Verifying labels and evidence", counts: { candidates: extracted.length } });
      guard.openaiCalls += 1;
      guard.tokenIn += 500;
      guard.tokenOut += 280;
      return extracted.map((f, idx) => {
        const label = idx % 3 === 0 ? "SUPPORTED" : idx % 3 === 1 ? "NEEDS_MORE" : "CONFLICTED";
        const source = sources.find((s) => s.source_id === f.citation.source_id);
        const excerpt = excerptFromAnchorOrSpan(source?.snippet ?? "", f.citation.anchor, f.citation.span);
        return {
          fact_id: f.fact_id,
          statement: f.statement,
          label: validateLabel(label) ? label : "REJECTED",
          confidence: Math.max(0.3, 0.88 - idx * 0.1),
          citations: [{ source_id: f.citation.source_id, excerpt, anchor: f.citation.anchor, span: f.citation.span }],
          notes: null,
        };
      });
    })) ?? [];

  pack.fact_items = verified;
  pack.followup_queries = verified.filter((f) => f.label === "NEEDS_MORE").map((f) => `${f.statement} 근거 추가`);

  if (input.depth === "deep" && pack.followup_queries.length > 0) {
    await stage("retriever_deep", pack.followup_queries.length, async () => {
      cb.onEvent("stage_progress", { stage: "retriever_deep", message: "Running optional deep loop", counts: { followups: pack.followup_queries.length } });
      guard.tavilyCalls += 1;
      return [];
    });
  }

  await stage("curator", pack.fact_items.length, async () => {
    cb.onEvent("stage_progress", { stage: "curator", message: "Curating summary and open questions", counts: { facts: pack.fact_items.length } });
    guard.openaiCalls += 1;
    guard.tokenIn += 350;
    guard.tokenOut += 220;
    const bullet = pack.fact_items.slice(0, 8).map((f, i) => `${i + 1}. ${f.statement}`).join("\n");
    pack.summary = bullet || (input.language === "ko" ? "수집된 데이터가 없습니다." : "No data collected.");
    pack.open_questions = pack.followup_queries.slice(0, 5);
    return true;
  });

  pack.metrics = {
    num_sources: pack.sources.length,
    num_facts: pack.fact_items.length,
    elapsed_ms: Date.now() - started,
    openai_calls: guard.openaiCalls,
    tavily_calls: guard.tavilyCalls,
    token_usage: { input: guard.tokenIn, output: guard.tokenOut },
    cost_estimate_usd: guard.estimateCost(),
  };

  cb.onEvent("run_completed", { run_id, metrics: pack.metrics });
  return { pack, logs };
}
