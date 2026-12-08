# Salvatore offline phishing warning

Use the official PhreshPhish forest in this folder. It has 100 trees and accepts the existing 20 features in app order.

| Handoff file | Destination or purpose |
|---|---|
| `rf_model.json` | Copy to `src/data/rf_model.json`. |
| `metrics.json` | Copy to `src/data/benchmarks/metrics.json`. Includes the selected warning cutoff. |
| `robustness_metrics.json` | Copy to `src/data/benchmarks/robustness_metrics.json`. |
| `disagreement_cases.csv` | Offline error review at the forest's default 0.5 classification cutoff. |

## Wire the warning

After computing the existing hybrid verdict, trigger the user-facing warning if the verdict is High or Critical **or** the forest probability is at least `metrics.warning_policy.model_warning_threshold` (0.779372227447663). Run this check for every verdict, including Low. Copying the JSON files alone loads the model. The warning requires the app code change below.

```ts
const shouldWarn =
  hybrid.riskLevel === 'High' ||
  hybrid.riskLevel === 'Critical' ||
  mlResult.probability >= metrics.warning_policy.model_warning_threshold;
```

The existing `mlResult.isMalicious` flag uses 0.5. Keep the benchmark's `threshold` field at 0.5 for the default classification metrics. For the user-facing warning, use the full-precision cutoff from `warning_policy`. Update the app tests that assume the placeholder model's outputs. Test a Low verdict with the model exactly at the cutoff and immediately below it, plus a Critical verdict with a low model score.

On the existing 10,000-URL temporal cohort (5,000 phishing, 5,000 legitimate), the strict forest alone detected 1,822 phishing URLs and flagged 60 legitimate URLs. A retrospective replay of the combined rule detected 2,002 phishing URLs and flagged 71 legitimate URLs. Validate the integrated UI on fresh data before release.

Model SHA-256: `c087563e7e8d6bbc29b232cdddf999b10cbf9c0eaf0067c4fb12935bc9928366`.

[Training source, feature parity test and complete experiment at the pinned training commit](https://github.com/jaykrtech/salvatore-url-analyzer/tree/17477ee)
