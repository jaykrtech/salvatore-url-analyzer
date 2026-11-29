# Salvatore V2 — Feature Specification

Source of truth: `src/services/featureExtractor.ts` (TypeScript). Python training/benchmark code MUST reproduce it exactly. V1 files are read-only dependencies.

## 1. Normalization & Parsing Pipeline

`extractFeatures(url)` = `normalizeUrl(url)` → `parseUrl(normalized)` → features.

### 1.1 `normalizeUrl` (`src/utils/normalizer.ts`)
1. `null`, `undefined`, non-string, or empty string → `"https://"`.
2. `trim()` whitespace.
3. If length > **2048**, truncate to the first 2048 chars (`substring(0, 2048)`). Truncation happens *before* the scheme prefix is added, so the result may be up to 2056 chars.
4. If it does not match `/^(https?:\/\/|ftp:\/\/|file:\/\/)/i`, prefix `https://` (missing scheme). Other schemes (`javascript:`, `mailto:`, `//host`) are therefore treated as schemeless and prefixed.

Case of the scheme is preserved in the string; `URL` lowercases it.

### 1.2 `parseUrl` (`src/utils/parser.ts`)
Uses WHATWG `new URL(normalized)`:
- `hostname` = `url.hostname` (lowercased, Punycode/IDNA-encoded e.g. `xn--...`, userinfo stripped).
- `@` trap: `https://google.com@evil.com/` → hostname `evil.com` (userinfo `google.com` discarded). `has_at_symbol` still sees `@` in the normalized string.
- IPv4: hostnames are canonicalized by WHATWG (`http://0x7f.1` → `127.0.0.1`).
- IPv6: hostname retains brackets (`[::1]`); it is split on `.` like any hostname, so `tld`/`rootDomain` are meaningless but deterministic. Not matched by `SAFE_IPV4_REGEX`.
- `parts = hostname.split('.')`; `tld = parts.pop() || ''`; `rootDomain = parts.pop() || ''`; `subdomains = remaining parts`. **Multi-part TLDs are not recognised**: `a.b.co.uk` → tld `uk`, rootDomain `co`, subdomains `[a, b]`.
- `protocol` = `url.protocol` minus `:` (`https`, `http`, `ftp`, `file`).
- `path` = `url.pathname` (percent-encoding preserved, `..` resolved, defaults to `/` for special schemes). `query` = `url.search` (**includes leading `?`**, empty string when absent).
- **Malformed fallback** (`new URL` throws, e.g. `https://`, `https://a b`, `https://[bad`): `{protocol:'', hostname: <normalized string>, subdomains:[], rootDomain:'', tld:'', path:'', query:''}`. Note `hostname` is the whole normalized string in this case.

### 1.3 Python parity contract (`ada-url`)
Training code must compute `parsed` byte-for-byte like Node's `new URL()` (both WHATWG):
```python
import ada_url
def parse(normalized):
    try:
        u = ada_url.URL(normalized)
        hostname, protocol = u.hostname, u.protocol.rstrip(':')
        path, query = u.pathname, u.search
        parts = hostname.split('.')
        tld = parts.pop() if parts else ''
        root = parts.pop() if parts else ''
        return dict(protocol=protocol, hostname=hostname, subdomains=parts,
                    rootDomain=root, tld=tld, path=path, query=query)
    except ValueError:   # mirrors the JS catch block
        return dict(protocol='', hostname=normalized, subdomains=[],
                    rootDomain='', tld='', path='', query='')
```
Notes: `parts.pop() || ''` ⇒ empty string if popped element is empty. Lengths are UTF-16 code units in JS; the normalized URL is ASCII after URL parsing except the raw `url_length` / fallback hostname — Python must count UTF-16 units (`len(s.encode('utf-16-le'))//2`) for non-BMP input. Slicing for the 2048 limit must also use UTF-16 units.

## 2. Feature Table

All features are finite numbers; any non-finite value is coerced to `0`. Vector order = index.

| # | Name | Type | Formula | Edge-case guards | V1 dependencies |
|---|------|------|---------|------------------|-----------------|
| 0 | `url_length` | int | `len(normalizedUrl)` | empty input → `len("https://")=8` | `normalizeUrl` |
| 1 | `hostname_length` | int | `len(parsed.hostname)` | fallback: length of whole string | `parseUrl` |
| 2 | `path_length` | int | `len(parsed.path)` | fallback → 0 | `parseUrl` |
| 3 | `query_length` | int | `len(parsed.query)` (incl. `?`) | none → 0 | `parseUrl` |
| 4 | `subdomain_depth` | int | `len(parsed.subdomains)` | single-label host → 0 | `parseUrl` |
| 5 | `hostname_hyphen_count` | int | `count('-' in hostname)` | — | `parseUrl` |
| 6 | `hostname_digit_ratio` | float | `count([0-9]) / len(hostname)` | `0.0` if len = 0 | `parseUrl` |
| 7 | `hostname_vowel_ratio` | float | `count([aeiou]) / count([a-z])` on lowercased hostname | `0.0` if no letters | `parseUrl` |
| 8 | `path_encoding_count` | int | count of `%` in `lower(path)` at index `pos` with `pos + 2 < len(path)`; **uncapped** | — | mirrors `analyzePathAndQuery` (without its cap of 5) |
| 9 | `has_at_symbol` | int (0/1) | `'@' in normalizedUrl` | — | `normalizeUrl` |
| 10 | `is_http_protocol` | int (0/1) | `protocol == 'http'` | fallback protocol `''` → 0 | `parseUrl` |
| 11 | `is_ipv4_host` | int (0/1) | `SAFE_IPV4_REGEX` matches hostname | IPv6/hex-ish forms → 0 | `parseUrl` |
| 12 | `is_suspicious_tld` | int (0/1) | `lower(tld) in SUSPICIOUS_TLDS_SET` | empty tld → 0 | `SUSPICIOUS_TLDS_SET` |
| 13 | `is_url_shortener` | int (0/1) | `lower(hostname) in SHORTENERS_SET` (exact host) | — | `SHORTENERS` |
| 14 | `is_trusted_root` | int (0/1) | any `td` in `TRUSTED_DOMAIN_KEYS`: `host == td` or `host.endswith('.'+td)` | — | `TRUSTED_DOMAINS` |
| 15 | `has_subdomain_brand_confusion` | int (0/1) | `analyzeBrandImpersonation(parsed)` contains id `subdomain_confusion` | trusted exact root → no signals → 0 | `analyzeBrandImpersonation` |
| 16 | `has_char_substitution_brand` | int (0/1) | same, id `char_substitution` | same | `analyzeBrandImpersonation`, `CHAR_SUBSTITUTIONS` |
| 17 | `min_brand_levenshtein_dist` | int ∈ [0,3] | `min over BRAND_NAMES of getBoundedLevenshtein(lower(rootDomain), lower(brand), 2)` | `3` if rootDomain empty or `is_ipv4_host == 1`; bounded fn returns ≤ 3 | `getBoundedLevenshtein`, `BRAND_NAMES` |
| 18 | `auth_bait_keyword_count` | int | tokens of `trim(lower(path)+' '+lower(query))` split on `/[\/\-\_\=\&\?\#\.]+/` with `len>2` and in `AUTH_KEYWORDS_SET` | no cap; empty → 0 | `AUTH_KEYWORDS_SET` |
| 19 | `has_redirect_brand_abuse` | int (0/1) | `analyzePathAndQuery(parsed, normalizedUrl)` contains id `redirect_abuse` | requires redirect param (`next=`,`redirect=`,`url=`,`return=`,`goto=`,`redir=`) and a brand token | `analyzePathAndQuery`, `BRAND_NAMES` |

Other V1 signal ids (not used): `typosquatting`, `auth_bait`, `encoded_path`, `suspicious_file`, `path_depth`.

## 3. Locked JSON Schemas

### 3.1 `src/data/rf_model.json` (< 150 KB)
```json
{
  "version": 1,
  "feature_names": ["<20 names in FEATURE_NAMES order>"],
  "n_features": 20,
  "classes": [0, 1],
  "n_trees": 0,
  "trees": [
    {
      "feature":   [0],
      "threshold": [0.0],
      "left":      [-1],
      "right":     [-1],
      "value":     [0.0]
    }
  ]
}
```
Per tree, parallel arrays indexed by node id (root = 0). Internal node: `feature[i] >= 0`, go `left[i]` if `x[feature[i]] <= threshold[i]` else `right[i]`. Leaf: `feature[i] = -1`, `left = right = -1`, `value[i]` = P(phishing) ∈ [0,1]. Prediction = mean of leaf `value` over trees; label 1 if ≥ 0.5.

### 3.2 `src/data/benchmarks/metrics.json`
```json
{
  "version": 1,
  "model": "rf_model.json",
  "dataset": { "n_train": 0, "n_test": 0, "phishing_ratio": 0.0 },
  "threshold": 0.5,
  "accuracy": 0.0,
  "precision": 0.0,
  "recall": 0.0,
  "f1": 0.0,
  "roc_auc": 0.0,
  "confusion_matrix": { "tp": 0, "fp": 0, "tn": 0, "fn": 0 },
  "model_size_bytes": 0,
  "python_ts_parity_max_abs_diff": 0.0
}
```

### 3.3 `src/data/benchmarks/robustness_metrics.json`
```json
{
  "version": 1,
  "model": "rf_model.json",
  "scenarios": {
    "<scenario_name>": {
      "description": "",
      "n_samples": 0,
      "accuracy": 0.0,
      "recall": 0.0,
      "false_positive_rate": 0.0
    }
  },
  "invariants": {
    "no_nan_or_infinity": true,
    "max_input_length_tested": 2048
  }
}
```
Scenarios cover: empty/malformed input, >2048-char truncation, missing scheme, `@` traps, IPv4/IPv6, Punycode, multi-part TLDs, percent-encoding floods.
