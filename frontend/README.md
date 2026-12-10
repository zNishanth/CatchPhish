# CatchPhish Frontend

React + TypeScript + Vite dashboard for CatchPhish multi-vector phishing detection, live scan telemetry, Model Hub evaluation graphs, confusion matrix explorer, and Web3 community reporting.

## Development

```bash
npm install
npm run dev
npm run build
npm run i18n:check
```

## Adding a new string or language

### Adding a new UI string
1. Add the key under the appropriate namespace (`brand.*`, `nav.*`, `hero.*`, `workbench.*`, `feed.*`, `modelhub.*`, `gauge.*`, `settings.*`, `results.*`, `features.*`) in `src/i18n/locales/en.json`.
2. Add natural, script-pure translations for that exact key in every locale JSON under `src/i18n/locales/` (`hi.json`, `mr.json`, `ta.json`, `bn.json`, `te.json`, `kn.json`, `ml.json`, `ur.json`, `ru.json`, `ja.json`, `ko.json`).
   - Do **not** leave raw English words, acronyms, or Latin-script feature identifiers inside non-Latin locales.
   - Keep `{{variable}}` interpolation tokens intact, and format all numbers/dates via `formatNumber`, `formatPercent`, or `formatTime` from `useLanguage()`.
3. Reference the key at render time using `t("namespace.key")` (never translate once at module import time).
4. If the string comes from the Django backend or `offlineEngine.ts`, add a mapping rule in `src/i18n/backendMapper.ts`.
5. Run `npm run i18n:check` to verify zero missing keys and zero leftover English strings.

### Adding a new language
1. Create `src/i18n/locales/<code>.json` by copying `en.json` and translating every value naturally into the target language and script.
2. Add the language metadata (`code`, `bcp47`, `autonym`, `dir`, `scriptGroup`) to `SUPPORTED_LANGUAGES` in `src/i18n/types.ts`, and register the JSON import in `src/context/LanguageContext.tsx`.
3. Add any required Google Font / fallback stack in `index.html` and `src/styles/sol.css`. If the script uses joined glyphs or ligatures, assign `scriptGroup: "indic"` or `"arabic"` so `text-transform: uppercase` and wide `letter-spacing` are disabled.
4. If the new locale uses a non-Latin script, add its code to `NON_LATIN_LOCALES` in `scripts/i18n-check.mjs` and run `npm run i18n:check`.
