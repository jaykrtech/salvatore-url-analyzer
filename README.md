# SALVATORE
### Dual-Engine Offline URL Threat Analyzer (Deterministic Heuristics + On-Device Random Forest)

> A fully offline, privacy-first mobile application that assesses URL-based threats (phishing, typosquatting, redirect abuse, brand impersonation) using two parallel analysis tracks: a deterministic heuristic engine and a static, on-device Random Forest classifier. No network calls are made at runtime.

---

## Table of Contents

1. [What This App Is (and Is Not)](#what-this-app-is)
2. [Architecture Overview](#architecture-overview)
3. [Project Structure](#project-structure)
4. [Analysis Pipeline](#analysis-pipeline)
5. [Backend: V1 Deterministic Engines](#backend-v1-deterministic-engines)
6. [Backend: V2 On-Device ML Track](#backend-v2-on-device-ml-track)
7. [Frontend: Screens & Components](#frontend-screens--components)
8. [Developer Commands & CLI Scripts](#developer-commands--cli-scripts)
9. [Constants & Configuration](#constants--configuration)
10. [Types & Utilities](#types--utilities)
11. [Scoring System](#scoring-system)
12. [Threat Encyclopedia](#threat-encyclopedia)
13. [Running the App](#running-the-app)
14. [Test Cases](#test-cases)
15. [Architecture Decision Records](#architecture-decision-records)

---

## What This App Is

**SALVATORE is a dual-engine, offline URL threat analyzer.** Phases 0–3 of the V1.5 roadmap are complete.

| It IS | It is NOT |
|---|---|
| A deterministic heuristic analyzer (V1) with explainable, per-signal scoring | A cloud scanner |
| Paired with a static, on-device Random Forest classifier (`rf_model.json`) | A real-time blocklist or reputation lookup |
| Combined through a cascaded Moderate-tier arbitration layer | A behavioral malware sandbox |
| A privacy-preserving tool: no URL ever leaves the device | A network-dependent service |

The V1 engine extracts structural, lexical, semantic, and entropic features from a URL string and accumulates weighted suspicion indicators. The V2 track converts the same URL into a fixed 20-feature vector and evaluates it against a Random Forest stored as flat JSON arrays. A hybrid layer combines the two verdicts. Every analysis runs entirely on-device.

### Current artifact status

`src/data/rf_model.json` and `src/data/benchmarks/*.json` (`metrics.json`, `robustness_metrics.json`) currently ship as **Phase 3 schema-valid placeholder artifacts**. They exercise the full inference, arbitration, and Benchmarks UI code paths but are not the trained model or real evaluation output. They will be replaced with the trained 100-tree model and its measured metrics in Phase 4. For that reason this README intentionally omits accuracy, F1, and other performance figures. Values shown on the in-app Benchmarks screen are placeholders until Phase 4 lands.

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
|        |                             |   |   confidence, top-3 features, latency)  |
+--------+-----------------------------+   +-------------------+---------------------+
         |                                                     |
         +--------------------------+--------------------------+
                                    |
                                    v
                  +-------------------------------------+
                  | computeHybridVerdict()              |
                  | cascaded arbitration:               |
                  |  V1 Critical (>= 76) authoritative  |
                  |  V1 High (51-75)     authoritative  |
                  |  V1 Low (<= 25)      authoritative  |
                  |  V1 Moderate (26-50) -> ML arbitrates|
                  |   when arbitration is enabled       |
                  +------------------+------------------+
                                     |
                                     v
                  +-------------------------------------+
                  | ResultScreen: AnalysisReport +      |
                  | MlPrediction + HybridVerdict        |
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
|   |   +-- ResultScreen.tsx      # Dual-engine report, ML drawer, Copy Dual Report
|   |   +-- BenchmarksScreen.tsx  # Offline model benchmark display
|   |   +-- ThreatInfoScreen.tsx  # Threat Encyclopedia (collapsible, auto-scroll)
|   |
|   +-- components/
|   |   +-- RiskCard.tsx          # V1 score dial, risk level, confidence badge
|   |   +-- RiskGauge.tsx         # Gauge primitive
|   |   +-- HybridVerdictCard.tsx # Dual verdict strip + clickable V1 / ML tiles
|   |   +-- MlPredictionCard.tsx  # Collapsible ML drawer (top-3 contributions, latency)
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
|   |   +-- mlEngine.ts           # V2: RF inference, Saabas attributions, hybrid verdict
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
|   |   +-- rf_model.json         # Flat-array Random Forest (placeholder until Phase 4)
|   |   +-- benchmarks/
|   |       +-- metrics.json              # Engine metrics (placeholder until Phase 4)
|   |       +-- robustness_metrics.json   # Mutation robustness (placeholder until Phase 4)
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
+-- docs/
|   +-- FEATURE_SPEC.md           # Feature extraction specification (source of truth for parity)
|
+-- tests/                        # 104 unit tests (node:test via tsx)
|   +-- fixtures/fixture.json
|   +-- heuristics.test.ts
|   +-- brandImpersonation.test.ts
|   +-- suppression.test.ts
|   +-- scoring.test.ts
|   +-- featureExtractor.test.ts
|   +-- mlEngine.test.ts
|
+-- assets/images/                # App icons, splash screen assets
+-- app.json                      # Expo configuration
+-- tsconfig.json                 # TypeScript configuration
+-- package.json                  # Dependencies and scripts
```

---

## Analysis Pipeline

Both tracks run synchronously, in one pass, with no async calls and no network access.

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
| `brandImpersonation.ts` | Exact brand keyword, character substitution, Levenshtein typosquatting, auth keyword correlation, subdomain trust confusion |
| `entropyEngine.ts` | Machine-generated domain patterns via digit/vowel ratio and alphanumeric clustering |
| `pathAnalyzer.ts` | Auth bait in path, open redirect parameters, encoded redirect payloads, excessive URL encoding, suspicious file extensions, deep path structure, fragment abuse |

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

Five independent detection types, run in priority order:

**Type E (Subdomain Confusion)** — runs first, highest weight:
`paypal.com.evil.xyz` has "paypal.com" in a subdomain while the actual root is "evil.xyz".

**Type B (Character Substitution)**:
Deobfuscates the domain using the `charSubstitutions.ts` map (`0->o`, `1->l`, `3->e`, etc.), then checks whether the result matches a trusted brand root.

**Type C (Typosquatting)**:
Levenshtein edit distance against every trusted brand root. Edit distance 1 on domains of 5+ chars is Critical. Edit distance 2 on domains of 7+ chars is Strong.

**Type A (Exact Keyword)**:
A trusted brand root appears in the hostname but the domain is not the official one.

**Type D (Auth Keyword Correlation)**:
Runs only if a brand was already identified. Checks whether the hostname also contains auth bait keywords (login, verify, secure, etc.).

### `entropyEngine.ts` — Entropy Analysis Engine

Computes three signals from the full hostname:
- **Digit density**: `digits / totalLength > 0.30`
- **Vowel ratio**: `vowels / letters < 0.20` (only if > 5 letters)
- **Consecutive randomness**: 8+ alphanumeric chars with no clean alphabetic run

Score caps at 18 and the tier is always `moderate`; entropy alone never forces a high risk classification.

### `pathAnalyzer.ts` — Path & Query Semantic Analyzer

Tokenizes the path and query by splitting on `/ - _ = & ?`. Checks:

| Signal ID | Detection Method |
|---|---|
| `auth_bait` | 2+ auth keyword tokens from `authKeywords.ts` |
| `redirect_abuse` | Query contains redirect params (`next`, `redirect`, `url`, `return`, `goto`, `redir`) pointing to an external URL containing a trusted brand |
| `encoded_path` | 3+ percent-encoded sequences (`%XX`) in the path |
| `suspicious_file` | Path ends in `.exe`, `.scr`, `.bat`, `.ps1`, `.cmd`, `.apk` |
| `path_depth` | > 5 path segments |
| `fragment_abuse` | Fragment (`#...`) contains a known brand name |

### `suppressionEngine.ts` — False Positive Suppression

Without suppression, `accounts.google.com/login?next=/dashboard` would trigger `auth_bait`, `redirect_abuse`, and `subdomain_depth` (40+ points) and be falsely labeled high risk.

1. Checks `rootDomain.tld` against the `TRUSTED_DOMAINS` registry.
2. If matched: sets `isTrustedRoot = true` and applies a suppression multiplier (0.3–0.6).
3. Marks specific signals for individual suppression (e.g., `auth_bait` on trusted domains).
4. The scoring engine applies the multiplier to the accumulated score before classification.

### `scoringEngine.ts` — Weighted Accumulation Engine

Scores are weighted heuristic suspicion indicators, not probabilities.

```
for each triggered signal:
  effectiveRisk = baseScore x suppressionFactor
  riskAccumulator += effectiveRisk
```

**Severity risk floor.** Only `critical` tier signals set a guaranteed minimum classification (score floored at 76). Strong, moderate, and weak signals accumulate naturally.

**Confidence axis** (independent of risk):
```
critical signal -> +25    strong -> +12    moderate -> +6    weak -> +3
HIGH_CONFIDENCE_SIGNALS (@ symbol, typosquatting, etc.) -> +10 bonus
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
- **Saabas attributions.** At each step, the change in node value (`value[child] - value[parent]`) is credited to the splitting feature. Deltas are summed per feature per tree, then averaged across trees. The three features with the largest mean absolute contribution are returned as `topFeatures`, each with its signed mean contribution and the observed feature value.
- **Output.** `MlPrediction` carries `probability`, `isMalicious` (probability >= 0.5), a `confidence` level derived from distance to 0.5, `latencyMs`, and `topFeatures`.
- **Size budget.** The trained model must stay under 150 KB so it ships inside the Expo Go bundle with pure TypeScript inference.

### `computeHybridVerdict()` — Cascaded Arbitration

V1 severity classes remain authoritative at the extremes; ML only arbitrates the ambiguous middle tier.

| V1 level | Hybrid behavior |
|---|---|
| Critical (>= 76) | V1 authoritative |
| High (51–75) | V1 authoritative |
| Low (<= 25) | V1 authoritative |
| Moderate (26–50) | If arbitration is enabled: ML probability >= 0.70 -> High; <= 0.25 -> Low; otherwise Moderate |

Arbitration is gated by `hybrid_validation.enable_arbitration` in `metrics.json`, and can be overridden per call. When disabled, the hybrid verdict equals the V1 verdict. The result records whether arbitration was applied and which source decided (`v1_authoritative` or `ml_arbitrated`).

---

## Frontend: Screens & Components

### `HomeScreen.tsx`
URL input with real-time validation via `validators.ts`. On submit it calls `analyzeUrl()` and routes to the result page with the serialized V1 `AnalysisReport`. Provides navigation to Model Benchmarks and the Threat Encyclopedia.

### `ResultScreen.tsx`
Deserializes the V1 report, then runs `extractFeatures()`, `predictUrlMl()`, and `computeHybridVerdict()` locally. Renders the V1 `RiskCard`, the `HybridVerdictCard`, the collapsible `MlPredictionCard`, then suppression context, brand impersonation, path analysis, and structural heuristic findings. The action bar provides:
- **Model Benchmarks** and **Threat Encyclopedia** navigation.
- **Copy Dual Report**: copies a plain-text report to the clipboard containing the URL, hybrid verdict and source, V1 score and level, ML probability and confidence, the top 3 ML features with signed contributions, and the list of triggered V1 signals.

### `HybridVerdictCard.tsx`
A dual verdict strip: a hybrid verdict badge, a source pill (`V1 Authoritative` or `ML Arbitrated`, with the relevant confidence), and two tappable tiles. The V1 Heuristic tile shows the 0–100 score and level and scrolls to the structural findings. The ML Random Forest tile shows the probability and confidence and toggles the ML drawer.

### `MlPredictionCard.tsx`
A Reanimated collapsible drawer. The header shows the phishing probability and inference latency in milliseconds. The expanded body shows the top 3 Saabas feature contributions, each with a formatted feature name, observed value, and a signed bar (red pushes toward malicious, green toward benign).

### `BenchmarksScreen.tsx`
Offline benchmark display, read entirely from bundled JSON:
- **Engine comparison** table for V1 Primary, V1 Sensitive, and the RF baseline, with a toggle for **feature ablation** (lexical 10, derived 10, combined 20).
- **2x2 confusion matrices** for V1 Primary and the RF baseline, plus the hybrid arbitration status pill.
- **Top-10 feature importances** as a bar list.
- **Mutation robustness** breakdown across 5 mutation families, showing original detection rate and the post-mutation rate and percentage-point drop for V1 and RF.

Until Phase 4, the values shown come from placeholder artifacts (see [Current artifact status](#current-artifact-status)).

### `ThreatInfoScreen.tsx`
The Threat Encyclopedia: collapsible rows grouped by category, with auto-scroll to the focused threat when opened from an info button (`ScrollView` ref + `measureLayout`), and a score badge on each row.

### `RiskCard.tsx`, `BreakdownItem.tsx`, `BrandImpersonationCard.tsx`, `PathAnalysisCard.tsx`
V1 presentation components: score dial with risk level and confidence badge; a single triggered heuristic with tier badge and an info button; and the brand impersonation and path/query finding lists, each linking into the encyclopedia.

---

## Developer Commands & CLI Scripts

| Command | Purpose |
|---|---|
| `npm test` | Runs the 104 unit tests (`node --import tsx --test tests/*.test.ts`) covering V1 engines and the V2 extractor and ML engine |
| `npx tsc --noEmit` | Type check |
| `npx tsx scripts/extract_batch.ts <input.txt\|csv> <output.json>` | Offline batch feature extraction. Output: `[{ url, features: number[20] }]` |
| `npx tsx scripts/eval_v1.ts <input.csv> [output.json]` | Offline evaluation of the V1 engine over a CSV with a `url` column (and optional `label`). Default output: `experiments/v1_test_predictions.json` |
| `npx tsx scripts/generate_fixture.ts` | Regenerates the deterministic edge-case fixture at `tests/fixtures/fixture.json` |

All scripts run offline. Large datasets and generated outputs should be kept outside the repository.

---

## Constants & Configuration

- `src/constants/brands.ts`: `TRUSTED_DOMAINS` record mapping official root domains to brand names (60+ entries), plus `BRAND_NAMES`, a flat array of root tokens. Used by brand impersonation, suppression, path analysis, and the V2 feature extractor.
- `src/constants/authKeywords.ts`: high-risk authentication bait keywords (`secure`, `verify`, `login`, `signin`, `update`, `auth`, `account`, `support`, `billing`, `password`, `confirm`, and others).
- `src/constants/charSubstitutions.ts`: homoglyph map (`0->o`, `1->l`, `3->e`, `@->a`, `$->s`, `5->s`, `7->t`, `!->i`, `|->l`).
- `src/constants/shorteners.ts`: known URL shortener domains (`bit.ly`, `tinyurl.com`, `t.co`, `ow.ly`, `goo.gl`, etc.).
- `src/constants/suspiciousTlds.ts`: abuse-heavy TLDs (`.xyz`, `.top`, `.click`, `.gq`, `.ml`, `.tk`, `.icu`, `.cam`, `.monster`, `.buzz`, `.club`).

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
V1 types are frozen; V2 types are append-only. Every V1 engine emits `HeuristicResult[]`, keeping the pipeline type-safe and UI rendering uniform.

### `src/utils/`
- `parser.ts`: wraps the native `URL` API and splits the hostname into `subdomains[]`, `rootDomain`, and `tld`. Multi-part public suffixes (e.g. `co.uk`) are not recognized.
- `normalizer.ts`: prepends `https://` when no protocol is detected, trims whitespace.
- `validators.ts`: `URL` constructor in a try/catch to reject unparseable input.
- `levenshtein.ts`: dynamic-programming edit distance used for typosquatting detection (also used in bounded form by the feature extractor).

---

## Scoring System

### Design Principle
> **V1 scores are weighted heuristic suspicion indicators, not probabilities of maliciousness.**

A score of 60 means the URL exhibits indicator patterns that collectively score 60 on a suspicion-weighted scale, not a 60% chance of phishing. The ML probability is a separate quantity: the mean leaf value across the forest's trees, whose calibration is only meaningful once the trained model is in place.

### Two Independent V1 Axes

**Axis 1 — Risk Score (0–100).** Additive accumulation of triggered signal base scores, modulated by suppression.

**Axis 2 — Confidence (Low/Moderate/High).** Accumulated from signal severity tiers. Measures how well-corroborated the assessment is.

### Why Severity Floors for Critical Signals Only?
A one-character typosquat of Google (`gooogle.com`) has a base score of +40 and would land in Moderate without a floor. A one-character typosquat has no innocent explanation, so the floor guarantees a Critical classification. By contrast, many hyphens in a domain (+20, Strong tier) are suspicious but have legitimate uses, so no floor is applied.

---

## Threat Encyclopedia

Located in `src/data/threatDatabase.ts`. Contains 25+ entries covering 8 attack categories:

| Category | Threats Covered |
|---|---|
| Protocol Analysis | HTTP, Uncommon Port |
| Structural Analysis | Raw IP, @ Symbol, Subdomain Depth, Domain Length, Hyphens, Suspicious TLD, URL Shortener |
| Lexical Analysis | Excessive Hyphens, Auth Bait Keywords, Fragment Abuse |
| Brand Impersonation | Exact Keyword, Character Substitution, Typosquatting, Subdomain Confusion, Auth+Brand Correlation |
| Entropy Analysis | Machine-Generated Pattern |
| Redirect Analysis | Open Redirect Abuse, Encoded Redirect |
| Encoding & Obfuscation | Excessive URL Encoding |
| Payload Indicators | Suspicious File Extension, Deep Path |

Each entry contains an overview, a technical mechanism, how attackers use it, a concrete example, and a defense note.

---

## Running the App

### Prerequisites
- Node.js 18+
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

Expected V1 classifications (the hybrid verdict matches V1 for Critical, High, and Low results; Moderate results may be arbitrated by ML when arbitration is enabled):

| URL | Expected V1 Risk | Primary Trigger |
|---|---|---|
| `https://gooogle.com/account/verify` | Critical (76+) | Typosquatting, 1 char from google.com |
| `https://paypal.com.login-update.xyz` | Critical (76+) | Subdomain trust confusion |
| `http://185.220.101.45/login` | Critical | Raw IP address |
| `https://google.com@evil.xyz` | Critical | @ symbol credential trap |
| `https://paypa1.xyz/account/verify` | Critical | Character substitution |
| `https://malicious.net/login?next=https://paypal.com` | Critical | Open redirect to trusted brand |
| `https://bit.ly/3xK8abc` | Moderate | URL shortener |
| `https://this-is-a-very-long-domain-with-many-hyphens.com` | Low to Moderate | Structural anomalies only |
| `https://accounts.google.com/signin/v2/challenge` | Low | Suppressed, trusted root |
| `https://github.com/login` | Low | Suppressed, trusted root |

---

## Architecture Decision Records

### Why No Network Calls?
Speed, privacy, and offline reliability. A network-dependent scanner adds latency, requires connectivity, and sends user URLs to third parties. Static analysis is instant and private. Runtime code and tests make no network, DNS, or WHOIS calls.

### Why a Flat-JSON Random Forest Alongside Heuristics?
Heuristics alone are fully explainable but rigid: fixed weights cannot capture interactions between features, and each rule can be evaded individually. A learned model captures those interactions but is opaque and, on its own, can be pushed across its decision boundary by adversarial URL mutations. SALVATORE pairs the two:

- **Interpretable V1 core.** Every V1 risk point traces to a named signal and reason.
- **Pure-TypeScript, flat-array forest.** Trees are stored as parallel numeric arrays and traversed with a simple loop. Inference is expected to take under 2 ms per URL, with no native C++ runtime or TFLite/ONNX binary, which keeps the app compatible with Expo Go and avoids binary bloat. The model file is budgeted at under 150 KB.
- **Explainable ML.** Saabas path contributions attribute each prediction to specific features, so the ML verdict is also inspectable, showing the top 3 contributions in the UI.
- **V1 severity floors guard against evasion.** ML cannot override V1 Critical, High, or Low. It only arbitrates the Moderate tier, where V1 is least certain. An adversarial mutation that fools the forest therefore cannot downgrade a URL V1 has already classified as Critical or High.

The latency figure is a design target to be verified against the trained model in Phase 4; the shipped placeholder model is not representative.

### Why Expo / React Native?
Cross-platform (iOS, Android, Web) from a single codebase. Expo manages native modules and build tooling, and TypeScript throughout enables strict typing of both analysis tracks.

---

*Built with Expo SDK 54 · TypeScript · React Native · Expo Router*
