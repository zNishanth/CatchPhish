/**
 * TypeScript 26-URL feature extractor & offline Model A scorer.
 * Mirrors backend/ml/features.py and extension/url_scorer.js 1:1.
 */
import modelUrlJson from "./model_url.json";

export const URL_FEATURE_NAMES = [
  "NumDots",
  "SubdomainLevel",
  "PathLevel",
  "UrlLength",
  "NumDash",
  "NumDashInHostname",
  "AtSymbol",
  "TildeSymbol",
  "NumUnderscore",
  "NumPercent",
  "NumQueryComponents",
  "NumAmpersand",
  "NumHash",
  "NumNumericChars",
  "NoHttps",
  "RandomString",
  "IpAddress",
  "DomainInSubdomains",
  "DomainInPaths",
  "HttpsInHostname",
  "HostnameLength",
  "PathLength",
  "QueryLength",
  "DoubleSlashInPath",
  "NumSensitiveWords",
  "EmbeddedBrandName",
] as const;

const TWO_LABEL_SUFFIXES = new Set([
  "co.uk", "org.uk", "ac.uk", "gov.uk", "co.in", "org.in", "net.in",
  "gov.in", "ac.in", "res.in", "co.jp", "com.au", "net.au", "org.au",
  "com.br", "com.cn", "co.nz", "co.za", "com.sg", "com.mx", "com.tr",
  "co.kr", "bank.in",
]);

const TLD_TOKENS = new Set([
  "com", "net", "org", "info", "biz", "co", "in", "uk", "edu", "gov",
  "ru", "de", "xyz", "top", "tk", "ml", "ga", "cf", "gq",
]);

const SENSITIVE_WORDS = [
  "secure", "account", "webscr", "login", "ebayisapi", "signin",
  "banking", "confirm", "verify", "update", "password", "kyc", "otp",
  "wallet", "suspend", "paypal",
];

const BRAND_OWNERS: Record<string, Set<string>> = {
  paypal: new Set(["paypal.com", "paypal.me", "paypalobjects.com"]),
  google: new Set(["google.com", "gmail.com", "googlemail.com", "googleusercontent.com", "googleapis.com", "gstatic.com", "youtube.com", "youtu.be", "google.co.in"]),
  microsoft: new Set(["microsoft.com", "live.com", "office.com", "microsoftonline.com", "outlook.com"]),
  apple: new Set(["apple.com", "icloud.com"]),
  amazon: new Set(["amazon.com", "amazon.in", "amazon.co.uk", "amazonaws.com"]),
  netflix: new Set(["netflix.com"]),
  facebook: new Set(["facebook.com", "fb.com", "fb.me", "meta.com", "messenger.com"]),
  instagram: new Set(["instagram.com"]),
  whatsapp: new Set(["whatsapp.com"]),
  linkedin: new Set(["linkedin.com"]),
  dropbox: new Set(["dropbox.com"]),
  docusign: new Set(["docusign.com", "docusign.net"]),
  chase: new Set(["chase.com"]),
  wellsfargo: new Set(["wellsfargo.com"]),
  citibank: new Set(["citibank.com", "citi.com"]),
  bankofamerica: new Set(["bankofamerica.com"]),
  hdfc: new Set(["hdfcbank.com", "hdfcbank.net"]),
  icici: new Set(["icicibank.com", "icicibank.co.in"]),
  sbi: new Set(["sbi.co.in", "onlinesbi.sbi"]),
  axisbank: new Set(["axisbank.com"]),
  paytm: new Set(["paytm.com", "paytmbank.com"]),
  phonepe: new Set(["phonepe.com"]),
  ebay: new Set(["ebay.com", "ebay.co.uk", "ebay.in"]),
  adobe: new Set(["adobe.com"]),
  yahoo: new Set(["yahoo.com"]),
};

const DOMAIN_IN_PATH_RE = /(?:^|[/?&=._-])([a-z0-9-]{2,}\.(?:com|net|org|info|biz|co|in|uk|ru|de|xyz|top|tk|ml|ga|cf|gq|html|htm|php))(?:$|[/?&#])/i;
const HEX_IP_RE = /^(?:0x[0-9a-f]+|\d{8,10})$/i;
const CONSONANT_RUN_RE = /[bcdfghjklmnpqrstvwxyz]{5,}/i;
const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;

export function normalizeUrl(raw: string): string {
  let s = String(raw || "").trim();
  if (!s) return "";
  if (!s.includes("://")) s = "https://" + s;
  return s;
}

function parseUrlParts(url: string) {
  const schemeIdx = url.indexOf("://");
  const scheme = schemeIdx >= 0 ? url.slice(0, schemeIdx).toLowerCase() : "";
  let rest = schemeIdx >= 0 ? url.slice(schemeIdx + 3) : url;

  const hashIdx = rest.indexOf("#");
  if (hashIdx >= 0) rest = rest.slice(0, hashIdx);

  const qIdx = rest.indexOf("?");
  const query = qIdx >= 0 ? rest.slice(qIdx + 1) : "";
  if (qIdx >= 0) rest = rest.slice(0, qIdx);

  const slashIdx = rest.indexOf("/");
  const netloc = slashIdx >= 0 ? rest.slice(0, slashIdx) : rest;
  const path = slashIdx >= 0 ? rest.slice(slashIdx) : "";

  let host = (netloc.split("@").pop() || "").toLowerCase();
  if (host.startsWith("[")) {
    const end = host.indexOf("]");
    host = end >= 0 ? host.slice(1, end) : host;
  } else if (host.includes(":")) {
    host = host.split(":")[0];
  }
  host = host.replace(/\.+$/, "");
  return { scheme, hostname: host, path, query };
}

function isIpHost(hostname: string): number {
  if (!hostname) return 0;
  if (IPV4_RE.test(hostname)) {
    const octets = hostname.split(".").map(Number);
    if (octets.every((o) => o >= 0 && o <= 255)) return 1;
  }
  if (hostname.includes(":")) return 1;
  if (HEX_IP_RE.test(hostname)) return 1;
  const parts = hostname.split(".");
  if (parts.length === 4 && parts.every((p) => /^(?:0x[0-9a-f]+|\d+)$/i.test(p))) return 1;
  return 0;
}

export function registrableDomain(hostname: string): string {
  if (!hostname || isIpHost(hostname)) return hostname;
  const labels = hostname.split(".").filter(Boolean);
  if (labels.length <= 2) return labels.join(".");
  const lastTwo = labels.slice(-2).join(".");
  if (TWO_LABEL_SUFFIXES.has(lastTwo) && labels.length >= 3) {
    return labels.slice(-3).join(".");
  }
  return lastTwo;
}

function shannonEntropy(s: string): number {
  if (!s) return 0;
  const counts: Record<string, number> = {};
  for (let i = 0; i < s.length; i++) counts[s[i]] = (counts[s[i]] || 0) + 1;
  let ent = 0;
  for (const k of Object.keys(counts)) {
    const p = counts[k] / s.length;
    ent -= p * Math.log2(p);
  }
  return ent;
}

function isRandomToken(tok: string): boolean {
  if (tok.length < 8) return false;
  const low = tok.toLowerCase();
  if (shannonEntropy(low) >= 3.4) return true;
  if (CONSONANT_RUN_RE.test(low)) return true;
  let transitions = 0;
  for (let i = 1; i < low.length; i++) {
    const d1 = low[i] >= "0" && low[i] <= "9";
    const d0 = low[i - 1] >= "0" && low[i - 1] <= "9";
    if (d1 !== d0) transitions++;
  }
  return transitions >= 4;
}

function countChar(s: string, ch: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) if (s[i] === ch) n++;
  return n;
}

export function extractUrlFeatures(rawUrl: string): Record<string, number> {
  const url = normalizeUrl(rawUrl);
  const { scheme, hostname, path, query } = parseUrlParts(url);
  const isIp = isIpHost(hostname);
  const reg = registrableDomain(hostname);

  let subdomainLevel = 0;
  let subdomainLabels: string[] = [];
  if (!isIp && hostname) {
    let labels = hostname.split(".").filter(Boolean);
    if (labels.length > 2 && labels[0] === "www") labels = labels.slice(1);
    const regLabels = registrableDomain(labels.join(".")).split(".").filter(Boolean);
    subdomainLevel = Math.max(0, labels.length - regLabels.length);
    subdomainLabels = labels.slice(0, subdomainLevel);
  }

  const pathSegments = path.split("/").filter(Boolean);
  const queryParts = query ? query.split("&").filter(Boolean) : [];
  const hostTokens = hostname.includes(".") && !isIp ? hostname.split(".").slice(0, -1) : [hostname];
  const candidateTokens = (hostTokens.join(" ") + " " + path + " " + query).match(/[a-zA-Z0-9]+/g) || [];
  const randomString = candidateTokens.some(isRandomToken) ? 1 : 0;

  const domainInSubdomains = subdomainLabels.some((lbl) => TLD_TOKENS.has(lbl)) ? 1 : 0;
  const pathAndQuery = path + (query ? "?" + query : "");
  const domainInPaths = DOMAIN_IN_PATH_RE.test(pathAndQuery) ? 1 : 0;

  const lowUrl = url.toLowerCase();
  let numSensitive = 0;
  for (const w of SENSITIVE_WORDS) if (lowUrl.includes(w)) numSensitive++;

  const subPathTokens = new Set((subdomainLabels.join(".") + " " + path.toLowerCase()).match(/[a-zA-Z0-9]+/g) || []);
  let embeddedBrand = 0;
  for (const brand of Object.keys(BRAND_OWNERS)) {
    if (BRAND_OWNERS[brand].has(reg)) continue;
    if (subPathTokens.has(brand) || (brand.length >= 5 && [...subPathTokens].some((t) => t.includes(brand)))) {
      embeddedBrand = 1;
      break;
    }
  }

  let numNumeric = 0;
  for (let i = 0; i < url.length; i++) if (url[i] >= "0" && url[i] <= "9") numNumeric++;

  return {
    NumDots: countChar(url, "."),
    SubdomainLevel: subdomainLevel,
    PathLevel: pathSegments.length,
    UrlLength: url.length,
    NumDash: countChar(url, "-"),
    NumDashInHostname: countChar(hostname, "-"),
    AtSymbol: url.includes("@") ? 1 : 0,
    TildeSymbol: url.includes("~") ? 1 : 0,
    NumUnderscore: countChar(url, "_"),
    NumPercent: countChar(url, "%"),
    NumQueryComponents: queryParts.length,
    NumAmpersand: countChar(url, "&"),
    NumHash: url.includes("#") ? 1 : 0,
    NumNumericChars: numNumeric,
    NoHttps: scheme === "https" ? 0 : 1,
    RandomString: randomString,
    IpAddress: isIp,
    DomainInSubdomains: domainInSubdomains,
    DomainInPaths: domainInPaths,
    HttpsInHostname: hostname.includes("https") ? 1 : 0,
    HostnameLength: hostname.length,
    PathLength: path.length,
    QueryLength: query.length,
    DoubleSlashInPath: path.includes("//") ? 1 : 0,
    NumSensitiveWords: numSensitive,
    EmbeddedBrandName: embeddedBrand,
  };
}

export function extractUrlVector(rawUrl: string): number[] {
  const f = extractUrlFeatures(rawUrl);
  return URL_FEATURE_NAMES.map((k) => f[k]);
}

interface RfTree {
  children_left: number[];
  children_right: number[];
  feature: number[];
  threshold: number[];
  leaf_prob: number[];
}

export function scoreUrlOfflineModelA(rawUrl: string): { probability: number; features: Record<string, number>; vector: number[] } {
  const features = extractUrlFeatures(rawUrl);
  const vector = URL_FEATURE_NAMES.map((k) => features[k]);
  const mdl = modelUrlJson as {
    model_type: string;
    trees?: RfTree[];
    scaler_mean?: number[];
    scaler_scale?: number[];
    coef?: number[];
    intercept?: number;
  };
  let probability = 0;
  if (mdl.model_type === "rf_trees" && mdl.trees) {
    let sum = 0;
    for (const t of mdl.trees) {
      let node = 0;
      while (t.children_left[node] !== -1) {
        node = vector[t.feature[node]] <= t.threshold[node] ? t.children_left[node] : t.children_right[node];
      }
      sum += t.leaf_prob[node];
    }
    probability = sum / mdl.trees.length;
  } else if (mdl.model_type === "logistic_regression" && mdl.coef && mdl.scaler_mean && mdl.scaler_scale) {
    let z = mdl.intercept || 0;
    for (let i = 0; i < vector.length; i++) {
      z += ((vector[i] - mdl.scaler_mean[i]) / (mdl.scaler_scale[i] || 1)) * mdl.coef[i];
    }
    probability = 1 / (1 + Math.exp(-z));
  }
  return { probability: Number(probability.toFixed(4)), features, vector };
}
