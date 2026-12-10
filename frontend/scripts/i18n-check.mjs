#!/usr/bin/env node
/**
 * i18n completeness & script-purity audit script.
 *
 * 1. Compares every locale JSON in src/i18n/locales/*.json against en.json
 *    and fails if any keys are missing or extra.
 * 2. Checks every non-English locale for values identical to English.
 * 3. Checks non-Latin script locales (hi, mr, ta, bn, te, kn, ml, ur, ru, ja, ko)
 *    for any leftover ASCII Latin alphabetic words [A-Za-z] outside {{var}} tokens.
 * 4. Optionally scans src/ TypeScript/JSX files for suspicious hardcoded English JSX text.
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const localesDir = path.join(rootDir, "src", "i18n", "locales");
const srcDir = path.join(rootDir, "src");

const NON_LATIN_LOCALES = new Set(["hi", "mr", "ta", "bn", "te", "kn", "ml", "ur", "ru", "ja", "ko"]);

function flatten(obj, prefix = "") {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v !== null && typeof v === "object" && !Array.isArray(v)) {
      Object.assign(out, flatten(v, key));
    } else {
      out[key] = v;
    }
  }
  return out;
}

function stripInterpolation(str) {
  return String(str).replace(/\{\{[^}]+\}\}/g, "");
}

function main() {
  const enPath = path.join(localesDir, "en.json");
  if (!fs.existsSync(enPath)) {
    console.error("Missing source locale:", enPath);
    process.exit(1);
  }
  const enFlat = flatten(JSON.parse(fs.readFileSync(enPath, "utf8")));
  const enKeys = Object.keys(enFlat);

  const files = fs
    .readdirSync(localesDir)
    .filter((f) => f.endsWith(".json") && f !== "en.json")
    .sort();

  let hasError = false;

  for (const file of files) {
    const code = file.replace(/\.json$/, "");
    const data = JSON.parse(fs.readFileSync(path.join(localesDir, file), "utf8"));
    const flat = flatten(data);
    const keys = Object.keys(flat);

    const missing = enKeys.filter((k) => !(k in flat));
    const extra = keys.filter((k) => !(k in enFlat));

    if (missing.length > 0) {
      hasError = true;
      console.error(`[${code}] Missing keys (${missing.length}):`, missing.slice(0, 20));
    }
    if (extra.length > 0) {
      hasError = true;
      console.error(`[${code}] Extra keys (${extra.length}):`, extra.slice(0, 20));
    }

    const empty = [];
    const identical = [];
    const latinLeftovers = [];

    for (const key of enKeys) {
      if (!(key in flat)) continue;
      const val = String(flat[key] ?? "");
      if (!val.trim()) {
        empty.push(key);
        continue;
      }
      if (val === String(enFlat[key]) && /[A-Za-z]/.test(val)) {
        identical.push(key);
      }
      if (NON_LATIN_LOCALES.has(code)) {
        const cleaned = stripInterpolation(val);
        const match = cleaned.match(/[A-Za-z]+/g);
        if (match) {
          latinLeftovers.push({ key, match: match.join(", "), val });
        }
      }
    }

    if (empty.length > 0) {
      hasError = true;
      console.error(`[${code}] Empty values (${empty.length}):`, empty);
    }
    if (identical.length > 0) {
      hasError = true;
      console.error(`[${code}] Identical to English (${identical.length}):`, identical.slice(0, 20));
    }
    if (latinLeftovers.length > 0) {
      hasError = true;
      console.error(`[${code}] Leftover ASCII Latin words (${latinLeftovers.length}):`);
      for (const item of latinLeftovers.slice(0, 20)) {
        console.error(`   - ${item.key}: [${item.match}] in "${item.val}"`);
      }
    }

    if (!missing.length && !extra.length && !empty.length && !identical.length && !latinLeftovers.length) {
      console.log(`[${code}] OK (${keys.length} keys, 100% localized)`);
    }
  }

  // Optional heuristic scan of TSX files for hardcoded user-visible English strings
  if (process.argv.includes("--scan-tsx")) {
    const warnings = [];
    function walk(dir) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".tsx")) {
          const text = fs.readFileSync(full, "utf8");
          const lines = text.split(/\r?\n/);
          lines.forEach((line, idx) => {
            const attr = line.match(/(?:placeholder|aria-label|title)=["'][A-Za-z][^"']+["']/);
            if (attr) warnings.push(`${path.relative(rootDir, full)}:${idx + 1} ${attr[0]}`);
          });
        }
      }
    }
    walk(srcDir);
    if (warnings.length) {
      console.warn(`\nTSX literal attribute warnings (${warnings.length}):`);
      warnings.forEach((w) => console.warn("  ", w));
    } else {
      console.log("TSX scan: 0 hardcoded literal attributes found.");
    }
  }

  if (hasError) {
    process.exit(1);
  }
  console.log(`\nAll ${files.length + 1} locales verified (${enKeys.length} keys each).`);
}

main();
