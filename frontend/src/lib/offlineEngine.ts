/**
 * Real offline CatchPhish scoring engine (used when Django backend is offline).
 * URLs are scored with the dataset-trained Model A JSON (`model_url.json`) + rules.
 */
import { normalizeUrl, registrableDomain, scoreUrlOfflineModelA } from "./urlFeatures";

export type ThreatVector =
  | "auto"
  | "url"
  | "smishing"
  | "pharming"
  | "email"
  | "bec"
  | "clone"
  | "bulk"
  | "whaling"
  | "oauth"
  | "quishing"
  | "angler";

export interface SignalItem {
  name: string;
  score: number;
  source: "ml" | "rule" | "allowlist" | "blocklist";
  detail: string;
}

export interface AnalyzeResponse {
  vector: string;
  requested_vector: string;
  verdict: "safe" | "low" | "suspicious" | "dangerous" | "unknown";
  score: number;
  risk_level: "SAFE" | "LOW" | "MEDIUM" | "HIGH";
  confidence: number;
  reasons: string[];
  signals: SignalItem[];
  coverage: { ml_backed: boolean; data_note: string };
  deep_used: boolean;
  offline?: boolean;
  features?: Record<string, number>;
  timestamp: string;
}

export interface AnalyzePayload {
  url?: string;
  text?: string;
  subject?: string;
  body?: string;
  domain?: string;
  sender_name?: string;
  sender_email?: string;
  link_text?: string;
  image_base64?: string;
}

const TOP_ALLOWLIST = new Set([
  "google.com", "gmail.com", "youtube.com", "microsoft.com", "live.com", "office.com",
  "outlook.com", "apple.com", "icloud.com", "amazon.com", "amazon.in", "github.com",
  "linkedin.com", "facebook.com", "instagram.com", "whatsapp.com", "paypal.com",
  "netflix.com", "wikipedia.org", "stackoverflow.com", "hdfcbank.com", "icicibank.com",
  "sbi.co.in", "paytm.com", "phonepe.com", "irctc.co.in", "cloudflare.com", "stripe.com",
]);

const SUSPICIOUS_TLDS = new Set([
  "tk", "ml", "ga", "cf", "gq", "top", "xyz", "click", "zip", "mov", "work", "icu", "buzz", "cam", "rest",
]);

const SHORTENERS = new Set([
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "cutt.ly", "rb.gy", "bit.do",
]);

const BRANDS: Record<string, string[]> = {
  paypal: ["paypal.com", "paypal.me"],
  google: ["google.com", "gmail.com", "youtube.com"],
  microsoft: ["microsoft.com", "live.com", "office.com", "outlook.com"],
  apple: ["apple.com", "icloud.com"],
  amazon: ["amazon.com", "amazon.in"],
  hdfc: ["hdfcbank.com", "hdfcbank.net"],
  sbi: ["sbi.co.in", "onlinesbi.sbi"],
  icici: ["icicibank.com", "icicibank.co.in"],
  paytm: ["paytm.com", "paytmbank.com"],
};

function inferVector(p: AnalyzePayload): string {
  const url = (p.url || "").trim();
  const text = (p.text || "").trim();
  if ((p.domain || "").trim() && !url && !text) return "pharming";
  if (url) {
    const low = url.toLowerCase();
    if (low.includes("client_id=") && (low.includes("redirect_uri=") || low.includes("scope=") || low.includes("authorize"))) {
      return "oauth";
    }
    return "url";
  }
  if ((p.subject || "").trim() || (p.sender_email || "").trim()) return "email";
  if (text) {
    const low = text.toLowerCase();
    if (low.includes("qr") && /https?:\/\//i.test(text)) return "quishing";
    if (text.includes("@") && (low.includes("support") || low.includes("seed phrase") || low.includes("ticket"))) return "angler";
    return "smishing";
  }
  return "url";
}

function verdictOf(score: number, allowlisted = false): { verdict: AnalyzeResponse["verdict"]; risk: AnalyzeResponse["risk_level"] } {
  if (allowlisted && score < 30) return { verdict: "safe", risk: "SAFE" };
  if (score >= 60) return { verdict: "dangerous", risk: "HIGH" };
  if (score >= 30) return { verdict: "suspicious", risk: "MEDIUM" };
  return { verdict: "low", risk: "LOW" };
}

function scoreUrlRules(rawUrl: string, linkText = "") {
  const norm = normalizeUrl(rawUrl);
  let host = "";
  let scheme = "https";
  let hasUserInfo = false;
  try {
    const u = new URL(norm);
    host = u.hostname.toLowerCase();
    scheme = u.protocol.replace(":", "").toLowerCase();
    hasUserInfo = !!u.username;
  } catch {
    return { score: 0, host: "", reg: "", allowlisted: false, reasons: ["Invalid URL"] };
  }
  const reg = registrableDomain(host);
  const allowlisted = TOP_ALLOWLIST.has(reg) && !hasUserInfo;
  let score = 0;
  const reasons: string[] = [];

  if (/^(?:\d{1,3}\.){3}\d{1,3}$/.test(host)) { score += 40; reasons.push("Link points to raw IP address"); }
  if (hasUserInfo) { score += 35; reasons.push("Uses '@' user-info trick"); }
  if (host.includes("xn--")) { score += 30; reasons.push("Punycode lookalike domain (xn--)"); }
  if (SHORTENERS.has(reg)) { score += 15; reasons.push("URL shortener hides destination"); }
  if (scheme === "http") { score += 10; reasons.push("Unencrypted HTTP"); }
  const tld = host.split(".").pop() || "";
  if (SUSPICIOUS_TLDS.has(tld)) { score += 15; reasons.push(`Throwaway TLD '.${tld}'`); }
  for (const [brand, owners] of Object.entries(BRANDS)) {
    if (host.includes(brand) && !owners.includes(reg)) {
      score += 35;
      reasons.push(`Imitates '${brand}' on non-official domain ${reg}`);
      break;
    }
  }
  if (/\b(login|signin|verify|confirm|kyc|otp|password|suspend|wallet)\b/i.test(norm)) {
    score += 15;
    reasons.push("Credential/urgency keywords in URL");
  }
  if (linkText && /[a-z0-9-]+\.[a-z]{2,}/i.test(linkText) && !linkText.toLowerCase().includes(reg)) {
    score += 40;
    reasons.push(`Link text claims another domain while pointing to ${reg}`);
  }
  return { score: Math.min(100, score), host, reg, allowlisted, reasons };
}

export function runOfflineAnalyze(vector: ThreatVector, payload: AnalyzePayload): AnalyzeResponse {
  const resolved = vector === "auto" ? inferVector(payload) : vector;
  const now = new Date().toISOString();

  if (resolved === "url") {
    const rawUrl = (payload.url || payload.text || "").trim();
    const rules = scoreUrlRules(rawUrl, payload.link_text || "");
    const { probability, features } = scoreUrlOfflineModelA(rawUrl);
    const signals: SignalItem[] = [
      { name: "offline_rules", score: rules.score, source: "rule", detail: rules.reasons.join("; ") || "No rule flags" },
      { name: "model_a_browser_json", score: Math.round(probability * 1000) / 10, source: "ml", detail: `Offline Model A (26 URL features, rf_trees JSON): ${(probability * 100).toFixed(1)}%` },
    ];
    if (rules.allowlisted) {
      signals.push({ name: "top_allowlist", score: 0, source: "allowlist", detail: `'${rules.reg}' is allowlisted` });
    }
    const mlPts = rules.allowlisted ? 0 : Math.round(probability * 70);
    const score = rules.allowlisted && rules.score < 40
      ? Math.min(rules.score, 10)
      : Math.min(100, rules.score > 0 ? Math.max(rules.score, mlPts) : mlPts);
    const { verdict, risk } = verdictOf(score, rules.allowlisted);
    const reasons = [...rules.reasons];
    if (probability >= 0.65 && !rules.allowlisted) {
      reasons.push(`Offline Model A flagged phishing probability (${Math.round(probability * 100)}%)`);
    }
    if (reasons.length === 0) {
      reasons.push(rules.allowlisted ? "Well-known allowlisted domain" : "No high-risk URL signals found offline");
    }
    return {
      vector: "url",
      requested_vector: vector,
      verdict,
      score,
      risk_level: risk,
      confidence: Number(Math.max(probability, score / 100, 1 - score / 100).toFixed(4)),
      reasons: Array.from(new Set(reasons)),
      signals,
      coverage: { ml_backed: true, data_note: "Offline mode: browser Model A (model_url.json) + local URL rules" },
      deep_used: false,
      offline: true,
      features,
      timestamp: now,
    };
  }

  // Offline rule fallback for text / domain / rules-only vectors
  const combined = `${payload.subject || ""}\n${payload.text || ""}\n${payload.body || ""}\n${payload.url || ""}\n${payload.domain || ""}`.trim();
  let score = 0;
  const reasons: string[] = [];

  if (/\b(otp|kyc|fastag|upi|aadhaar|prize|lottery|digital\s*arrest|blocked|suspended|verify|confirm)\b/i.test(combined)) {
    score += 35;
    reasons.push("Urgency / KYC / OTP / credential lure keywords");
  }
  if (/\b(wire|swift|iban|gift\s*card|ceo|cfo|confidential|acquisition|urgent\s*payment)\b/i.test(combined)) {
    score += 40;
    reasons.push("Executive / BEC wire-transfer pretext");
  }
  if (/\b(seed\s*phrase|recovery\s*phrase|ticket\s*#|anydesk|teamviewer|dm\s*us|qr\s*code|2fa\s*reset)\b/i.test(combined)) {
    score += 40;
    reasons.push("Social support / QR / wallet recovery bait");
  }
  if (/\b(mail\.read|offline_access|files\.readwrite|redirect_uri=http:\/\/)\b/i.test(combined)) {
    score += 45;
    reasons.push("Risky OAuth redirect_uri or sensitive scope");
  }
  if (resolved === "pharming") {
    const dom = (payload.domain || payload.url || "").toLowerCase();
    if (dom.includes("xn--") || /[^\x00-\x7F]/.test(dom)) {
      score += 45;
      reasons.push("Punycode / Unicode homograph domain");
    }
    if (/[bcdfghjklmnpqrstvwxyz]{5,}/.test(dom) || (dom.match(/\d/g) || []).length >= 5) {
      score += 40;
      reasons.push("High-consonant / random-looking domain pattern (connect backend for full domain ML)");
    }
  }
  const urlMatch = combined.match(/https?:\/\/[^\s<>")]+/i);
  if (urlMatch) {
    const uRules = scoreUrlRules(urlMatch[0]);
    if (uRules.score > 0) {
      score = Math.min(100, Math.max(score, uRules.score) + 20);
      reasons.push(...uRules.reasons);
    }
  }
  score = Math.min(100, score);
  const { verdict, risk } = verdictOf(score);
  return {
    vector: resolved,
    requested_vector: vector,
    verdict,
    score,
    risk_level: risk,
    confidence: Number(Math.max(score / 100, 1 - score / 100).toFixed(4)),
    reasons: reasons.length ? Array.from(new Set(reasons)) : [`Offline rule check clear for ${resolved}; connect backend for full ML scoring`],
    signals: [{ name: "offline_rule_engine", score, source: "rule", detail: "Offline client-side heuristic rules (connect Django backend for full NLP/domain ML)" }],
    coverage: { ml_backed: false, data_note: "Offline mode: client-side rules active (connect backend on :8000 for Smishing/Domain/Deep ML)" },
    deep_used: false,
    offline: true,
    timestamp: now,
  };
}
