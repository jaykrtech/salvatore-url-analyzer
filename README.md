# SALVATORE
### Dual-Engine Offline URL Threat Analyzer (Deterministic Heuristics + Experimental On-Device Random Forest)

> A fully offline, privacy-first mobile application that assesses URL-based threats (phishing, typosquatting, redirect abuse, brand impersonation) using two parallel analysis tracks: a deterministic heuristic engine and a static, on-device Random Forest classifier that serves as an experimental second opinion. No network calls are made at runtime.

---

## Table of Contents

1. [What This App Is (and Is Not)](#what-this-app-is)
2. [Architecture Overview](#architecture-overview)
3. [Project Structure](#project-structure)
4. [Analysis Pipeline](#analysis-pipeline)
5. [Backend: V1 Deterministic Engines](#backend-v1-deterministic-engines)
6. [Backend: V2 On-Device ML Track](#backend-v2-on-device-ml-track)
7. [Model Evaluation](#model-evaluation)
8. [Known Limitations](#known-limitations)
9. [Frontend: Screens & Components](#frontend-screens--components)
10. [Developer Commands & CLI Scripts](#developer-commands--cli-scripts)
11. [Constants & Configuration](#constants--configuration)
12. [Types & Utilities](#types--utilities)
13. [Scoring System](#scoring-system)
14. [Threat Encyclopedia](#threat-encyclopedia)
15. [Running the App](#running-the-app)
16. [Test Cases](#test-cases)
17. [Architecture Decision Records](#architecture-decision-records)
18. [Credits & Data Sources](#credits--data-sources)

---

## What This App Is

**SALVATORE is a dual-engine, offline URL threat analyzer.**

| It IS | It is NOT |
|---|---|
| A deterministic heuristic analyzer (V1) with explainable, per-signal scoring | A cloud scanner |
| Paired with a static, on-device Random Forest classifier (`rf_model.json`) | A real-time blocklist or reputation lookup |
| Combined through a rule that lets ML raise a V1 Moderate result to High | A behavioral malware sandbox |
| A privacy-preserving tool: no URL ever leaves the device | A network-dependent service |

The V1 engine extracts structural, lexical, semantic, and entropic features from a URL string and accumulates weighted suspicion indicators. The V2 track converts the same URL into a fixed 20-feature vector and evaluates it against a Random Forest stored as flat JSON arrays. A hybrid layer combines the two verdicts. The model is an experimental second opinion: it has material error rates (see [Known Limitations](#known-limitations)) and should not be read as a determination that a URL is safe or malicious. Every analysis runs entirely on-device.

### Shipped model

| Property | Value |
|---|---|
| Model | Random Forest, `salvatore-multisource-v5` |
| Size | 100 trees, at most 22 leaves per tree, 145,361 bytes |
| Input | 20 URL-string features |
| Decision threshold | 0.5 |
| Held-out PhiUSIIL result | Accuracy 86.8%, recall 77.3%, false-positive rate 6.0% (homepage URLs only for legitimate sites) |
| PhreshPhish result (cohort not used for selection) | Accuracy 73.6%, recall 60.6%, false-positive rate 13.4% |

Details are in [Model Evaluation](#model-evaluation).

---

## Architecture Overview

```
User Input (URL String)
        |
        v
+-------------------+
|   Normalizer      |  Prepend protocol, trim whitespace
+--------+----------+
         |
         v
+-------------------+
|   URL Parser      |  protocol, hostname, subdomains,
+--------+----------+  rootDomain, TLD, path, query
         |
         +-----------------------------------------------+
         |                                               |
         v                                               v
+--------------------------------------+   +-----------------------------------------+
| V1 Deterministic Engine              |   | V2 On-Device ML Track                   |
| (urlAnalyzer.ts)                     |   |                                         |
|                                      |   | featureExtractor.ts                     |
|  heuristics.ts                       |   |   20-feature vector                     |
|  brandImpersonation.ts               |   |   idx 0-9   raw lexical                 |
|  entropyEngine.ts                    |   |   idx 10-19 read-only derived security  |
|  pathAnalyzer.ts                     |   |        |                                |
|        |                             |   |        v                                |
|        v                             |   | mlEngine.ts                             |
|  suppressionEngine.ts                |   |   flat parallel-array RF traversal      |
|        |                             |   |   + Saabas per-tree path               |
|        v                             |   |     contribution deltas                 |
|  scoringEngine.ts                    |   |        |                                |
|   0-100 suspicion indicator          |   |        v                                |
|   + confidence                       |   |   MlPrediction (probability,            |
|        |                             |   |   confidence, top-5 features, latency)  |
+--------+-----------------------------+   +-------------------+---------------------+
         |                                                     |
         +--------------------------+--------------------------+
                                    |
                                    v
                  +-------------------------------------+
                  | computeHybridVerdict()              |
                  | upgrade-only arbitration:           |
                  |  V1 Critical (>= 76) unchanged      |
                  |  V1 High (51-75)     unchanged      |
                  |  V1 Low (<= 25)      unchanged      |
                  |  V1 Moderate (26-50) -> High if     |
                  |   ML probability >= 0.7             |
                  +------------------+------------------+
                                     |
                                     v
                  +-------------------------------------+
                  | computeDisplayRisk()                |
                  | one level, risk score, and color    |
                  +-------------------------------------+
```

---

## Project Structure

```
salvatore-url-analyzer/
|
+-- app/                          # Expo Router pages (file-based routing)
|   +-- _layout.tsx               # Root layout: stack navigator, status bar, splash
|   +-- index.tsx                 # Entry point -> HomeScreen
|   +-- result.tsx                # Results page -> ResultScreen
|   +-- benchmarks.tsx            # Model benchmarks page -> BenchmarksScreen
|   +-- threat-info.tsx           # Threat encyclopedia page -> ThreatInfoScreen
|
+-- src/
|   +-- screens/
|   |   +-- HomeScreen.tsx        # URL input + validation + analysis trigger
|   |   +-- ResultScreen.tsx      # Single-verdict report, Model Analysis section, Copy Report
|   |   +-- BenchmarksScreen.tsx  # Offline model benchmark display
|   |   +-- ThreatInfoScreen.tsx  # Threat Encyclopedia (collapsible, auto-scroll)
|   |
|   +-- components/
|   |   +-- RiskCard.tsx          # Risk score dial, risk level, confidence badge
|   |   +-- RiskGauge.tsx         # Gauge primitive
|   |   +-- ModelAnalysisSection.tsx # Experimental model score and top 5 factors
|   |   +-- BreakdownItem.tsx     # Single heuristic finding + info button
|   |   +-- BrandImpersonationCard.tsx
|   |   +-- PathAnalysisCard.tsx
|   |
|   +-- services/
|   |   +-- urlAnalyzer.ts        # V1 orchestrator: runs the full V1 pipeline
|   |   +-- heuristics.ts         # Structural heuristics (IP, TLD, length, etc.)
|   |   +-- brandImpersonation.ts # Typosquatting, char-sub, subdomain confusion
|   |   +-- entropyEngine.ts      # Machine-generated domain detection
|   |   +-- pathAnalyzer.ts       # Path/query semantic analysis
|   |   +-- suppressionEngine.ts  # False-positive dampening for trusted domains
|   |   +-- scoringEngine.ts      # Weighted accumulation + severity floors
|   |   +-- featureExtractor.ts   # V2: 20-feature deterministic extractor
|   |   +-- mlEngine.ts           # V2: RF inference, Saabas attributions, hybrid verdict, display risk
|   |   +-- modelAnalysis.ts      # V2: model score, verdict note, factor text, report lines
|   |
|   +-- constants/                # Static reference data
|   |   +-- brands.ts
|   |   +-- authKeywords.ts
|   |   +-- charSubstitutions.ts
|   |   +-- shorteners.ts
|   |   +-- suspiciousTlds.ts
|   |
|   +-- data/
|   |   +-- threatDatabase.ts     # Encyclopedia content
|   |   +-- rf_model.json         # Flat-array Random Forest (100 trees)
|   |   +-- modelFeatureInfo.ts   # Plain-language names and explanations for the 20 features
|   |   +-- benchmarks/
|   |       +-- metrics.json              # Engine metrics
|   |       +-- robustness_metrics.json   # Mutation robustness
|   |
|   +-- types/
|   |   +-- engine.ts             # V1 interfaces (frozen) + appended V2 feature types
|   |
|   +-- utils/
|       +-- parser.ts
|       +-- normalizer.ts
|       +-- validators.ts
|       +-- levenshtein.ts
|
+-- scripts/
|   +-- extract_batch.ts          # Offline batch feature extraction (txt/csv -> json)
|   +-- eval_v1.ts                # Offline batch evaluation of the V1 engine
|   +-- generate_fixture.ts       # Deterministic edge-case fixture generator
|
+-- ml/                           # Python training and evaluation pipeline
|   +-- data/README.md            # Dataset sources, splits, and reproduction steps
|
+-- docs/
|   +-- FEATURE_SPEC.md           # Feature extraction specification (source of truth for parity)
|
+-- tests/                        # 115 unit tests (node:test via tsx)
|   +-- fixtures/fixture.json
|   +-- heuristics.test.ts
|   +-- brandImpersonation.test.ts
|   +-- suppression.test.ts
|   +-- scoring.test.ts
|   +-- featureExtractor.test.ts
|   +-- mlEngine.test.ts
|   +-- modelAnalysis.test.ts
|   +-- test_feature_parity.py    # Python feature extractor parity (run separately)
|
+-- assets/images/                # App icons, splash screen assets
+-- app.json                      # Expo configuration
+-- tsconfig.json                 # TypeScript configuration
+-- package.json                  # Dependencies and scripts
```

---

## Analysis Pipeline

Both tracks run synchronously with no network access: V1 when the URL is submitted on the home screen, ML when the result screen opens.

### Stage 1 — Normalization (`normalizer.ts`)
Prepends `https://` if no protocol is present, trims whitespace, and bounds input length so the built-in `URL` parser can process it.

### Stage 2 — Structural Parsing (`parser.ts`)
Decomposes the URL using the native `URL` API:
```
https://paypal.login.verify.evil.xyz/account/confirm?next=https://paypal.com

protocol   -> https
hostname   -> paypal.login.verify.evil.xyz
subdomains -> ['paypal', 'login', 'verify']
rootDomain -> evil
tld        -> xyz
path       -> /account/confirm
query      -> ?next=https://paypal.com
```

### Stage 3 — Two parallel tracks

**V1 Deterministic Engine.** Four detection engines run on the same `ParsedUrl`:

| Engine | What it detects |
|---|---|
| `heuristics.ts` | HTTP, raw IP, suspicious TLD, domain length, hyphen abuse, subdomain depth, @ symbol, URL shorteners |
| `brandImpersonation.ts` | Subdomain trust confusion, character substitution, Levenshtein typosquatting |
| `entropyEngine.ts` | Machine-generated domain patterns via digit/vowel ratio and alphanumeric clustering |
| `pathAnalyzer.ts` | Auth bait keywords, redirect parameters naming a brand, excessive URL encoding, suspicious file extensions, deep path structure |

Their results pass through `suppressionEngine.ts` (trust calibration) and `scoringEngine.ts` (0–100 suspicion indicator plus an independent confidence level).

**V2 ML Track.** `featureExtractor.ts` produces a 20-feature vector; `mlEngine.ts` evaluates the Random Forest and computes per-feature attributions. See [Backend: V2 On-Device ML Track](#backend-v2-on-device-ml-track).

### Stage 4 — Hybrid arbitration
`computeHybridVerdict()` combines the V1 report and the ML prediction into a single verdict.

---

## Backend: V1 Deterministic Engines

### `heuristics.ts` — Structural Heuristics Engine

| Signal ID | Trigger Condition | Base Score | Tier |
|---|---|---|---|
| `https_check` | Protocol is HTTP, not HTTPS | 10 | Weak |
| `ip_detection` | Hostname matches IPv4 regex | 30 | Critical |
| `tld_check` | TLD in SUSPICIOUS_TLDS list | 15 | Strong |
| `length_check` | Domain > 30 chars | 10 | Moderate |
| `hyphen_check` | Domain has > 4 hyphens | 20 | Strong |
| `subdomain_depth` | > 3 subdomain levels | 15 | Strong |
| `at_symbol` | `@` present in URL | 35 | Critical |
| `shortener_check` | Hostname in SHORTENERS list | 15 | Moderate |

### `brandImpersonation.ts` — Brand Impersonation Engine

Three detection types. A hostname whose root is itself a trusted domain is skipped:

**Type E (Subdomain Confusion)** — runs first, highest weight:
`paypal.com.evil.xyz` has "paypal.com" in a subdomain while the actual root is "evil.xyz".

**Type B (Character Substitution)**:
Deobfuscates the domain using the `charSubstitutions.ts` map (`0->o`, `1->l`, `3->e`, etc.), then checks whether the result matches a trusted brand root.

**Type C (Typosquatting)**:
Levenshtein edit distance against every trusted brand root. Triggers at edit distance 1 on root names of 5+ chars, or distance 2 on root names of 7+ chars; both are Critical. It runs only when neither of the other two types matched.

### `entropyEngine.ts` — Entropy Analysis Engine

Computes three signals from the full hostname (hostnames under 5 characters are skipped):
- **Digit density**: `digits / totalLength > 0.30`
- **Vowel ratio**: `vowels / letters < 0.20` (only if > 5 letters)
- **Consecutive randomness**: a run of 8+ letters or digits, unless the whole hostname is only letters or only digits. A dot counts as neither, so an ordinary long label such as `malicious.net` also matches.

Score caps at 18 and the tier is always `moderate`; entropy alone never forces a high risk classification.

### `pathAnalyzer.ts` — Path & Query Semantic Analyzer

Tokenizes the path and query by splitting on `/ - _ = & ? # .`. Checks:

| Signal ID | Detection Method |
|---|---|
| `auth_bait` | 2+ auth keyword tokens from `authKeywords.ts` (the last path segment is currently missed unless a delimiter follows it) |
| `redirect_abuse` | Query contains redirect params (`next`, `redirect`, `url`, `return`, `goto`, `redir`) and a brand name appears as a token in the path or query |
| `encoded_path` | 3+ percent-encoded sequences (`%XX`) in the path |
| `suspicious_file` | Path ends in `.exe`, `.scr`, `.bat`, `.ps1`, `.cmd`, `.apk`, `.vbs`, `.lnk` |
| `path_depth` | > 5 path segments |

### `suppressionEngine.ts` — False Positive Suppression

For example, `https://accounts.google.com/signin/verify?next=https://paypal.com` triggers `redirect_abuse`, a Critical signal that would floor an untrusted URL at 76. On this trusted root it scores 3.

1. Checks whether the hostname is a `TRUSTED_DOMAINS` entry or a subdomain of one.
2. If matched: sets `isTrustedRoot = true` and a suppression multiplier of 0.4 (0.32 when an entropy signal fires on an `api.`, `cdn.`, `assets.`, `static.`, `developer.`, or `auth.` host).
3. Marks `auth_bait`, `path_depth`, `redirect_abuse`, and (on those hosts) `entropy_analysis` for individual suppression, which scales each to 30%.
4. The scoring engine applies the multiplier to the accumulated score, then again to the final value.

### `scoringEngine.ts` — Weighted Accumulation Engine

Scores are weighted heuristic suspicion indicators, not probabilities.

```
for each triggered signal:
  effectiveRisk = baseScore x suppressionFactor
  riskAccumulator += effectiveRisk
```

**Severity risk floor.** Only unsuppressed `critical` tier signals set a minimum score of 76; on a trusted root that floor is dampened too. Strong, moderate, and weak signals accumulate naturally.

**Confidence axis** (independent of risk):
```
critical signal -> +25    strong -> +12    moderate -> +6    weak -> +3
@ symbol -> +10 bonus
```

**Risk classification**:
| Score Range | Level |
|---|---|
| 76–100 | Critical |
| 51–75 | High |
| 26–50 | Moderate |
| 0–25 | Low |

---

## Backend: V2 On-Device ML Track

### `featureExtractor.ts` — 20-Feature Vector

`extractFeatures(url)` is pure, deterministic, offline, and guards against NaN/Infinity. It reuses V1 parsing and brand/path signals as read-only dependencies. The authoritative specification, including normalization rules and the Python parity contract for training, is `docs/FEATURE_SPEC.md`. The feature order is defined by `FEATURE_NAMES` in `src/types/engine.ts`.

| Indices | Group | Features |
|---|---|---|
| 0–9 | Raw lexical | `url_length`, `hostname_length`, `path_length`, `query_length`, `subdomain_depth`, `hostname_hyphen_count`, `hostname_digit_ratio`, `hostname_vowel_ratio`, `path_encoding_count`, `has_at_symbol` |
| 10–19 | Derived security (read-only, built on frozen V1 constants and signals) | `is_http_protocol`, `is_ipv4_host`, `is_suspicious_tld`, `is_url_shortener`, `is_trusted_root`, `has_subdomain_brand_confusion`, `has_char_substitution_brand`, `min_brand_levenshtein_dist`, `auth_bait_keyword_count`, `has_redirect_brand_abuse` |

### `mlEngine.ts` — Random Forest Inference

- **Model format.** `rf_model.json` stores each tree as flat parallel arrays (`feature`, `threshold`, `left`, `right`, `value`), with `-2` marking a leaf. There is no object graph, no native module, and no runtime model parser beyond `JSON`.
- **Traversal.** For each tree, start at node 0 and follow `features[name] <= threshold` to the left child, otherwise the right child, until a leaf. The forest probability is the mean of leaf values across trees.
- **Saabas attributions.** At each step, the change in node value (`value[child] - value[parent]`) is credited to the splitting feature. Deltas are summed per feature per tree, then averaged across trees. The five features with the largest absolute mean contribution are returned as `topFeatures`, each with its signed mean contribution and the observed feature value.
- **Output.** `MlPrediction` carries `probability`, `isMalicious` (probability >= 0.5), a `confidence` level derived from distance to 0.5, `latencyMs`, and `topFeatures`.
- **Size budget.** The model is kept under 150,000 bytes (currently 145,361) so it ships inside the Expo Go bundle with pure TypeScript inference.

### `computeHybridVerdict()` — Upgrade-Only Arbitration

A V1 Moderate result becomes High when the ML probability is 0.7 or above. Every other result is the V1 result, unchanged. ML never lowers a verdict.

| V1 level | ML probability | Hybrid verdict |
|---|---|---|
| Moderate (26–50) | >= 0.7 | High |
| Moderate (26–50) | < 0.7 | Moderate |
| Low, High, Critical | any | Same as V1 |

The upgrade is gated by `hybrid_validation.enable_arbitration` in `metrics.json` (currently `true`) and can be overridden per call. The result is marked `ml_arbitrated` only when ML raised the verdict, and `v1_authoritative` otherwise. This rule is the one evaluated in `ml/evaluate.py`. The 0.7 upgrade cutoff is separate from the 0.5 threshold behind `isMalicious`.

### `computeDisplayRisk()` — Displayed Result

The app shows one level, one risk score, and one color.

| Case | Level | Risk score | Color |
|---|---|---|---|
| Model raised the verdict | High | The larger of the V1 score and 51 | High |
| All other results | V1 level | V1 score | V1 color |

The number is a 0–100 risk score, not a probability. A score raised to 51 marks the bottom of the High band and is not a measurement from the model. The confidence shown beside it always comes from the V1 signals.

---

## Model Evaluation

Figures come from `src/data/benchmarks/metrics.json` and `robustness_metrics.json` unless stated otherwise. Values marked "computed" are derived from those files. Percentages are rounded.

### Training data

| Source | Rows | Share of total sample weight (computed) |
|---|---:|---:|
| PhiUSIIL training split | 165,278 | 30% together with path variants |
| Synthetic path and query variants of PhiUSIIL training URLs | 73,438 | (included above) |
| Historical external URLs, plus the same number of protocol-swapped variants | 11,642 + 11,642 | 15% |
| PhishFusion | 62,371 | 15% |
| PhishTank-sourced corpus with phishing and benign labels | 19,068 | 40% |

Sources and preparation steps are described in `ml/data/README.md`.

### PhiUSIIL held-out test

35,392 URLs (20,228 legitimate, 15,164 phishing), with no registrable domain shared with the PhiUSIIL training or validation splits. All legitimate URLs in this test are homepages.

| Engine | Accuracy | Precision | Recall | F1 | False-positive rate | ROC AUC |
|---|---:|---:|---:|---:|---:|---:|
| V1 Primary (score >= 51) | 58.4% | 99.1% | 3.0% | 0.058 | 0.02% | 0.718 |
| V1 Sensitive (score >= 26) | 63.3% | 99.7% | 14.5% | 0.253 | 0.03% | 0.718 |
| Random Forest (p >= 0.5) | 86.8% | 90.6% | 77.3% | 0.834 | 6.0% | 0.946 |

Median Random Forest inference time was 0.052 ms per URL, excluding feature extraction, measured under Node during evaluation. It has not been measured on a phone.

### PhreshPhish test cohorts

Each cohort holds 5,000 URLs from the PhreshPhish test split, 2,500 per class, one per registrable domain.

| Cohort | Role | Accuracy | Precision | Recall | F1 | False-positive rate | ROC AUC |
|---|---|---:|---:|---:|---:|---:|---:|
| First | Used to select the model | 72.2% | — | — | — | — | — |
| Second | Not used for fitting or selection | 73.6% | 81.9% | 60.6% | 0.697 | 13.4% | 0.741 |

The first-cohort figure is the selected candidate's `diagnostic_accuracy` in `metrics.json` and is not an independent estimate. The second-cohort figures come from `ml/fresh_check.json`: 984 of 2,500 phishing URLs were missed and 336 of 2,500 legitimate URLs were flagged. Both cohorts are class-balanced, so precision on real traffic, where phishing is rarer, would differ.

### Hybrid verdict, before and after

Measured on the PhiUSIIL validation split (34,698 URLs), where a High or Critical verdict counts as a detection.

| Verdict | Recall (computed) | F1 | False-positive rate |
|---|---:|---:|---:|
| V1 alone | 2.9% (416 of 14,551) | 0.056 | 0.03% |
| Hybrid | 14.6% (2,127 of 14,551) | 0.255 | 0.03% |

Recall is computed from the recorded F1 and false-positive rate, using the validation class counts in `ml/data/README.md`. The same split was used to decide whether to enable arbitration, so these figures are not an independent estimate. Hybrid recall stays low because ML can act only on URLs that V1 already rates Moderate.

### Feature ablation

PhiUSIIL held-out test, Random Forest only.

| Features | Accuracy | Precision | Recall | F1 | False-positive rate | ROC AUC |
|---|---:|---:|---:|---:|---:|---:|
| Lexical 10 | 73.6% | 81.6% | 49.5% | 0.616 | 8.4% | 0.784 |
| Derived 10 | 75.0% | 80.0% | 55.5% | 0.656 | 10.4% | 0.719 |
| Combined 20 | 86.8% | 90.6% | 77.3% | 0.834 | 6.0% | 0.946 |

### Mutation robustness

Fixed offline transformations applied to PhiUSIIL test URLs: 500 phishing and 500 legitimate per family (percent-encoding: 500 phishing only). Mutated URLs keep their source labels. "Detection" is recall on phishing URLs before and after mutation. "FPR" is the share of mutated legitimate URLs flagged.

| Mutation family | V1 detection | V1 FPR | RF detection | RF FPR |
|---|---:|---:|---:|---:|
| Homoglyph substitution | 1.6% → 3.4% | 0.0% | 85.2% → 95.2% | 93.2% |
| Hyphen insertion | 3.2% → 7.2% | 0.0% | 77.4% → 92.4% | 36.0% |
| Subdomain brand prepend | 3.2% → 96.0% | 100.0% | 77.4% → 76.0% | 9.8% |
| Path auth expansion | 4.0% → 4.0% | 0.0% | 77.8% → 76.2% | 5.0% |
| Percent-encoding obfuscation | 7.4% → 7.4% | n/a | 43.6% → 41.0% | n/a |

A rise in detection is not by itself an improvement. Where the false-positive rate is also high, the engine is reacting to the mutation rather than to whether the site is malicious.

---

## Known Limitations

**Bare domains are flagged.** The model often scores a legitimate domain as phishing when it is written without `www.`. Scores from the shipped model for `https://` URLs with no trailing slash:

| Domain | Without `www.` | With `www.` |
|---|---:|---:|
| `github.com` | 0.62 | 0.29 |
| `google.com` | 0.65 | 0.34 |
| `wikipedia.org` | 0.64 | 0.29 |
| `amazon.com` | 0.65 | 0.34 |

A likely cause is the training data: `ml/data/README.md` records that every legitimate URL in the PhiUSIIL training split is an HTTPS `www.` homepage. The model cannot change a V1 Low result, but the Model Analysis section does show its score and factors. A well-known site can therefore show a Low verdict beside a model score above 50. Factors can also run against intuition: for `https://github.com`, being on the trusted domain list *raises* the model score.

**Phishing URLs with paths are often missed.** On the PhiUSIIL test, the model missed 3,069 of 5,049 phishing URLs that have a path (60.8%, computed), against 376 of 10,115 at the root path (3.7%, computed).

**The PhiUSIIL test has no legitimate URLs with paths.** Its 6.0% false-positive rate and 90.6% precision say nothing about ordinary links to pages within a site. In a small convenience sample of 26 funding links taken from `package-lock.json` and assumed benign, 19 were flagged. That sample also informed development.

**Three features are never used.** The forest has no splits on `is_url_shortener`, `has_char_substitution_brand`, or `has_redirect_brand_abuse`. They are computed but cannot affect the score.

**The first PhreshPhish cohort was used to choose the model.** Accuracy on it carried 40% of the selection score. Use the second cohort for an estimate of performance. The PhiUSIIL test split was also reused during development.

**Parity with the original scikit-learn model has not been independently reproduced.** The training pipeline records a maximum difference of about 5.3e-14 between scikit-learn and TypeScript probabilities on the PhiUSIIL test. The scikit-learn model file is not in the repository, so that check was not repeated during app integration. What was repeated is a comparison of the TypeScript engine with a separate Python traversal of the exported JSON on the 40 fixture URLs, which showed no difference.

**Scores near 0.5 are weak evidence.** Small changes in URL form can move a result across the threshold. For example, `https://paypal.com.evil.xyz/` scores 0.48.

---

## Frontend: Screens & Components

### `HomeScreen.tsx`
URL input, validated on submit via `validators.ts`. It then calls `analyzeUrl()` and routes to the result page with the serialized V1 `AnalysisReport`. Provides navigation to Model Benchmarks and the Threat Encyclopedia.

### `ResultScreen.tsx`
Deserializes the V1 report, then runs `extractFeatures()`, `predictUrlMl()`, and `computeHybridVerdict()` locally. Renders a single `RiskCard` with the level, risk score, and color from `computeDisplayRisk()`. When the model raised the result, the line "Raised to High by the on-device model." appears under the card. Suppression context, brand impersonation, path analysis, and structural heuristic findings follow, then the Model Analysis section. The action bar provides:
- **Model Benchmarks** and **Threat Encyclopedia** navigation.
- **Copy Report**: copies a plain-text report to the clipboard containing the URL, risk level, risk score, the raised note when it applies, the triggered signals, and the Model Analysis (labelled experimental): model score, verdict note, and the top 5 factors with value, points, and direction.

### `ModelAnalysisSection.tsx`
The "Model Analysis" section, labelled experimental and styled like the heuristic findings. Its data comes from `modelAnalysis.ts`.
- **Header.** The model score out of 100 (the forest output times 100, rounded down; not a probability of phishing) and one line saying whether the model raised the verdict. At 50 or above without an upgrade, it says the rule-based verdict applies because the model only upgrades Moderate results at 70 or above.
- **Factors.** The top 5, each with a plain-language name, this URL's value, its contribution in points, and whether it raises or lowers risk. Points do not add up to the score, because the other features and the forest's starting value are not listed.
- **Explanations.** Tapping a factor shows what it measures, from `src/data/modelFeatureInfo.ts`. That text makes no safe-or-dangerous claim, since the direction depends on the URL and comes only from the model's contribution.

### `BenchmarksScreen.tsx`
Offline benchmark display, read entirely from bundled JSON:
- **Engine comparison** table for V1 Primary, V1 Sensitive, and the RF baseline, with a toggle for **feature ablation** (lexical 10, derived 10, combined 20).
- **2x2 confusion matrices** for V1 Primary and the RF baseline, plus the hybrid arbitration status pill.
- **Top-10 feature importances** as a bar list.
- **Mutation robustness** breakdown across 5 mutation families, showing for V1 and RF the post-mutation detection rate, the percentage-point change, and that engine's own original rate.

### `ThreatInfoScreen.tsx`
The Threat Encyclopedia: collapsible rows grouped by category, with auto-scroll to the focused threat when opened from an info button (`ScrollView` ref + `measureLayout`), and a score badge on each row. Brand impersonation info buttons open the screen without focusing an entry, because their signal IDs do not match the encyclopedia IDs.

### `RiskCard.tsx`, `BreakdownItem.tsx`, `BrandImpersonationCard.tsx`, `PathAnalysisCard.tsx`
V1 presentation components: score dial with risk level and confidence badge; a single triggered heuristic with tier badge and an info button; and the brand impersonation and path/query finding lists, each linking into the encyclopedia.

---

## Developer Commands & CLI Scripts

| Command | Purpose |
|---|---|
| `npm test` | Runs the 115 unit tests (`node --import tsx --test tests/*.test.ts`) covering V1 engines and the V2 extractor, ML engine, and model analysis text |
| `npx tsc --noEmit` | Type check |
| `python -m unittest tests.test_feature_parity.FeatureParity.test_fixtures` | Checks the Python feature extractor against the fixtures (needs the packages in `ml/requirements.txt`) |
| `npx tsx scripts/extract_batch.ts <input.txt\|csv> <output.json>` | Offline batch feature extraction. Output: `[{ url, features: number[20] }]` |
| `npx tsx scripts/eval_v1.ts <input.csv> [output.json]` | Offline evaluation of the V1 engine over a CSV with a `url` column (and optional `label`). Default output: `experiments/v1_test_predictions.json` |
| `npx tsx scripts/generate_fixture.ts` | Regenerates the deterministic edge-case fixture at `tests/fixtures/fixture.json` |

All scripts run offline. Large datasets and generated outputs should be kept outside the repository.

---

## Constants & Configuration

- `src/constants/brands.ts`: `TRUSTED_DOMAINS` record mapping official domains to brand names (46 entries), plus `BRAND_NAMES`, a flat array of root tokens. Used by brand impersonation, suppression, path analysis, and the V2 feature extractor.
- `src/constants/authKeywords.ts`: high-risk authentication bait keywords (`secure`, `verify`, `login`, `signin`, `update`, `auth`, `account`, `support`, `billing`, `password`, `confirm`, and others).
- `src/constants/charSubstitutions.ts`: homoglyph map (`0->o`, `1->l`, `3->e`, `@->a`, `$->s`, `5->s`, `4->a`, `7->t`, `8->b`, `9->g`, `vv->w`, `rn->m`). Detection substitutes one character at a time, so the two-character entries have no effect.
- `src/constants/shorteners.ts`: known URL shortener domains (`bit.ly`, `tinyurl.com`, `t.co`, `ow.ly`, `goo.gl`, etc.).
- `src/constants/suspiciousTlds.ts`: abuse-heavy TLDs (`.xyz`, `.top`, `.click`, `.gq`, `.ml`, `.tk`, `.icu`, `.cam`, `.monster`, `.buzz`, `.club`, `.work`, `.am`).

---

## Types & Utilities

### `src/types/engine.ts`
```typescript
type SeverityTier = 'critical' | 'strong' | 'moderate' | 'weak';

interface HeuristicResult {
  id: string;
  triggered: boolean;
  baseScore: number;
  severityTier: SeverityTier;
  label: string;
  explanation: string;
}

// V2 (appended): ordered feature names, and the feature vector type
const FEATURE_NAMES = [/* 20 names */] as const;
type FeatureVector = Record<FeatureName, number>;
```
V1 types are frozen; V2 types are append-only. The V1 detection engines emit `HeuristicResult` objects, keeping the pipeline type-safe and UI rendering uniform.

### `src/utils/`
- `parser.ts`: wraps the native `URL` API and splits the hostname into `subdomains[]`, `rootDomain`, and `tld`. Multi-part public suffixes (e.g. `co.uk`) are not recognized.
- `normalizer.ts`: prepends `https://` when no protocol is detected, trims whitespace.
- `validators.ts`: `URL` constructor in a try/catch to reject unparseable input.
- `levenshtein.ts`: bounded dynamic-programming edit distance used for typosquatting detection and by the feature extractor.

---

## Scoring System

### Design Principle
> **V1 scores are weighted heuristic suspicion indicators, not probabilities of maliciousness.**

A score of 60 means the URL exhibits indicator patterns that collectively score 60 on a suspicion-weighted scale, not a 60% chance of phishing. The displayed number is likewise a risk score. The model's output, the mean leaf value across the forest's trees, decides the Moderate-to-High upgrade and is shown separately as the experimental model score out of 100. It has not been checked for calibration, so it is not a probability either.

### Two Independent V1 Axes

**Axis 1 — Risk Score (0–100).** Additive accumulation of triggered signal base scores, modulated by suppression.

**Axis 2 — Confidence (Low/Moderate/High).** Accumulated from signal severity tiers. Measures how well-corroborated the assessment is.

### Why Severity Floors for Critical Signals Only?
A one-character typosquat of Google (`gooogle.com`) has a base score of +40 and would land in Moderate without a floor. The floor raises it to Critical. By contrast, many hyphens in a domain (+20, Strong tier) are suspicious but have legitimate uses, so no floor is applied.

---

## Threat Encyclopedia

Located in `src/data/threatDatabase.ts`. Contains 25+ entries covering 8 attack categories:

| Category | Threats Covered |
|---|---|
| Protocol Analysis | HTTP, Uncommon Port |
| Structural Analysis | Raw IP, @ Symbol, Subdomain Depth, Domain Length, Suspicious TLD, URL Shortener |
| Lexical Analysis | Excessive Hyphens, Auth Bait Keywords, Fragment Abuse |
| Brand Impersonation | Exact Keyword, Character Substitution, Typosquatting, Subdomain Confusion, Auth+Brand Correlation |
| Entropy Analysis | Machine-Generated Pattern, Digit Density, Vowel Ratio, Alphanumeric Clusters |
| Redirect Analysis | Open Redirect Abuse, Encoded Redirect |
| Encoding & Obfuscation | Excessive URL Encoding |
| Payload Indicators | Suspicious File Extension, Deep Path |

Each entry contains an overview, a technical mechanism, how attackers use it, a concrete example, and a defense note. Some entries describe threats the engine does not currently detect: Uncommon Port, Fragment Abuse, Exact Keyword, Auth+Brand Correlation, and Encoded Redirect.

---

## Running the App

### Prerequisites
- Node.js 20.19.4+
- **Expo SDK 54.** This project targets SDK 54 (`expo ~54.0`).
- Expo Go on your device. **On Android, the Play Store build of Expo Go may be a newer SDK that cannot open SDK 54 projects. Install the SDK 54 Expo Go client** (from the Expo Go releases/versions page) instead of the latest Play Store version. On iOS, use an Expo Go version that supports SDK 54, or an iOS simulator.

### Install & Run
```bash
git clone https://github.com/jaykrtech/salvatore-url-analyzer
cd salvatore-url-analyzer
npm install
npx expo start
```

Scan the QR code with Expo Go (Android) or the Camera app (iOS).

### Web Preview
```bash
npx expo start --web
```

### Run the tests
```bash
npm test
```

---

## Test Cases

Expected V1 classifications (the hybrid verdict matches V1 for Critical, High, and Low results; a Moderate result becomes High when the ML probability is 0.7 or above):

| URL | Expected V1 Risk | Primary Trigger |
|---|---|---|
| `https://gooogle.com/account/verify` | Critical (76+) | Typosquatting, 1 char from google.com |
| `https://paypal.com.login-update.xyz` | Critical (76+) | Subdomain trust confusion |
| `http://185.220.101.45/login` | Critical | Raw IP address |
| `https://google.com@evil.xyz` | Critical | @ symbol credential trap |
| `https://paypa1.xyz/account/verify` | Critical | Character substitution |
| `https://malicious.net/login?next=https://paypal.com` | Critical | Open redirect to trusted brand |
| `https://bit.ly/3xK8abc` | Low | URL shortener |
| `https://this-is-a-very-long-domain-with-many-hyphens.com` | Moderate | Structural anomalies only |
| `https://accounts.google.com/signin/v2/challenge` | Low | Suppressed, trusted root |
| `https://github.com/login` | Low | No signals, trusted root |

---

## Architecture Decision Records

### Why No Network Calls?
Speed, privacy, and offline reliability. A network-dependent scanner adds latency, requires connectivity, and sends user URLs to third parties. Static analysis is instant and private. Runtime code and tests make no network, DNS, or WHOIS calls.

### Why a Flat-JSON Random Forest Alongside Heuristics?
Heuristics alone are fully explainable but rigid: fixed weights cannot capture interactions between features, and each rule can be evaded individually. A learned model captures those interactions but is opaque and, on its own, can be pushed across its decision boundary by adversarial URL mutations. SALVATORE pairs the two:

- **Interpretable V1 core.** V1 scores come from named signals with reasons, plus fixed rules (correlation boost, severity floor, trust dampening).
- **Pure-TypeScript, flat-array forest.** Trees are stored as parallel numeric arrays and traversed with a simple loop. Inference needs no native C++ runtime or TFLite/ONNX binary, which keeps the app compatible with Expo Go and avoids binary bloat. The model file is kept under 150,000 bytes.
- **Explainable ML.** Saabas path contributions attribute each prediction to specific features, so the model is also inspectable: the UI lists its top 5 factors with the points and direction of each.
- **ML can only raise a verdict.** It cannot change V1 Critical, High, or Low, and it cannot lower Moderate. A URL mutation that fools the forest therefore cannot reduce the verdict V1 has given.

### Why Expo / React Native?
Cross-platform (iOS, Android, Web) from a single codebase. Expo manages native modules and build tooling, and TypeScript throughout enables strict typing of both analysis tracks.

---

## Credits & Data Sources

The training pipeline, evaluation scripts, and trained model in `ml/` were developed by **jatin**.

Datasets used (see `ml/data/README.md` for pinned versions and checksums):

- [PhiUSIIL Phishing URL Dataset](https://archive.ics.uci.edu/dataset/967/phiusil%2Bphishing%2Burl%2Bdataset), UCI Machine Learning Repository.
- [PhreshPhish](https://huggingface.co/datasets/phreshphish/phreshphish) by Dalton, Gowda, Rao, Pargi, Hadj Khodabakhshi, Rombs, Jou, and Marwah (2025), licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
- Historical benign and PhishTank URL lists, PhishFusion, and a PhishTank-sourced corpus, from the pinned mirrors listed in that file.

---

*Built with Expo SDK 54 · TypeScript · React Native · Expo Router*
