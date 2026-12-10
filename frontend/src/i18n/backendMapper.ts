export type TranslateFn = (key: string, vars?: Record<string, string | number>) => string;
export type FormatNumFn = (n: number, opts?: Intl.NumberFormatOptions) => string;

/**
 * Translates any backend or offline reason string into the active locale.
 * Handles both exact matches and parameterized patterns from scanner.py,
 * vector_analyzer.py, validate_email.py, and offlineEngine.ts.
 */
export function mapReasonText(raw: string, t: TranslateFn, formatNumber: FormatNumFn): string {
  const s = (raw || "").trim();
  if (!s) return "";

  const exactMap: Record<string, string> = {
    "Invalid URL": "results.reasons.invalidUrl",
    "Not a web link": "results.reasons.notWebLink",
    "Reported as phishing by the community / on-chain registry": "results.reasons.communityReported",
    "Link points to raw IP address": "results.reasons.rawIp",
    "Link points to a raw IP address": "results.reasons.rawIp",
    "Uses '@' user-info trick": "results.reasons.atUserInfo",
    "Link hides its real destination using '@' (user-info trick)": "results.reasons.atUserInfo",
    "Punycode lookalike domain (xn--)": "results.reasons.punycode",
    "Look-alike (punycode) domain": "results.reasons.punycode",
    "URL shortener hides destination": "results.reasons.shortener",
    "URL shortener hides the real destination": "results.reasons.shortener",
    "Unencrypted HTTP": "results.reasons.httpUnencrypted",
    "Not encrypted (http)": "results.reasons.httpUnencrypted",
    "Unusually many subdomains": "results.reasons.manySubdomains",
    "Many hyphens in the domain": "results.reasons.manyHyphens",
    "Heavily percent-encoded URL": "results.reasons.percentEncoded",
    "Many digits in domain": "results.reasons.manyDigits",
    "Very long URL": "results.reasons.longUrl",
    "Credential/urgency keywords in URL": "results.reasons.credentialKeywordsSimple",
    "Well-known domain": "results.reasons.wellKnownDomain",
    "Well-known allowlisted domain": "results.reasons.wellKnownDomain",
    "No risk signals found (unknown site — not verified safe)": "results.reasons.noRiskSignals",
    "No high-risk URL signals found offline": "results.reasons.noOfflineUrlSignals",
    "Urgency / KYC / OTP / credential lure keywords": "results.reasons.smsLureGeneric",
    "SMS contains URL shortener": "results.reasons.smsShortener",
    "SMS classifier indicates commercial spam pattern": "results.reasons.smsSpamPattern",
    "No smishing or scam-script indicators detected": "results.reasons.noSmishing",
    "Internationalized punycode domain (xn--), possible IDN homograph": "results.reasons.idnHomograph",
    "Punycode / Unicode homograph domain": "results.reasons.idnHomograph",
    "Non-ASCII Unicode characters in domain (homograph risk)": "results.reasons.unicodeHomograph",
    "High-consonant / random-looking domain pattern (connect backend for full domain ML)": "results.reasons.highConsonant",
    "Domain passed lexical, homograph, and generated-pattern checks": "results.reasons.domainPassed",
    "Executive / BEC wire-transfer pretext": "results.reasons.becPretext",
    "BEC pattern: executive authority + urgent payment/wire request": "results.reasons.becExecutivePattern",
    "Cloned brand link mismatch detected": "results.reasons.cloneMismatch",
    "Bulk phishing/spam campaign markers": "results.reasons.bulkMarkers",
    "No phishing or BEC indicators detected by rules": "results.reasons.noEmailIndicators",
    "urgent account/credential verification lure": "results.reasons.emailUrgentLure",
    "BEC / wire transfer / invoice pretext": "results.reasons.emailBecInvoice",
    "sensitive credential or financial harvesting": "results.reasons.emailCredentialHarvest",
    "risky attachment or executable lure": "results.reasons.emailRiskyAttachment",
    "Sender name contains a different email address than the real sender": "results.reasons.senderDifferentEmail",
    "Sender domain is a look-alike (punycode) domain": "results.reasons.senderPunycode",
    "Targets or impersonates C-suite/executive role": "results.reasons.whalingExec",
    "High-value wire/payroll/tax/confidential transfer lure": "results.reasons.whalingLure",
    "Third-party app OAuth consent prompt": "results.reasons.oauthConsentPrompt",
    "Risky OAuth redirect_uri or sensitive scope": "results.reasons.oauthRisky",
    "Fake customer-support/social-handle/wallet-recovery lure": "results.reasons.anglerLure",
    "Social support / QR / wallet recovery bait": "results.reasons.supportQrBait",
    "QR payload uses URL shortener": "results.reasons.qrShortener",
    "Quishing pretext (QR-based 2FA/payment/credential lure)": "results.reasons.quishingPretext",
    "No quishing indicators found": "results.reasons.noQuishing",
  };

  if (exactMap[s]) return t(exactMap[s]);

  let m: RegExpMatchArray | null;

  if ((m = s.match(/^Throwaway TLD '\.([^']+)'$/i)) || (m = s.match(/^Domain ends in '\.([^']+)', common in throwaway phishing sites$/i)) || (m = s.match(/^Throwaway\/high-abuse TLD '\.([^']+)'$/i))) {
    return t("results.reasons.throwawayTld", { tld: m[1] });
  }
  if ((m = s.match(/^Imitates '([^']+)' on non-official domain (.+)$/i)) || (m = s.match(/^Imitates '([^']+)' but the real domain is (.+)$/i))) {
    return t("results.reasons.imitatesBrand", { brand: m[1], reg: m[2] });
  }
  if ((m = s.match(/^Credential\/urgent keywords:\s*(.+)$/i))) {
    return t("results.reasons.credentialKeywords", { words: m[1] });
  }
  if ((m = s.match(/^Link text shows ([^\s]+) but it actually goes to ([^\s]+)( \(email tracking link\))?$/i))) {
    return t(m[3] ? "results.reasons.linkTextMismatchTracker" : "results.reasons.linkTextMismatch", {
      claimed: m[1],
      reg: m[2],
    });
  }
  if ((m = s.match(/^Link text claims another domain while pointing to (.+)$/i))) {
    return t("results.reasons.linkTextMismatchSimple", { reg: m[1] });
  }
  if ((m = s.match(/^Offline Model A flagged phishing probability \((\d+(?:\.\d+)?)%\)$/i))) {
    return t("results.reasons.offlineModelAFlag", { pct: formatNumber(Number(m[1])) });
  }
  if ((m = s.match(/^URL-lexical Model A flagged high phishing probability \((\d+(?:\.\d+)?)%\)$/i))) {
    return t("results.reasons.backendModelAFlag", { pct: formatNumber(Number(m[1])) });
  }
  if ((m = s.match(/^Deep 48-feature Model B flagged phishing probability \((\d+(?:\.\d+)?)%\)$/i))) {
    return t("results.reasons.backendModelBFlag", { pct: formatNumber(Number(m[1])) });
  }
  if ((m = s.match(/^Urgency\/banking\/OTP lure keywords:\s*(.+)$/i))) {
    return t("results.reasons.smsLureKeywords", { words: m[1] });
  }
  if ((m = s.match(/^Smishing text classifier flagged message \((\d+(?:\.\d+)?)%\)$/i))) {
    return t("results.reasons.smsClassifierFlag", { pct: formatNumber(Number(m[1])) });
  }
  if ((m = s.match(/^Matches scam call script pattern \((\d+(?:\.\d+)?)%, synthetic signal\)$/i))) {
    return t("results.reasons.scamCallFlag", { pct: formatNumber(Number(m[1])) });
  }
  if ((m = s.match(/^Lookalike domain mentions '([^']+)' outside official domains$/i))) {
    return t("results.reasons.brandLookalike", { brand: m[1] });
  }
  if ((m = s.match(/^Machine-generated domain pattern detected \(([^)]+)\)$/i))) {
    const clsKey = `modelhub.confusionMatrix.classes.${m[1]}`;
    const clsLabel = t(clsKey);
    return t("results.reasons.dgaDetected", { cls: clsLabel !== clsKey ? clsLabel : m[1] });
  }
  if ((m = s.match(/^DNS resolution failed \((.+)\)$/i))) {
    return t("results.reasons.dnsFailed", { err: m[1] });
  }
  if ((m = s.match(/^Sender name says '([^']+)' but the email comes from (.+)$/i))) {
    return t("results.reasons.senderBrandMismatch", { brand: m[1], reg: m[2] });
  }
  if ((m = s.match(/^Sender domain ([^\s]+) uses a TLD common in throwaway phishing sites$/i))) {
    return t("results.reasons.senderSuspiciousTld", { reg: m[1] });
  }
  if ((m = s.match(/^OAuth redirect_uri points to risky destination \(([^)]+)\)$/i))) {
    return t("results.reasons.oauthRedirect", { host: m[1] });
  }
  if ((m = s.match(/^Requests sensitive OAuth scopes:\s*(.+)$/i))) {
    return t("results.reasons.oauthScopes", { scopes: m[1] });
  }
  if ((m = s.match(/^No ([a-z_]+) rule indicators matched$/i))) {
    const vecLabel = t(`vectors.${m[1]}.label`);
    return t("results.reasons.noRulesMatched", { vector: vecLabel });
  }
  if ((m = s.match(/^QR visual structure matches malicious QR profile \((\d+(?:\.\d+)?)%\)$/i))) {
    return t("results.reasons.qrVisualMalicious", { pct: formatNumber(Number(m[1])) });
  }
  if ((m = s.match(/^Could not decode QR image:\s*(.+)$/i))) {
    return t("results.reasons.qrDecodeFailed", { err: m[1] });
  }
  if ((m = s.match(/^Quishing payload ML flagged embedded URL\/string \((\d+(?:\.\d+)?)%\)$/i))) {
    return t("results.reasons.quishingPayloadFlag", { pct: formatNumber(Number(m[1])) });
  }
  if ((m = s.match(/^Offline rule check clear for ([a-z_]+); connect backend for full ML scoring$/i))) {
    const vecLabel = t(`vectors.${m[1]}.label`);
    return t("results.reasons.offlineRuleClear", { vector: vecLabel });
  }

  return s;
}

export function mapSignalName(name: string, t: TranslateFn): string {
  const key = `results.signalNames.${name}`;
  const translated = t(key);
  if (translated && translated !== key) return translated;
  return name;
}

export function mapSignalDetail(detail: string, t: TranslateFn, formatNumber: FormatNumFn): string {
  const s = (detail || "").trim();
  if (!s) return "";
  if (s === "No rule flags") return t("results.signalDetails.noRuleFlags");
  if (s === "No rule hits") return t("results.signalDetails.noRuleHits");
  if (s === "Offline client-side heuristic rules (connect Django backend for full NLP/domain ML)") {
    return t("results.signalDetails.offlineRuleEngineDetail");
  }

  let m: RegExpMatchArray | null;

  if ((m = s.match(/^Offline Model A \(26 URL features, rf_trees JSON\):\s*(\d+(?:\.\d+)?)%$/i))) {
    return t("results.signalDetails.offlineModelADetail", { pct: formatNumber(Number(m[1]), { maximumFractionDigits: 1 }) });
  }
  if ((m = s.match(/^'([^']+)' is allowlisted$/i)) || (m = s.match(/^Registrable domain '([^']+)' is in Tranco top-5k allowlist$/i)) || (m = s.match(/^Domain '([^']+)' is in Tranco top-5k allowlist$/i))) {
    return t("results.signalDetails.allowlistedDetail", { reg: m[1] });
  }
  if ((m = s.match(/^Model A \(26 URL features\) phishing probability:\s*(\d+(?:\.\d+)?)%$/i))) {
    return t("results.signalDetails.backendModelADetail", { pct: formatNumber(Number(m[1]), { maximumFractionDigits: 1 }) });
  }
  if ((m = s.match(/^Model B \(48 features, page fetch=(ok|blocked\/unavailable)\) prob:\s*(\d+(?:\.\d+)?)%$/i))) {
    const status = m[1] === "ok" ? t("results.signalDetails.fetchOk") : t("results.signalDetails.fetchBlocked");
    return t("results.signalDetails.backendModelBDetail", {
      status,
      pct: formatNumber(Number(m[2]), { maximumFractionDigits: 1 }),
    });
  }
  if ((m = s.match(/^Dataset_5971 model predicted '([^']+)' \(smishing prob:\s*(\d+(?:\.\d+)?)%\)$/i))) {
    const clsKey = `modelhub.confusionMatrix.classes.${m[1]}`;
    const clsLabel = t(clsKey);
    return t("results.signalDetails.smishingDetail", {
      cls: clsLabel !== clsKey ? clsLabel : m[1],
      pct: formatNumber(Number(m[2]), { maximumFractionDigits: 1 }),
    });
  }
  if ((m = s.match(/^Scam call script pattern \(synthetic Hinglish\+English model\):\s*(\d+(?:\.\d+)?)%$/i))) {
    return t("results.signalDetails.scamCallDetail", { pct: formatNumber(Number(m[1]), { maximumFractionDigits: 1 }) });
  }
  if ((m = s.match(/^Domain lexical model predicted '([^']+)' \(prob:\s*(\d+(?:\.\d+)?)%\)/i))) {
    const clsKey = `modelhub.confusionMatrix.classes.${m[1]}`;
    const clsLabel = t(clsKey);
    return t("results.signalDetails.domainDetail", {
      cls: clsLabel !== clsKey ? clsLabel : m[1],
      pct: formatNumber(Number(m[2]), { maximumFractionDigits: 1 }),
    });
  }
  if ((m = s.match(/^Resolved A\/AAAA records:\s*(.+)$/i))) {
    return t("results.signalDetails.dnsResolvedDetail", { ips: m[1] });
  }
  if ((m = s.match(/^DNS lookup failed:\s*(.+)$/i))) {
    return t("results.signalDetails.dnsLookupFailedDetail", { err: m[1] });
  }
  if (s.startsWith("Valid TLS certificate")) {
    return t("results.signalDetails.tlsValidDetail");
  }
  if ((m = s.match(/^TLS check did not validate:\s*(.+)$/i))) {
    return t("results.signalDetails.tlsInvalidDetail", { err: m[1] });
  }
  if ((m = s.match(/^Secondary TF-IDF signal \(n=200 dataset, wide CI\):\s*(\d+(?:\.\d+)?)%$/i))) {
    return t("results.signalDetails.emailSecondaryDetail", { pct: formatNumber(Number(m[1]), { maximumFractionDigits: 1 }) });
  }
  if ((m = s.match(/^Decoded QR payload:\s*(.+)$/i))) {
    return t("results.signalDetails.qrDecodedDetail", { payload: m[1] });
  }
  if ((m = s.match(/^QR visual\/structural model \(263 features\):\s*(\d+(?:\.\d+)?)%$/i))) {
    return t("results.signalDetails.qrImageDetail", { pct: formatNumber(Number(m[1]), { maximumFractionDigits: 1 }) });
  }
  if ((m = s.match(/^Kaggle qr-code-quishing-200k payload ML probability:\s*(\d+(?:\.\d+)?)%$/i))) {
    return t("results.signalDetails.quishingPayloadDetail", { pct: formatNumber(Number(m[1]), { maximumFractionDigits: 1 }) });
  }

  // Semicolon-joined reasons list from rules scanners
  if (s.includes("; ")) {
    return s
      .split("; ")
      .map((part) => mapReasonText(part, t, formatNumber))
      .join(" · ");
  }

  return mapReasonText(s, t, formatNumber);
}

export function mapCoverageNote(note: string, vector: string, t: TranslateFn): string {
  const s = (note || "").trim();
  if (!s) return "";
  if (s.includes("model_url.json")) return t("results.coverage.offlineModelA");
  if (s.includes("client-side rules active")) return t("results.coverage.offlineRules");
  if (s.includes("Model A: 26 URL features; Model B: 48 features")) return t("results.coverage.urlBoth");
  if (s.includes("Phishing_Legitimate_full.csv")) return t("results.coverage.urlCsv");
  if (s.includes("Dataset_5971.csv")) return t("results.coverage.smishing");
  if (s.includes("dnsspoofing.csv")) return t("results.coverage.pharming");
  if (s.includes("200-email JSONL")) return t("results.coverage.email");
  if (s.includes("qr-code-quishing-200k")) return t("results.coverage.quishing");
  if (s.startsWith("Rules only:")) {
    const vecLabel = t(`vectors.${vector}.label`);
    return t("results.coverage.rulesOnly", { vector: vecLabel });
  }
  return s;
}

export function mapApiMessage(raw: string, t: TranslateFn, formatNumber: FormatNumFn): string {
  const s = (raw || "").trim();
  if (!s) return "";

  const exact: Record<string, string> = {
    "Invalid credentials": "results.apiMessages.invalidCredentials",
    "No active account found with the given credentials": "results.apiMessages.noActiveAccount",
    "No active account found with the given credentials.": "results.apiMessages.noActiveAccount",
    "Signup failed": "results.apiMessages.signupFailed",
    "Report failed": "results.apiMessages.reportFailed",
    "Chain submission failed": "results.apiMessages.chainFailed",
    "Retrain failed": "results.apiMessages.retrainFailed",
    "Already reported by you": "results.apiMessages.alreadyReported",
    "Successfully reported": "results.apiMessages.successfullyReported",
    "Report this URL first (POST /api/report/).": "results.apiMessages.reportFirst",
    "Blockchain submission failed": "results.apiMessages.blockchainFailed",
    "Provide url, text, domain, QR image_base64, or email subject/body to analyze.": "results.apiMessages.provideAnalyzeInput",
    "Provide a non-empty 'samples' list.": "results.apiMessages.provideSamples",
    "Failed to fetch": "results.apiMessages.networkError",
    "NetworkError when attempting to fetch resource.": "results.apiMessages.networkError",
  };
  if (exact[s]) return t(exact[s]);

  let m: RegExpMatchArray | null;
  if ((m = s.match(/A URL needs reports from (\d+) different users before it can be recorded on-chain \((\d+) so far\)/i))) {
    return t("results.apiMessages.needMoreReporters", {
      needed: formatNumber(Number(m[1])),
      reporters: formatNumber(Number(m[2])),
    });
  }
  if (/user with this email already exists/i.test(s)) return t("results.apiMessages.emailExists");
  if (/user with that username already exists/i.test(s)) return t("results.apiMessages.usernameExists");
  if (/password is too short/i.test(s)) return t("results.apiMessages.passwordTooShort");
  if (/password is too common/i.test(s)) return t("results.apiMessages.passwordTooCommon");
  if (/password is entirely numeric/i.test(s)) return t("results.apiMessages.passwordNumeric");
  if ((m = s.match(/^HTTP (\d+)$/i))) return t("results.apiMessages.httpError", { status: formatNumber(Number(m[1])) });

  return s;
}
