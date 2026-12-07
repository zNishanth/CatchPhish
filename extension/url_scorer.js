/**
 * CatchPhish shared URL 26-feature extractor & Model A JSON scorer (extension + Node parity).
 * Mirrors backend/ml/features.py 1:1. Zero external dependencies.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.CatchPhishUrlScorer = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const URL_FEATURE_NAMES = [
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
  ];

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

  const BRAND_OWNERS = {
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

  function normalizeUrl(raw) {
    let s = String(raw || "").trim();
    if (!s) return "";
    if (!s.includes("://")) s = "https://" + s;
    return s;
  }

  function parseUrlParts(url) {
    // Parse manually consistent with Python urllib.parse.urlparse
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

    // Strip userinfo and port
    let host = netloc.split("@").pop().toLowerCase();
    if (host.startsWith("[")) {
      const end = host.indexOf("]");
      host = end >= 0 ? host.slice(1, end) : host;
    } else if (host.includes(":")) {
      host = host.split(":")[0];
    }
    host = host.replace(/\.+$/, "");
    return { scheme, hostname: host, path, query };
  }

  function isIpHost(hostname) {
    if (!hostname) return 0;
    if (IPV4_RE.test(hostname)) {
      const octets = hostname.split(".").map(Number);
      if (octets.every((o) => o >= 0 && o <= 255)) return 1;
    }
    if (hostname.includes(":")) return 1; // IPv6
    if (HEX_IP_RE.test(hostname)) return 1;
    const parts = hostname.split(".");
    if (parts.length === 4 && parts.every((p) => /^(?:0x[0-9a-f]+|\d+)$/i.test(p))) return 1;
    return 0;
  }

  function registrableDomain(hostname) {
    if (!hostname || isIpHost(hostname)) return hostname;
    const labels = hostname.split(".").filter(Boolean);
    if (labels.length <= 2) return labels.join(".");
    const lastTwo = labels.slice(-2).join(".");
    if (TWO_LABEL_SUFFIXES.has(lastTwo) && labels.length >= 3) {
      return labels.slice(-3).join(".");
    }
    return lastTwo;
  }

  function shannonEntropy(s) {
    if (!s) return 0.0;
    const counts = Object.create(null);
    for (let i = 0; i < s.length; i++) counts[s[i]] = (counts[s[i]] || 0) + 1;
    let ent = 0.0;
    for (const k in counts) {
      const p = counts[k] / s.length;
      ent -= p * Math.log2(p);
    }
    return ent;
  }

  function isRandomToken(tok) {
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

  function countChar(s, ch) {
    let n = 0;
    for (let i = 0; i < s.length; i++) if (s[i] === ch) n++;
    return n;
  }

  function extractUrlFeatures(rawUrl) {
    const url = normalizeUrl(rawUrl);
    const { scheme, hostname, path, query } = parseUrlParts(url);
    const isIp = isIpHost(hostname);
    const reg = registrableDomain(hostname);

    let subdomainLevel = 0;
    let subdomainLabels = [];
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
    const tokenSrc = hostTokens.join(" ") + " " + path + " " + query;
    const candidateTokens = tokenSrc.match(/[a-zA-Z0-9]+/g) || [];
    const randomString = candidateTokens.some(isRandomToken) ? 1 : 0;

    const domainInSubdomains = subdomainLabels.some((lbl) => TLD_TOKENS.has(lbl)) ? 1 : 0;
    const pathAndQuery = path + (query ? "?" + query : "");
    const domainInPaths = DOMAIN_IN_PATH_RE.test(pathAndQuery) ? 1 : 0;

    const lowUrl = url.toLowerCase();
    let numSensitive = 0;
    for (const w of SENSITIVE_WORDS) if (lowUrl.includes(w)) numSensitive++;

    const subPathSrc = subdomainLabels.join(".") + " " + path.toLowerCase();
    const subPathTokens = new Set(subPathSrc.match(/[a-zA-Z0-9]+/g) || []);
    let embeddedBrand = 0;
    for (const brand of Object.keys(BRAND_OWNERS)) {
      if (BRAND_OWNERS[brand].has(reg)) continue;
      if (subPathTokens.has(brand)) {
        embeddedBrand = 1;
        break;
      }
      if (brand.length >= 5) {
        let matched = false;
        for (const tok of subPathTokens) {
          if (tok.includes(brand)) { matched = true; break; }
        }
        if (matched) { embeddedBrand = 1; break; }
      }
    }

    let numNumeric = 0;
    for (let i = 0; i < url.length; i++) {
      if (url[i] >= "0" && url[i] <= "9") numNumeric++;
    }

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

  function extractUrlVector(rawUrl) {
    const f = extractUrlFeatures(rawUrl);
    return URL_FEATURE_NAMES.map((k) => f[k]);
  }

  function scoreVectorWithModel(vec, modelJson) {
    if (!modelJson) return 0.0;
    if (modelJson.model_type === "rf_trees" && Array.isArray(modelJson.trees)) {
      let sum = 0;
      for (const t of modelJson.trees) {
        let node = 0;
        while (t.children_left[node] !== -1) {
          const featIdx = t.feature[node];
          const thr = t.threshold[node];
          node = vec[featIdx] <= thr ? t.children_left[node] : t.children_right[node];
        }
        sum += t.leaf_prob[node];
      }
      return sum / modelJson.trees.length;
    }
    if (modelJson.model_type === "logistic_regression") {
      let z = modelJson.intercept || 0;
      for (let i = 0; i < vec.length; i++) {
        const s = (vec[i] - modelJson.scaler_mean[i]) / (modelJson.scaler_scale[i] || 1);
        z += s * modelJson.coef[i];
      }
      return 1 / (1 + Math.exp(-z));
    }
    return 0.0;
  }

  function scoreUrlWithModel(rawUrl, modelJson) {
    const vec = extractUrlVector(rawUrl);
    const prob = scoreVectorWithModel(vec, modelJson);
    return { prob, vector: vec, features: extractUrlFeatures(rawUrl) };
  }

  return {
    URL_FEATURE_NAMES,
    registrableDomain,
    extractUrlFeatures,
    extractUrlVector,
    scoreVectorWithModel,
    scoreUrlWithModel,
  };
});
