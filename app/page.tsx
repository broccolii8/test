"use client";

import { useMemo, useRef, useState } from "react";
import { KnowledgePack } from "@/lib/types";

const tabs = ["Sources", "Facts", "Conflicts", "Needs-More", "Summary", "Run-Logs"] as const;

export default function Home() {
  const [topic, setTopic] = useState("한국 AI 안전 규제 동향");
  const [depth, setDepth] = useState("standard");
  const [language, setLanguage] = useState("ko");
  const [activeTab, setActiveTab] = useState<(typeof tabs)[number]>("Sources");
  const [events, setEvents] = useState<string[]>([]);
  const [logs, setLogs] = useState<any[]>([]);
  const [pack, setPack] = useState<KnowledgePack | null>(null);
  const [labelFilter, setLabelFilter] = useState("ALL");
  const [domainFilter, setDomainFilter] = useState("ALL");
  const [confidenceMin, setConfidenceMin] = useState(0);
  const controllerRef = useRef<AbortController | null>(null);

  async function run() {
    setEvents([]);
    setLogs([]);
    setPack(null);
    const controller = new AbortController();
    controllerRef.current = controller;
    const res = await fetch("/api/run", {
      method: "POST",
      signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, depth, language, max_sources: 20, time_budget_sec: 120 }),
    });
    const reader = res.body?.getReader();
    if (!reader) return;
    const dec = new TextDecoder();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += dec.decode(value, { stream: true });
      const chunks = buffer.split("\n\n");
      buffer = chunks.pop() ?? "";
      for (const chunk of chunks) {
        const ev = chunk.match(/event: (.*)/)?.[1];
        const dataRaw = chunk.match(/data: (.*)/)?.[1];
        if (!ev || !dataRaw) continue;
        const data = JSON.parse(dataRaw);
        setEvents((prev) => [...prev, `${ev}: ${JSON.stringify(data)}`]);
        if (ev === "final_result") {
          setPack(data.pack);
          setLogs(data.logs);
        }
      }
    }
  }

  function abortRun() {
    controllerRef.current?.abort();
    setEvents((prev) => [...prev, "aborted by user"]);
  }

  const filteredFacts = useMemo(() => {
    if (!pack) return [];
    return pack.fact_items.filter((f) => (labelFilter === "ALL" || f.label === labelFilter) && f.confidence >= confidenceMin);
  }, [pack, labelFilter, confidenceMin]);

  const filteredSources = useMemo(() => {
    if (!pack) return [];
    return [...pack.sources]
      .filter((s) => domainFilter === "ALL" || s.domain === domainFilter)
      .sort((a, b) => b.score - a.score);
  }, [pack, domainFilter]);

  async function exportFile(format: "json" | "md") {
    if (!pack) return;
    const res = await fetch("/api/export", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ format, pack }),
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${pack.run_id}.${format === "json" ? "json" : "md"}`;
    a.click();
  }

  return (
    <main className="container">
      <h1>Knowledge Pack Builder</h1>
      <div className="card">
        <div className="row">
          <input value={topic} onChange={(e) => setTopic(e.target.value)} style={{ minWidth: 320 }} />
          <select value={depth} onChange={(e) => setDepth(e.target.value)}><option>quick</option><option>standard</option><option>deep</option></select>
          <select value={language} onChange={(e) => setLanguage(e.target.value)}><option>ko</option><option>en</option></select>
          <button onClick={run}>Run</button>
          <button onClick={abortRun}>Abort</button>
          <button onClick={() => exportFile("json")}>Export JSON</button>
          <button onClick={() => exportFile("md")}>Export Markdown</button>
        </div>
        <p className="small">SSE events: stage_started, stage_progress, stage_done, run_error, run_completed.</p>
      </div>

      <div className="tabs">{tabs.map((t) => <button key={t} className={`tab ${activeTab === t ? "active" : ""}`} onClick={() => setActiveTab(t)}>{t}</button>)}</div>

      {activeTab === "Sources" && <div className="card"><select value={domainFilter} onChange={(e) => setDomainFilter(e.target.value)}><option value="ALL">ALL domains</option>{Array.from(new Set(pack?.sources.map((s) => s.domain) ?? [])).map((d) => <option key={d}>{d}</option>)}</select><div className="list">{filteredSources.map((s) => <p key={s.source_id}><b>{s.title}</b> [{s.score.toFixed(2)}] <span className="small">{s.domain}</span></p>)}</div></div>}

      {activeTab === "Facts" && <div className="card"><div className="row"><select value={labelFilter} onChange={(e) => setLabelFilter(e.target.value)}><option value="ALL">ALL</option><option>SUPPORTED</option><option>CONFLICTED</option><option>NEEDS_MORE</option><option>REJECTED</option></select><label>confidence ≥ {confidenceMin.toFixed(1)}</label><input type="range" min={0} max={1} step={0.1} value={confidenceMin} onChange={(e) => setConfidenceMin(Number(e.target.value))} /></div><div className="list">{filteredFacts.map((f) => <p key={f.fact_id}><span className="badge">{f.label}</span>{f.statement} <span className="small">(sources: {new Set(f.citations.map((c) => c.source_id)).size})</span></p>)}</div></div>}

      {activeTab === "Conflicts" && <div className="card list">{pack?.fact_items.filter((f) => f.label === "CONFLICTED").map((f) => <p key={f.fact_id}>{f.statement}</p>)}</div>}
      {activeTab === "Needs-More" && <div className="card list">{pack?.fact_items.filter((f) => f.label === "NEEDS_MORE").map((f) => <p key={f.fact_id}>{f.statement}</p>)}<h4>Follow-up Queries</h4>{pack?.followup_queries.map((q, i) => <p key={i}>{q}</p>)}</div>}
      {activeTab === "Summary" && <div className="card"><pre>{pack?.summary}</pre></div>}
      {activeTab === "Run-Logs" && <div className="card list">{logs.map((l, i) => <p key={i}>{l.stage} | in:{l.input_count} out:{l.output_count} | {l.elapsed_ms}ms | OAI:{l.openai_calls} Tav:{l.tavily_calls} {l.reason ? `| ${l.reason}` : ""}</p>)}<h4>SSE Raw</h4>{events.map((e, i) => <p className="small" key={i}>{e}</p>)}</div>}
    </main>
  );
}
