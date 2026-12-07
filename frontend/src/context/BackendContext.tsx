import * as React from "react";
import metricsSnapshot from "../lib/metrics_snapshot.json";
import { AnalyzePayload, AnalyzeResponse, ThreatVector, runOfflineAnalyze } from "../lib/offlineEngine";

export interface FeedEvent {
  id: number | string;
  timestamp: string;
  source: string;
  vector: string;
  target: string;
  verdict: string;
  score: number;
  reasons: string[];
}

interface BackendContextValue {
  backendUrl: string;
  setBackendUrl: (url: string) => void;
  online: boolean;
  lastCheckedAt: string | null;
  probeNow: () => Promise<boolean>;
  token: string | null;
  userEmail: string | null;
  login: (email: string, password: string) => Promise<void>;
  signup: (email: string, username: string, password: string) => Promise<void>;
  logout: () => void;
  analyze: (vector: ThreatVector, payload: AnalyzePayload, deep?: boolean) => Promise<AnalyzeResponse>;
  reportUrl: (url: string) => Promise<{ msg: string }>;
  chainReport: (url: string) => Promise<{ url_hash: string; tx_hash: string | null; already_on_chain?: boolean }>;
  fetchModelsHub: () => Promise<{ bootstrapped: boolean; metrics: typeof metricsSnapshot; offline?: boolean }>;
  retrainModels: (samples: { vector: string; input: string; label: string | number }[]) => Promise<Record<string, unknown>>;
  localFeed: FeedEvent[];
}

const BackendContext = React.createContext<BackendContextValue | null>(null);

const DEFAULT_BACKEND = (() => {
  const saved = typeof localStorage !== "undefined" ? localStorage.getItem("cp_backend_url") : null;
  if (saved) return saved;
  if (typeof window !== "undefined" && /^https?:/.test(window.location.origin) && window.location.port === "8000") {
    return window.location.origin;
  }
  return "http://127.0.0.1:8000";
})();

export function BackendProvider({ children }: { children: React.ReactNode }) {
  const [backendUrl, setBackendUrlState] = React.useState<string>(DEFAULT_BACKEND);
  const [online, setOnline] = React.useState<boolean>(false);
  const [lastCheckedAt, setLastCheckedAt] = React.useState<string | null>(null);
  const [token, setToken] = React.useState<string | null>(() => localStorage.getItem("access_token"));
  const [userEmail, setUserEmail] = React.useState<string | null>(() => localStorage.getItem("cp_user_email"));
  const [localFeed, setLocalFeed] = React.useState<FeedEvent[]>([]);

  const setBackendUrl = React.useCallback((u: string) => {
    const clean = u.trim().replace(/\/+$/, "") || "http://127.0.0.1:8000";
    localStorage.setItem("cp_backend_url", clean);
    setBackendUrlState(clean);
  }, []);

  const probeNow = React.useCallback(async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2500);
    try {
      const r = await fetch(`${backendUrl}/api/health/`, { signal: ctrl.signal });
      const ok = r.ok;
      setOnline(ok);
      setLastCheckedAt(new Date().toLocaleTimeString());
      return ok;
    } catch {
      setOnline(false);
      setLastCheckedAt(new Date().toLocaleTimeString());
      return false;
    } finally {
      clearTimeout(timer);
    }
  }, [backendUrl]);

  // Auto-connect probing: 3s while offline, 15s while online
  React.useEffect(() => {
    probeNow();
    const intervalMs = online ? 15000 : 3000;
    const id = setInterval(probeNow, intervalMs);
    return () => clearInterval(id);
  }, [probeNow, online]);

  const logout = React.useCallback(() => {
    localStorage.removeItem("access_token");
    localStorage.removeItem("refresh_token");
    localStorage.removeItem("cp_user_email");
    setToken(null);
    setUserEmail(null);
  }, []);

  const apiFetch = React.useCallback(
    async (path: string, init: RequestInit = {}, retry = true): Promise<Response> => {
      const headers = new Headers(init.headers || {});
      if (!headers.has("Content-Type") && init.body) headers.set("Content-Type", "application/json");
      const access = localStorage.getItem("access_token");
      if (access) headers.set("Authorization", `Bearer ${access}`);
      const res = await fetch(`${backendUrl}/api${path}`, { ...init, headers });
      if (res.status === 401 && retry) {
        const refresh = localStorage.getItem("refresh_token");
        if (refresh) {
          const rr = await fetch(`${backendUrl}/api/token/refresh/`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ refresh }),
          }).catch(() => null);
          if (rr && rr.ok) {
            const data = await rr.json();
            localStorage.setItem("access_token", data.access);
            setToken(data.access);
            return apiFetch(path, init, false);
          }
          logout();
        }
      }
      return res;
    },
    [backendUrl, logout]
  );

  const login = React.useCallback(async (email: string, password: string) => {
    const res = await fetch(`${backendUrl}/api/token/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || "Invalid credentials");
    localStorage.setItem("access_token", data.access);
    localStorage.setItem("refresh_token", data.refresh);
    localStorage.setItem("cp_user_email", email);
    setToken(data.access);
    setUserEmail(email);
  }, [backendUrl]);

  const signup = React.useCallback(async (email: string, username: string, password: string) => {
    const res = await fetch(`${backendUrl}/api/signup/`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, username, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const first = Object.values(data)[0];
      const msg = Array.isArray(first) ? String(first[0]) : (data.detail || "Signup failed");
      throw new Error(msg);
    }
  }, [backendUrl]);

  const analyze = React.useCallback(
    async (vector: ThreatVector, payload: AnalyzePayload, deep = false): Promise<AnalyzeResponse> => {
      const pushLocal = (r: AnalyzeResponse) => {
        const target = (payload.url || payload.domain || payload.subject || payload.text || "").slice(0, 120);
        setLocalFeed((prev) => [
          {
            id: `${Date.now()}-${Math.random()}`,
            timestamp: r.timestamp,
            source: r.offline ? "offline_engine" : "workbench",
            vector: r.vector,
            target,
            verdict: r.verdict,
            score: r.score,
            reasons: r.reasons.slice(0, 2),
          },
          ...prev.slice(0, 49),
        ]);
      };

      if (online) {
        try {
          const res = await apiFetch("/analyze/", {
            method: "POST",
            body: JSON.stringify({ vector, deep, ...payload }),
          });
          if (res.ok) {
            const data = (await res.json()) as AnalyzeResponse;
            pushLocal(data);
            return data;
          }
        } catch {
          setOnline(false);
        }
      }
      const off = runOfflineAnalyze(vector, payload);
      pushLocal(off);
      return off;
    },
    [online, apiFetch]
  );

  const reportUrl = React.useCallback(async (url: string) => {
    const res = await apiFetch("/report/", { method: "POST", body: JSON.stringify({ url }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || data.error || "Report failed");
    return data as { msg: string };
  }, [apiFetch]);

  const chainReport = React.useCallback(async (url: string) => {
    const res = await apiFetch("/chain-report/", { method: "POST", body: JSON.stringify({ url }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || data.error || "Chain submission failed");
    return data as { url_hash: string; tx_hash: string | null; already_on_chain?: boolean };
  }, [apiFetch]);

  const fetchModelsHub = React.useCallback(async () => {
    if (online) {
      try {
        const res = await apiFetch("/models/");
        if (res.ok) return await res.json();
      } catch {}
    }
    return { bootstrapped: false, metrics: metricsSnapshot, offline: true };
  }, [online, apiFetch]);

  const retrainModels = React.useCallback(async (samples: { vector: string; input: string; label: string | number }[]) => {
    const res = await apiFetch("/models/retrain/", { method: "POST", body: JSON.stringify({ samples }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.detail || data.error || "Retrain failed");
    return data;
  }, [apiFetch]);

  return (
    <BackendContext.Provider
      value={{
        backendUrl,
        setBackendUrl,
        online,
        lastCheckedAt,
        probeNow,
        token,
        userEmail,
        login,
        signup,
        logout,
        analyze,
        reportUrl,
        chainReport,
        fetchModelsHub,
        retrainModels,
        localFeed,
      }}
    >
      {children}
    </BackendContext.Provider>
  );
}

export function useBackend() {
  const ctx = React.useContext(BackendContext);
  if (!ctx) throw new Error("useBackend must be used inside BackendProvider");
  return ctx;
}
