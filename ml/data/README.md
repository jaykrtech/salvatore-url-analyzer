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

Place the external source files listed below in `ml/data/raw/`, then run `python -m ml.train` followed by `python -m ml.evaluate`. For a single Python prediction use `python -m ml.predict https://example.org`. The four integration files are in `ml/`. The export uses the app's leaf marker of −2 and stores positive-class probabilities at every node for the app's feature contributions. The parity test compares every feature on 40 fixtures and a fixed 200-URL training sample before fitting. Evaluation also compares every held-out app probability against the Python model.

All 94,475 legitimate training URLs are HTTPS www homepages. All 20,228 legitimate test URLs have root paths. In an initial run without augmentation, appending an account path caused 500 of 500 sampled legitimate test domains to be flagged. Consequently the final training run augments a deterministic sample of training-only root URLs from both classes with ordinary paths and queries, including the bare-host form of www domains. The bare-host variant was added after an intermediate model flagged all 26 package funding links. This convenience sample also informed development. These variants inherit the source label as a modeling assumption. The validation challenge uses distinct path templates and validation-only domains. The first release selected the highest mean F1 across original and challenge validation subject to an uncompressed size under 150,000 bytes. The extra rows are recorded in the model selection results, while dataset counts describe original labeled rows. The same test split was reused after inspecting the initial stress test.

Both engines evaluate the same fixed mutations offline. A change of hostname or path can change a URL's actual destination. Mutation statistics therefore measure behavior under inherited labels. Rows without ground-truth labels or a negative class have null values for undefined rates. The percentage-point change in detection for each engine is relative to that engine's own original recall. The app's shared original-rate column displays the V1 rate. V1 latency measures analysis time, RF latency measures inference after feature extraction, both on the local Node runtime.

For integration, the model belongs at `src/data/rf_model.json` and the two reports at `src/data/benchmarks/`. The CSV is for error review. Existing default-model unit tests contain probabilities and an arbitration decision hard-coded for the placeholder artifacts.

## External generalization check and revised model

The external comparison uses archived CIC benign URLs and verified PhishTank URLs as labeled at collection time. The files were retrieved on 8 December 2026. Put both original CSVs in `ml/data/raw/`. The loader verifies the following byte hashes. [Pinned source files and label documentation](https://github.com/shreyagopal/Phishing-Website-Detection-by-Machine-Learning-Techniques/tree/3cf68511e4a85988180be1d41687c7980181221c/DataFiles)

| File | Input records | SHA-256 |
|---|---:|---|
| 1.Benign_list_big_final.csv | 35,378 | 07cd35b469ad2c1cbe8c4a56c59e76560b6253978e8e625e90286ff0f6bc18b2 |
| 2.online-valid.csv | 14,858 | 6a9cb453f9ff880c1e070ec0cbed68ca34541641de74c491100e7df830214fc9 |

The loader excludes domains found in any original split, removes duplicate normalized URLs and conflicting labels, then assigns each external registrable domain to one partition by a seeded hash. A fixed random sample balances the classes and caps URLs per domain and class at 60 for training and 10 for evaluation. This yields 11,642 training URLs, 844 validation URLs and 902 final test URLs. Each added training URL also has a protocol-swapped variant to reduce reliance on collection-era HTTP usage. Synthetic variants inherit their source labels.

The first external candidate compared three external sample weights and three tree leaf limits. Selection maximizes mean F1 across original validation, its path challenge, and external validation. Candidates must fit the size limit and keep original validation F1 within three percentage points of the prior release. The external test sample was scored only after the model was selected. Source-specific sampling and historical labels limit how well its precision and false-positive rate predict live traffic.

To repeat the paired check from a Git checkout of this branch, run the following after training. The local CSV includes each sampled URL, its source label, and both app predictions. Treat the URLs as data.

```sh
mkdir -p ml/data/eval
git show bb303a7:ml/rf_model.json > ml/data/eval/previous_model.json
python -m ml.compare ml/data/eval/previous_model.json
```

The aggregate results are in `ml/generalization_check.json`. The individual comparisons are in `ml/data/eval/random_check.csv`.

### First external candidate (bb303a7)

On the 902-URL external test, the candidate correctly classified 762 URLs versus 367 for the previous export. False alarms fell from 451 to 10, while phishing misses rose from 84 to 130. The candidate detected 85 of 192 HTTPS phishing URLs. On the original test split, phishing recall fell from 89.54% to 76.51%. The revised export is a comparison candidate pending independent evidence of sufficient phishing recall.

## PhishFusion training and independent PhreshPhish test

The first experiment in this round added PhishFusion labeled training examples. Retrieve `dataset/PhishFusion.csv` and `dataset/PhreshPhish/test_url_metadata.csv.gz` from the pinned mirror and place both files in `ml/data/raw/`. The final training run also requires the PhreshPhish metadata to reproduce the development cohort and exclude its domains. Retrieved on 8 December 2026. [Pinned metadata mirror](https://github.com/aI-area/PhishDetecting/tree/aedc3dd65fd92a187f5c174cd8a93a89588a98f6/dataset)

| File | Source rows | SHA-256 |
|---|---:|---|
| PhishFusion.csv | 105,752 | c8af8da76bb6a521fcb7515eab802fec450dd10eafdfb49593096dcc07f1de8c |
| test_url_metadata.csv.gz | 168,060 | ecc1efc3a8207f91b3953546011da5f35bc17907e7ae96ada6beb6635efa6dd7 |

Normalize and deduplicate each source, discard conflicting labels, and exclude domains shared with earlier partitions. Split PhishFusion by a stable hash of its registrable domain. Weight its two classes equally and give HTTP and HTTPS equal total weight within its phishing class. An initial validation sweep compared 16 and 22 leaves. At 22 leaves, compare two source weights and five combinations of feature count and phishing-class training weight. The validation objective gives equal weight to original F1, path-challenge F1, historical external F1, PhishFusion F1, historical external HTTPS phishing recall and historical external specificity. The original validation floor and 150,000-byte size gate still apply.

The original 5,000-domain diagnostic check used metadata from the official PhreshPhish test split. Its results are preserved in `ml/fusion_experiment.json`. The final independent check draws a second 5,000-domain cohort as described below. One randomly sampled URL represents each eligible domain, followed by random balanced class sampling. The dataset labels refer to collection time. Precision and accuracy on this balanced test need interpretation in light of the phishing prevalence in real traffic. The raw URLs and predictions stay in `ml/data/eval/fresh_predictions.csv`.

```sh
mkdir -p ml/data/eval
git show 3aa921d:ml/rf_model.json > ml/data/eval/original_model.json
git show bb303a7:ml/rf_model.json > ml/data/eval/previous_model.json
python -m ml.fresh_check ml/data/eval/original_model.json ml/data/eval/previous_model.json
```

PhreshPhish is by Thomas Dalton, Hemanth Gowda, Girish Rao, Sachin Pargi, Alireza Hadj Khodabakhshi, Joseph Rombs, Stephan Jou and Manish Marwah (2025). This analysis uses URL metadata and source labels from revision `eca603e0ecd4f698f8d4d226c088659e72681239` for anti-phishing research. [Upstream dataset](https://huggingface.co/datasets/phreshphish/phreshphish) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)

The fresh report also evaluates an optional abstention rule. Before reading the test examples, choose separate low and high score cutoffs on the original, historical external, PhishFusion and Common Crawl/PhishTank validation sources and the first diagnostic cohort. For each automatic decision type, each source must have at least 50 calls and a nominal Wilson upper bound on its error share of at most 5%. If a side never qualifies, it always goes to review. Cutoff search and domain clustering limit the statistical interpretation of that bound. The independent test reports coverage, wrong calls and errors among decided examples. The app continues to use the 0.5 binary threshold.

### Final Common Crawl and PhishTank experiment

Download `dataset/PhishTank.csv` from the same pinned mirror to `ml/data/raw/`. The file has 93,788 records, SHA-256 `b2adb3b26dc28de3a9a29f89298c736d3eaa81ddce71a1f35b014b093deb5e8d`, and was retrieved on 8 December 2026. Use its original phishing and benign labels. Exclude domains from all earlier labeled partitions and the first 5,000-domain diagnostic cohort. Assign the remaining domains to training or validation by the same 80/20 hash rule as PhishFusion. Fit on training records only.

This revision tested source weights of 40% and 65% for the new corpus and four combinations of tree feature count and phishing class weight at 22 leaves per tree. The source-weight proportions describe the sample weights before any class multiplier. Of models under 150,000 bytes, select the highest weighted validation score. Its components are 40% diagnostic-cohort accuracy, 25% new-source balanced accuracy, 15% historical external F1, 10% original validation F1 and 5% each for path-challenge and PhishFusion F1. The first cohort became development data after its results informed the change. Avoid using its score as an independent estimate for this revision.

The independent final audit samples 2,500 labeled URLs per class, one per registrable domain, with seed 92821. It excludes every domain in the first cohort and all domains from the training and validation sources and earlier benchmark partitions. Model fitting, selection and review cutoffs finish before scoring this audit. These are Salvatore-specific cohorts drawn from the published test release.

On the second cohort, accuracy was 58.22% for the original release, 67.46% for the first external candidate, and 73.60% for this export. The new export missed 984 of 2,500 phishing URLs and flagged 336 of 2,500 legitimate URLs. On the older 902-URL benchmark, accuracy decreased from 84.48% to 80.49%. Neither automatic-decision cutoff passed the validation requirements for the optional review rule. The tested error rates support using this model as one risk signal.

## Official PhreshPhish training experiment

The separate `ml/phresh_candidate/` directory contains the four integration files and `comparison.json`. The previous candidate used as the comparator is the export in the parent `ml/` directory from commit `1014d62`.

From the repository root run `python -m pip install -r ml/requirements.txt`, `python -m ml.download_phresh`, then `python -m ml.phresh_train`. Both the downloader and the training code operate on local files under `ml/data/` and `ml/models/`. The downloader uses bounded HTTP ranges on the pinned official Parquet shards and extracts the URL, label and date fields. Dataset URLs are never visited. The other data files described above are needed to reproduce the exclusions from earlier experiments.

Official training metadata retrieved 8 December 2026. All 56 shards yielded 498,255 rows. The generated CSV has SHA-256 `e1c420962845fd529d5b522091a767c079d2d91878639a2f9f64d85d7a28667f`. The test metadata is from the same pinned version and its hash is listed above. [Dalton et al., PhreshPhish data and CC BY 4.0 attribution](https://huggingface.co/datasets/phreshphish/phreshphish/tree/eca603e0ecd4f698f8d4d226c088659e72681239)

After removing domains used in earlier work, normalized duplicates and conflicting labels, a stable domain hash assigns candidate fitting and validation groups. Fit using records through July 2025, capped at 12 real URLs per domain. Validate on one real URL per sampled domain in August–September 2025. Compare nine 100-tree forests and select the highest mean of balanced accuracy at 0.5 and phishing recall at a validation false-positive ceiling of 1%, subject to the 150,000-byte limit. Freeze the forest before sampling the subsequent official test cohort, which excludes all known training-snapshot groups and prior benchmark domains. The validation and test samples have equal numbers of phishing and legitimate URLs.

The paired report shows each model at 0.5, its own validation-selected low-false-alarm threshold, and the app's actual High/Critical hybrid verdict with the model's corresponding arbitration flag. A 1% validation target does not guarantee 1% in deployment. The local `ml/data/official_phresh/paired_predictions.csv` contains source labels and both probabilities. Keyword-based path slices are descriptive and can overlap.
