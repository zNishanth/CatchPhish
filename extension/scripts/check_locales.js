const fs = require("fs");
const path = require("path");

const LOCALES_DIR = path.join(__dirname, "..", "locales");
const EXPECTED = ["en", "hi", "kn", "ta", "te", "ml", "bn", "mr", "es", "fr", "ru", "ur"];

function extractPlaceholders(str) {
  const matches = String(str).match(/\{[a-zA-Z0-9_]+\}/g) || [];
  return Array.from(new Set(matches)).sort();
}

const enPath = path.join(LOCALES_DIR, "en.json");
const en = JSON.parse(fs.readFileSync(enPath, "utf8"));
const enKeys = Object.keys(en).sort();

let failed = false;

for (const code of EXPECTED) {
  const p = path.join(LOCALES_DIR, `${code}.json`);
  if (!fs.existsSync(p)) {
    console.error(`Missing locale file: ${code}.json`);
    failed = true;
    continue;
  }
  const data = JSON.parse(fs.readFileSync(p, "utf8"));
  const keys = Object.keys(data).sort();

  const missing = enKeys.filter((k) => !(k in data));
  const extra = keys.filter((k) => !(k in en));
  if (missing.length) {
    console.error(`[${code}] Missing keys (${missing.length}):`, missing.join(", "));
    failed = true;
  }
  if (extra.length) {
    console.error(`[${code}] Extra keys (${extra.length}):`, extra.join(", "));
    failed = true;
  }

  for (const k of enKeys) {
    if (!(k in data)) continue;
    const expectedPh = extractPlaceholders(en[k]);
    const actualPh = extractPlaceholders(data[k]);
    if (JSON.stringify(expectedPh) !== JSON.stringify(actualPh)) {
      console.error(`[${code}] Placeholder mismatch for "${k}": expected ${expectedPh.join(",")} got ${actualPh.join(",")}`);
      failed = true;
    }
  }
}

if (failed) {
  process.exit(1);
}
console.log(`All ${EXPECTED.length} locales verified (${enKeys.length} keys each).`);
