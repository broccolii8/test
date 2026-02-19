export type Depth = "quick" | "standard" | "deep";
export type Language = "ko" | "en";
export type FactLabel = "SUPPORTED" | "CONFLICTED" | "NEEDS_MORE" | "REJECTED";

export interface RunInput {
  topic: string;
  depth: Depth;
  max_sources: number;
  time_budget_sec: number;
  cost_budget_usd?: number;
  language: Language;
}

export interface SourceItem {
  source_id: string;
  title: string;
  url: string;
  domain: string;
  published_date: string | null;
  score: number;
  snippet: string;
}

export interface Citation {
  source_id: string;
  excerpt: string;
  anchor: string | null;
  span: [number, number];
}

export interface FactItem {
  fact_id: string;
  statement: string;
  label: FactLabel;
  confidence: number;
  citations: Citation[];
  notes: string | null;
}

export interface KnowledgePack {
  topic: string;
  run_id: string;
  generated_at: string;
  language: Language;
  sources: SourceItem[];
  fact_items: FactItem[];
  followup_queries: string[];
  open_questions: string[];
  summary: string;
  metrics: {
    num_sources: number;
    num_facts: number;
    elapsed_ms: number;
    openai_calls: number;
    tavily_calls: number;
    token_usage: { input: number; output: number };
    cost_estimate_usd: number | null;
  };
  errors: { stage: string; message: string }[];
}

export interface StageLog {
  stage: string;
  input_count: number;
  output_count: number;
  elapsed_ms: number;
  openai_calls: number;
  tavily_calls: number;
  reason?: string;
}
