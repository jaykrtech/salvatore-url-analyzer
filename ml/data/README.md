# Salvatore V2 dataset

Source file `PhiUSIIL_Phishing_URL_Dataset.csv` was supplied on 8 December 2026. Its original download date is unknown.

[UCI PhiUSIIL Phishing URL Dataset](https://archive.ics.uci.edu/dataset/967/phiusil%2Bphishing%2Burl%2Bdataset)

Original SHA-256 `a236549cd369cd80bd478ff8e1779cbf44c58d5c3f79f7a51a1adbed7d06d1c6`

Input rows 235,795. Removed 427 repeated normalized URLs. Retained 235,368 rows. No blank or invalid web URLs, invalid labels, or conflicting labels were found.

The split CSVs contain only `url,label`. Salvatore uses `1 = phishing` and `0 = legitimate`, so the original UCI labels were inverted. The supplied raw UCI CSV is stored locally under `ml/data/raw/` and ignored by Git. URL normalization follows the TypeScript contract in the supplied repository ZIP.

The target split is 70/15/15. Split selection uses deterministic GroupShuffleSplit candidates, scored for row counts and class balance. Group keys use the registrable domain from the bundled public suffix list in tldextract. A canonical hostname is used when there is no registrable domain. The three split files were checked for unique URLs, zero domain overlap and class proportions within one percentage point of the full cleaned dataset.

| Split | Rows | Legitimate | Phishing | Phishing share | Domain groups | SHA-256 |
|---|---:|---:|---:|---:|---:|---|
| train | 165,278 | 94,475 | 70,803 | 42.84% | 122,855 | `583e0dcd3a266c8431e333b1b9300a29ce37c7c22d53951fcaea7141eec762f3` |
| val | 34,698 | 20,147 | 14,551 | 41.94% | 26,327 | `746d53750af3d92d60df1c1e54b3b1686b56fa777a31e4759419ab79e16c0c16` |
| test | 35,392 | 20,228 | 15,164 | 42.85% | 26,327 | `f24ef90ce40f5d2181d04370f52840d8209528d9b8607ed969fe95b66e86d4e7` |

## Reproduce

The preparation script was run with Node.js 24, Python 3.12, scikit-learn 1.8.0 and tldextract 5.4.0. No dataset URLs are visited.

```sh
python -m pip install scikit-learn==1.8.0 tldextract==5.4.0
python ml/data/prepare_dataset.py /path/to/PhiUSIIL_Phishing_URL_Dataset.csv
```

## Training and evaluation

From the repository root, use Python 3.12 and Node. Install the Python packages in a virtual environment with `python -m pip install -r ml/requirements.txt`. The reference runner uses the app's installed tsx package or a local installation made with `npm install --prefix ml --no-save --package-lock=false tsx@4.23.15`.

Run `python -m ml.train` followed by `python -m ml.evaluate`. For a single Python prediction use `python -m ml.predict https://example.org`. The four integration files are in `ml/`. The export uses the app's leaf marker of −2 and stores positive-class probabilities at every node for the app's feature contributions. The parity test compares every feature on 40 fixtures and a fixed 200-URL training sample before fitting. Evaluation also compares every held-out app probability against the Python model.

All 94,475 legitimate training URLs are HTTPS www homepages. All 20,228 legitimate test URLs have root paths. In an initial run without augmentation, appending an account path caused 500 of 500 sampled legitimate test domains to be flagged. Consequently the final training run augments a deterministic sample of training-only root URLs from both classes with ordinary paths and queries, including the bare-host form of www domains. The bare-host variant was added after an intermediate model flagged all 26 package funding links. This convenience sample also informed development. These variants inherit the source label as a modeling assumption. The validation challenge uses distinct path templates and validation-only domains. Model selection maximizes the mean of original and challenge validation F1 subject to an uncompressed size under 150,000 bytes. The extra rows are recorded in the model selection results, while dataset counts describe original labeled rows. The same test split was reused after inspecting the initial stress test.

Both engines evaluate the same fixed mutations offline. A change of hostname or path can change a URL's actual destination. Mutation statistics therefore measure behavior under inherited labels. Rows without ground-truth labels or a negative class have null values for undefined rates. The percentage-point change in detection for each engine is relative to that engine's own original recall. The app's shared original-rate column displays the V1 rate. V1 latency measures analysis time, RF latency measures inference after feature extraction, both on the local Node runtime.

For integration, the model belongs at `src/data/rf_model.json` and the two reports at `src/data/benchmarks/`. The CSV is for error review. Existing default-model unit tests contain probabilities and an arbitration decision hard-coded for the placeholder artifacts.
