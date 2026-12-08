"""Compare three frozen app exports on an unseen PhreshPhish domain sample."""
import argparse
import csv
import hashlib
from pathlib import Path

import joblib
import numpy as np

from ml.compare import summarize
from ml.evaluate import WORK, app_scores, save
from ml.external_data import partitions
from ml.fusion_data import FILES, domains, fusion_partitions, fresh_sample, modern_partitions
from ml.train import ML, MODELS, matrix, rows


def review_thresholds(validation):
    """Choose cutoffs on validation only, requiring support in every source."""
    result = {}
    for label, name in ((0, 'safe_below'), (1, 'phishing_above')):
        result[name] = None
        # Start with broad coverage and progressively restrict the eligible scores.
        for step in range(50):
            cut = (.49 - step/100) if label == 0 else (.51 + step/100)
            acceptable = True
            for y, p in validation:
                mask = p <= cut if label == 0 else p >= cut
                n = int(mask.sum())
                if n < 50:
                    acceptable = False
                    break
                error = float(np.mean(y[mask] != label))
                z = 1.96
                upper = (error + z*z/(2*n) + z*np.sqrt(error*(1-error)/n + z*z/(4*n*n))) / (1+z*z/n)
                if upper > .05:
                    acceptable = False
                    break
            if acceptable:
                result[name] = round(cut, 2)
                break
    return result


def run(original_export, previous_export):
    original = {s: rows(s) for s in ('train', 'val', 'test')}
    external = partitions(original)
    excluded = domains(original, external)
    fusion = fusion_partitions(excluded)
    modern, diagnostic, excluded = modern_partitions(original, external, fusion)
    excluded.update(domains(modern))
    WORK.mkdir(exist_ok=True, parents=True)
    validation = [(y, app_scores(urls, ML/'rf_model.json')[0])
                  for urls, y in (original['val'], external['val'], fusion['val'], modern['val'], diagnostic)]
    cuts = review_thresholds(validation)
    urls, y, sizes = fresh_sample(excluded, 92821)
    report = dict(source='PhreshPhish test, eca603e0ecd4f698f8d4d226c088659e72681239',
                  metadata_sha256=FILES['test_url_metadata.csv.gz'], seed=92821,
                  eligible_domains=sum(sizes), sampled_domains=len(urls), samples_per_class=len(y)//2,
                  excluded_previous_audit_domains=len(diagnostic[0]),
                  eligible_domain_representatives_per_class=sizes, scores={})
    probabilities = {}
    for key,path in [('original',original_export),('previous',previous_export),('candidate',ML/'rf_model.json')]:
        p,_ = app_scores(urls,path)
        probabilities[key] = p
        report['scores'][key] = dict(sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                                     **summarize(y,p))
    reference = joblib.load(MODELS/'rf_baseline.joblib').predict_proba(matrix(urls))[:,1]
    np.testing.assert_allclose(reference, probabilities['candidate'], rtol=0, atol=1e-12)
    assert np.array_equal(reference>=.5, probabilities['candidate']>=.5)
    report['python_ts_max_abs_diff'] = float(max(abs(reference-probabilities['candidate'])))
    for key in ('original','previous','candidate'):
        mask = np.array([u.lower().startswith('https://') for u in urls]) & (y==1)
        report['scores'][key]['https_phishing_total'] = int(mask.sum())
        report['scores'][key]['https_phishing_detected'] = int((probabilities[key][mask]>=.5).sum())
    p = probabilities['candidate']
    safe = p <= cuts['safe_below'] if cuts['safe_below'] is not None else np.zeros(len(y), dtype=bool)
    alert = p >= cuts['phishing_above'] if cuts['phishing_above'] is not None else np.zeros(len(y), dtype=bool)
    decided = safe | alert
    report['optional_review_policy'] = dict(**cuts, decided=int(decided.sum()),
        reviewed=int((~decided).sum()), coverage=float(decided.mean()),
        safe_calls=int(safe.sum()), phishing_calls=int(alert.sum()),
        phishing_called_safe=int(sum(safe & (y==1))), benign_called_phishing=int(sum(alert & (y==0))),
        accuracy_on_decided=float(np.mean(alert[decided]==y[decided])) if decided.any() else None)
    with (WORK/'fresh_predictions.csv').open('w',newline='') as f:
        writer=csv.writer(f)
        writer.writerow(['url','source_label','original_probability','previous_probability','candidate_probability'])
        writer.writerows(zip(urls,y,*probabilities.values()))
    save(ML/'fresh_check.json',report)


if __name__ == '__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('original',type=Path)
    parser.add_argument('previous',type=Path)
    args=parser.parse_args()
    run(args.original,args.previous)
