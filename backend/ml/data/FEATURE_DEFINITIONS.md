# CatchPhish Feature Definitions (`Phishing_Legitimate_full.csv`)

`Phishing_Legitimate_full.csv` contains 10,000 rows (`id` + 48 numeric features + `CLASS_LABEL`, where `1 = phishing` [5,000] and `0 = legitimate` [5,000]) **with no raw URL column**.
Because raw URLs are absent, we cannot reverse-verify the exact original extraction scripts for every row. Instead, we consulted the included UCI paper `Phishing Websites Features.docx` (Mohammad, Thabtah & McCluskey) and implemented identical deterministic rules in Python (`backend/ml/features.py`), TypeScript (`frontend/src/lib/urlFeatures.ts`), and browser JS (`extension/url_scorer.js`).

## Model A: 26 URL-Derived Features (Zero-Network Fast Path)

| # | Feature | Type | Exact Definition Implemented | Ambiguity / Caveat |
|---|---|---|---|---|
| 1 | `NumDots` | int | Count of `.` characters in the normalized URL string. | None. |
| 2 | `SubdomainLevel` | int | Hostname labels remaining after stripping optional leading `www.` (when >2 labels) and subtracting the registrable domain labels (2 labels, or 3 for known two-label suffixes like `co.uk`, `co.in`). `0` for IP hosts. | Follows the rule in `Phishing Websites Features.docx` ("omit `www.`, remove ccTLD/SLD, count remaining subdomain labels"). |
| 3 | `PathLevel` | int | Count of non-empty `/`-separated path segments. | None. |
| 4 | `UrlLength` | int | Character length of the normalized URL string (with scheme). | Docx uses `>= 54` as threshold; dataset stores raw character count. |
| 5 | `NumDash` | int | Total `-` characters in URL. | None. |
| 6 | `NumDashInHostname` | int | Total `-` characters in hostname (port stripped). | None. |
| 7 | `AtSymbol` | binary | `1` if `@` is in URL, else `0`. | Matches dataset `{0,1}` range. |
| 8 | `TildeSymbol` | binary | `1` if `~` is in URL, else `0`. | Matches dataset `{0,1}` range. |
| 9 | `NumUnderscore` | int | Total `_` characters in URL. | None. |
| 10 | `NumPercent` | int | Total `%` characters in URL. | None. |
| 11 | `NumQueryComponents` | int | Count of non-empty `&`-separated query parameters. | None. |
| 12 | `NumAmpersand` | int | Total `&` characters in URL. | None. |
| 13 | `NumHash` | binary | `1` if `#` is in URL, else `0`. | Dataset column `max=1`, so treated as binary presence. |
| 14 | `NumNumericChars` | int | Count of ASCII digits `0`–`9` in URL. | None. |
| 15 | `NoHttps` | binary | `0` if scheme is `https`, else `1`. | **Distribution-shift caveat:** In `Phishing_Legitimate_full.csv`, 9,888/10,000 rows have `NoHttps=1` and 94/112 `https` rows are phishing. Modern top sites use `https://`, creating a large domain shift if uncorrected. |
| 16 | `RandomString` | binary | **Ambiguous feature:** `1` if any alphanumeric token (length >= 8) in hostname (excluding TLD), path, or query has Shannon entropy >= 3.4, >= 5 consecutive consonants, or >= 4 letter/digit transitions; else `0`. | Dataset provides only `{0,1}` without the original heuristic threshold; chosen threshold catches hex hashes, base64-like tokens, and DGA strings while leaving normal English words (`products`, `overview`, `security`) as `0`. |
| 17 | `IpAddress` | binary | `1` if hostname is an IPv4 address, IPv6 address, integer IP (`>= 8` digits), or `0x`-hex dotted quad; else `0`. | Matches `Phishing Websites Features.docx` (includes hex-encoded IPs). |
| 18 | `DomainInSubdomains` | binary | `1` if any TLD token (`com`, `net`, `org`, `info`, `biz`, `co`, `in`, `uk`, `edu`, `gov`, etc.) appears as a standalone subdomain label before the registrable domain; else `0`. | Catches `paypal.com.evil.tk`. |
| 19 | `DomainInPaths` | binary | **Ambiguous feature:** `1` if path or query contains a domain/file-like pattern matching `[a-z0-9-]{2,}\.(com|net|org|info|biz|co|in|uk|ru|de|xyz|top|tk|ml|ga|cf|gq|html|htm|php)`; else `0`. | Dataset has 42.9% `1`s, consistent with `.html`/`.php`/domain strings in path/query. |
| 20 | `HttpsInHostname` | binary | **Ambiguous feature:** `1` if substring `"https"` appears anywhere inside `hostname` (excluding scheme); else `0`. | Matches `Phishing Websites Features.docx` example `http://https-www-paypal...soft-hair.com/`. Note: in `Phishing_Legitimate_full.csv`, this column is `0` for all 10,000 rows. |
| 21 | `HostnameLength` | int | Character length of `hostname` (port stripped). | None. |
| 22 | `PathLength` | int | Character length of URL path. | None. |
| 23 | `QueryLength` | int | Character length of URL query string (excluding `?`). | None. |
| 24 | `DoubleSlashInPath` | binary | `1` if `"//"` appears in `path`; else `0`. | Matches `Phishing Websites Features.docx` (`//` after scheme). |
| 25 | `NumSensitiveWords` | int | **Ambiguous feature:** Count of matched security/banking lure words from the 16-word list (`secure`, `account`, `webscr`, `login`, `ebayisapi`, `signin`, `banking`, `confirm`, `verify`, `update`, `password`, `kyc`, `otp`, `wallet`, `suspend`, `paypal`) in lowercased URL. | Dataset `min=0, max=3`; exact original vocabulary is undocumented. |
| 26 | `EmbeddedBrandName` | binary | **Ambiguous feature:** `1` if any of 25 protected brands appears in subdomain labels or URL path while the registrable domain is NOT an official owner of that brand; else `0`. | Protects PayPal, Google, Microsoft, Apple, Amazon, HDFC, SBI, ICICI, Paytm, etc. |

## Model B: Additional 22 Page-Derived Features (`deep=True` only via `ml/safe_fetch.py`)

Computed only when `deep=True` after an SSRF-validated HTTP GET (`ml/safe_fetch.py`) and parsed with BeautifulSoup:
- `PctExtHyperlinks`, `PctExtResourceUrls`, `ExtFavicon`, `InsecureForms`, `RelativeFormAction`, `ExtFormAction`, `AbnormalFormAction`, `PctNullSelfRedirectHyperlinks`, `FrequentDomainNameMismatch`, `FakeLinkInStatusBar` (`onmouseover`), `RightClickDisabled` (`event.button==2`/`contextmenu`), `PopUpWindow` (`window.open`), `SubmitInfoToEmail` (`mailto:`), `IframeOrFrame`, `MissingTitle`, `ImagesOnlyInForm`.
- Ternary rule-transformed (`{-1, 0, 1}`) features matching `Phishing Websites Features.docx` thresholds: `SubdomainLevelRT`, `UrlLengthRT`, `PctExtResourceUrlsRT`, `AbnormalExtFormActionR`, `ExtMetaScriptLinkRT`, `PctExtNullSelfRedirectHyperlinksRT`.
