"""Compare frozen exports using the app runtime and historical URL labels."""
import argparse
import csv
import hashlib
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

import joblib
import numpy as np
from ada_url import URL

from ml.evaluate import WORK, app_scores, metrics, save
from ml.external_data import FILES, SOURCE, group, partitions
from ml.train import ML, MODELS, matrix, rows


def summarize(y, p):
    scores = metrics(y, p, .5, 0)
    scores.pop('median_latency_ms')
    return scores


def main(previous):
    original = {s: rows(s) for s in ('train', 'val', 'test')}
    external = partitions(original)
    WORK.mkdir(parents=True, exist_ok=True)
    current = ML/'rf_model.json'
    report = dict(source=SOURCE, raw_sha256=dict(FILES), threshold=.5, external_split_rows={},
                  previous_sha256=hashlib.sha256(previous.read_bytes()).hexdigest(),
                  current_sha256=hashlib.sha256(current.read_bytes()).hexdigest(), checks={})
    for s, (_, labels) in external.items():
        report['external_split_rows'][s] = len(labels)
    urls, y = external['test']
    domains = np.array([group(URL(u).hostname) for u in urls])
    report['external_test_domains'] = len(set(domains))
    before, _ = app_scores(urls, previous)
    after, _ = app_scores(urls, current)
    py = joblib.load(MODELS/'rf_baseline.joblib').predict_proba(matrix(urls))[:, 1]
    np.testing.assert_allclose(after, py, atol=1e-12, rtol=0)
    report['external_test_python_ts_max_diff'] = float(max(abs(after-py)))
    report['checks']['external_test'] = dict(previous=summarize(y,before), current=summarize(y,after))
    for name, (uu, yy) in original.items():
        # The full original splits quantify train/validation gaps on the same scale.
        a, _ = app_scores(uu, previous)
        b, _ = app_scores(uu, current)
        report['checks']['original_'+name] = dict(previous=summarize(yy,a), current=summarize(yy,b))
    by_scheme = {}
    for scheme in ('http','https'):
        for label in (0,1):
            ix = [i for i,u in enumerate(urls) if urlsplit(u).scheme.lower() == scheme and y[i] == label]
            by_scheme[f'{scheme}_label_{label}'] = dict(n=len(ix), positive_rate=(
                float(np.mean(after[ix] >= .5)) if ix else None))
    report['external_test_scheme_slices'] = by_scheme
    # Paired interval resampling whole domains, since URLs on a domain are correlated.
    totals = Counter(domains)
    groups = sorted(totals)
    count = np.array([totals[g] for g in groups])
    gains = Counter()
    for g, label, p0, p1 in zip(domains, y, before, after):
        gains[g] += int((p1 >= .5) == label) - int((p0 >= .5) == label)
    gain = np.array([gains[g] for g in groups])
    draws = np.random.default_rng(319).integers(len(groups), size=(2000,len(groups)))
    delta = gain[draws].sum(axis=1) / count[draws].sum(axis=1)
    report['external_accuracy_gain_domain_bootstrap_95pct'] = np.quantile(delta,[.025,.975]).tolist()
    with (WORK/'random_check.csv').open('w', newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['url','dataset_label','old_probability','old_prediction','new_probability','new_prediction'])
        writer.writerows((u,int(label),a,int(a>=.5),b,int(b>=.5)) for u,label,a,b in zip(urls,y,before,after))
    save(ML/'generalization_check.json', report)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('previous_model', type=Path)
    main(parser.parse_args().previous_model)
