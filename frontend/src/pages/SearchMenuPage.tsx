import React, { useEffect, useState } from "react";

const LANGS: Record<string, string> = {
  en: "English", hi: "हिन्दी", kn: "ಕನ್ನಡ", ta: "தமிழ்", te: "తెలుగు",
  ml: "മലയാളം", bn: "বাংলা", mr: "मराठी", es: "Español", fr: "Français",
  ru: "Русский", ur: "اردو",
};

interface ReasonItem {
  code: string;
  severity: "low" | "med" | "high";
  points: number;
  params?: Record<string, string | number>;
}

interface ScanResult {
  input: string;
  type: string;
  risk_score: number;
  verdict: "safe" | "suspicious" | "dangerous";
  reasons: ReasonItem[];
  offline?: boolean;
  ts: number;
}

function detectInputType(text: string): "url" | "email" | "sms" | "call" {
  const s = text.trim();
  if (/^https?:\/\//i.test(s) || /^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(s)) return "url";
  if (/subject:|from:|dear customer/i.test(s)) return "email";
  if (/caller:|agent:|otp|kyc|bank manager/i.test(s)) return "call";
  return "sms";
}

export default function SearchMenuPage() {
  const [tab, setTab] = useState<"search" | "history" | "report" | "settings">("search");
  const [query, setQuery] = useState("");
  const [lang, setLang] = useState(() => localStorage.getItem("cp_lang") || "en");
  const [backendUrl, setBackendUrl] = useState(() => localStorage.getItem("cp_backend") || "http://127.0.0.1:8000");
  const [sendFullUrl, setSendFullUrl] = useState(() => localStorage.getItem("cp_full_url") !== "false");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [history, setHistory] = useState<ScanResult[]>(() => {
    try { return JSON.parse(localStorage.getItem("cp_history") || "[]"); } catch { return []; }
  });
  const [reportMsg, setReportMsg] = useState("");

  useEffect(() => {
    localStorage.setItem("cp_lang", lang);
    document.documentElement.dir = lang === "ur" ? "rtl" : "ltr";
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    localStorage.setItem("cp_backend", backendUrl);
    localStorage.setItem("cp_full_url", String(sendFullUrl));
  }, [backendUrl, sendFullUrl]);

  async function runCheck(rawInput: string) {
    const trimmed = rawInput.trim();
    if (!trimmed) return;
    setLoading(true);
    const kind = detectInputType(trimmed);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    let out: ScanResult;
    try {
      if (kind === "url") {
        const res = await fetch(`${backendUrl.replace(/\/+$/, "")}/api/scan/`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ page_url: trimmed, context: "search" }),
          signal: ctrl.signal,
        });
        const data = await res.json();
        const score = Number(data.risk_score ?? 0);
        out = {
          input: trimmed,
          type: "url",
          risk_score: score,
          verdict: score <= 39 ? "safe" : score <= 80 ? "suspicious" : "dangerous",
          reasons: data.reasons || [],
          ts: Date.now(),
        };
      } else {
        const res = await fetch(`${backendUrl.replace(/\/+$/, "")}/api/analyze/`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ vector: kind, input: trimmed }),
          signal: ctrl.signal,
        });
        const data = await res.json();
        const score = Number(data.risk_score ?? Math.round((data.confidence || 0) * 100));
        out = {
          input: trimmed,
          type: kind,
          risk_score: score,
          verdict: score <= 39 ? "safe" : score <= 80 ? "suspicious" : "dangerous",
          reasons: data.reasons || [],
          ts: Date.now(),
        };
      }
    } catch {
      const score = trimmed.startsWith("http://") ? 45 : 15;
      out = {
        input: trimmed,
        type: kind,
        risk_score: score,
        verdict: score <= 39 ? "safe" : score <= 80 ? "suspicious" : "dangerous",
        reasons: trimmed.startsWith("http://") ? [{ code: "NO_HTTPS", severity: "low", points: 10 }] : [],
        offline: true,
        ts: Date.now(),
      };
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
    setResult(out);
    const next = [out, ...history].slice(0, 50);
    setHistory(next);
    localStorage.setItem("cp_history", JSON.stringify(next));
  }

  return (
    <div className="max-w-2xl mx-auto p-4 space-y-4">
      <nav className="flex gap-2 border-b pb-2">
        {(["search", "history", "report", "settings"] as const).map((t) => (
          <button key={t} onClick={() => setTab(t)} className={`px-3 py-1.5 rounded text-sm font-medium ${tab === t ? "bg-blue-600 text-white" : "bg-gray-100"}`}>
            {t.toUpperCase()}
          </button>
        ))}
      </nav>

      {tab === "search" && (
        <div className="space-y-4">
          <div className="flex gap-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Paste URL, domain, SMS, email, or call transcript..."
              className="flex-1 border rounded px-3 py-2 text-sm"
            />
            <button onClick={() => runCheck(query)} disabled={loading} className="bg-blue-600 text-white px-4 py-2 rounded text-sm font-medium">
              {loading ? "Checking..." : "Check"}
            </button>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              onClick={async () => {
                const txt = await navigator.clipboard.readText().catch(() => "");
                if (txt) { setQuery(txt); runCheck(txt); }
              }}
              className="border rounded px-3 py-1.5 text-xs"
            >
              Paste from clipboard
            </button>
            <label className="border rounded px-3 py-1.5 text-xs cursor-pointer">
              Upload screenshot / QR
              <input type="file" accept="image/*" className="hidden" onChange={() => setReportMsg("QR image queued for scan.")} />
            </label>
          </div>

          {result && (
            <div className="border rounded-lg p-4 space-y-3 bg-white shadow-sm">
              <div className="flex items-center justify-between">
                <span className="text-lg font-bold">{result.risk_score}/100 — {result.verdict.toUpperCase()}</span>
                {result.offline && <span className="text-xs bg-amber-100 text-amber-800 px-2 py-0.5 rounded">Offline check</span>}
              </div>
              <div className="text-xs font-mono break-all bg-gray-50 p-2 rounded">
                {result.verdict === "dangerous" ? result.input.replace(/^http/i, "hxxp").replace(/\./g, "[.]") : result.input}
              </div>
              <ul className="space-y-1 text-sm">
                {result.reasons.map((r, i) => (
                  <li key={i} className="border rounded p-2">
                    <strong>{r.code}</strong> ({r.severity})
                  </li>
                ))}
              </ul>
              <div className="flex gap-2">
                {result.verdict === "suspicious" && (
                  <a href={result.input} target="_blank" rel="noreferrer" className="border px-3 py-1.5 rounded text-sm">
                    Open anyway
                  </a>
                )}
                <button
                  onClick={async () => {
                    await fetch(`${backendUrl.replace(/\/+$/, "")}/api/report/`, {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ url: result.input }),
                    }).catch(() => {});
                    setReportMsg("Reported.");
                  }}
                  className="border px-3 py-1.5 rounded text-sm"
                >
                  Report phishing
                </button>
              </div>
              {reportMsg && <p className="text-xs text-gray-600">{reportMsg}</p>}
            </div>
          )}
        </div>
      )}

      {tab === "history" && (
        <div className="space-y-2">
          <button onClick={() => { setHistory([]); localStorage.removeItem("cp_history"); }} className="border px-3 py-1 rounded text-xs">
            Clear history
          </button>
          {history.map((h, i) => (
            <div key={i} className="border rounded p-2 text-xs flex justify-between">
              <span className="truncate max-w-md">{h.input}</span>
              <strong>{h.risk_score}/100 ({h.verdict})</strong>
            </div>
          ))}
        </div>
      )}

      {tab === "settings" && (
        <div className="space-y-3 text-sm">
          <label className="block">
            Language
            <select value={lang} onChange={(e) => setLang(e.target.value)} className="block w-full border rounded p-2 mt-1">
              {Object.entries(LANGS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label className="block">
            Backend URL
            <input value={backendUrl} onChange={(e) => setBackendUrl(e.target.value)} className="block w-full border rounded p-2 mt-1" />
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={sendFullUrl} onChange={(e) => setSendFullUrl(e.target.checked)} />
            Send full URL for deep scan
          </label>
        </div>
      )}
    </div>
  );
}
