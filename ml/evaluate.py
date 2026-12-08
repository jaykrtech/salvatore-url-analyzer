"""Evaluate the deployed forest and frozen V1 offline. Run python -m ml.evaluate."""
import csv
import hashlib
import json
import random
import re
from collections import defaultdict
from urllib.parse import urlsplit, urlunsplit

import joblib
import numpy as np
from sklearn.metrics import average_precision_score, confusion_matrix, f1_score, precision_score, roc_auc_score

from ml.features import ROOT, NAMES
from ml.reference import run_ts
from ml.train import ML, DATA, MODELS, matrix, rows, export

WORK = DATA / 'eval'


def save(path, value):
    path.write_text(json.dumps(value, indent=2, allow_nan=False) + '\n')


def app_scores(urls, model_path=None):
    save(WORK/'app_input.json', urls)
    run_ts('ml/reference_predict.ts', model_path or ML/'rf_model.json', WORK/'app_input.json', WORK/'app_output.json')
    scores, latency = np.array(json.loads((WORK/'app_output.json').read_text())).T
    return scores, float(np.median(latency))


def v1(name, path, urls, y):
    output = WORK/f'{name}_v1.json'
    run_ts('scripts/eval_v1.ts', path, output)
    records = json.loads(output.read_text())
    assert [r['url'] for r in records] == urls
    assert [r['label'] for r in records] == list(y)
    assert all('error' not in r for r in records)
    return np.array([r['totalScore'] for r in records]), float(np.median([r['latency_ms'] for r in records]))


def metrics(y, scores, threshold, latency):
    pred = scores >= threshold
    tn, fp, fn, tp = map(int, confusion_matrix(y, pred, labels=[0, 1]).ravel())
    return dict(accuracy=float(np.mean(y == pred)), precision=float(precision_score(y, pred, zero_division=0)),
                recall=tp/(tp+fn), f1=float(f1_score(y, pred)), fpr=fp/(fp+tn) if fp+tn else None, fnr=fn/(fn+tp),
                roc_auc=float(roc_auc_score(y, scores)) if len(set(y)) == 2 else None, pr_auc=float(average_precision_score(y, scores)),
                confusion_matrix=dict(tn=tn, fp=fp, fn=fn, tp=tp), median_latency_ms=latency)


def transformed(url, family):
    # Fixed transformations for offline benchmarking. No scoring-dependent search.
    u = urlsplit(url)
    if family in ('Homoglyph Substitution', 'Hyphen Insertion', 'Subdomain Brand Prepend'):
        host = u.hostname
        if not host or not re.fullmatch(r'[a-z0-9.-]+', host) or re.fullmatch(r'[\d.]+', host):
            return None
        labels = host.split('.')
        if len(labels) < 2 or not labels[-2]:
            return None
        label = labels[-2]
        if family == 'Homoglyph Substitution':
            label = re.sub('[aeo]', lambda m: {'a':'а', 'e':'е', 'o':'о'}[m[0]], label, count=1)
        elif family == 'Hyphen Insertion':
            if len(label) < 2:
                return None
            label = label[:1] + '-' + label[1:]
        else:
            labels.insert(0, 'paypal')
        labels[-2] = label
        if '.'.join(labels) == host:
            return None
        userinfo, sep, authority = u.netloc.rpartition('@')
        _, colon, port = authority.partition(':')
        return urlunsplit(u._replace(netloc=userinfo + sep + '.'.join(labels) + colon + port))
    if family == 'Path Auth Expansion':
        return urlunsplit(u._replace(path=u.path.rstrip('/') + '/account/verify'))
    path = re.sub(r'[a-zA-Z0-9]', lambda m: '%' + format(ord(m[0]), '02X'), u.path, count=1)
    return urlunsplit(u._replace(path=path)) if path != u.path else None


def robustness(urls, y, base_rf, base_v1, model_path=None):
    families, scenarios = [], {}
    for name in ('Homoglyph Substitution', 'Hyphen Insertion', 'Subdomain Brand Prepend',
                 'Path Auth Expansion', 'Percent-Encoding Obfuscation'):
        indices, variants = [], []
        for label in (0, 1):
            order = list(map(int, np.flatnonzero(y == label)))
            random.Random(42).shuffle(order)
            count = 0
            for i in order:
                variant = transformed(urls[i], name)
                if variant and variant != urls[i]:
                    indices.append(i)
                    variants.append(variant)
                    count += 1
                    if count == 500:
                        break
        labels = y[indices]
        with (WORK/'variants.csv').open('w', newline='') as f:
            writer = csv.writer(f)
            writer.writerow(['url','label'])
            writer.writerows(zip(variants, labels))
        vs, timing = v1('mutation', WORK/'variants.csv', variants, labels)
        rs, rt = app_scores(variants, model_path)
        vm, rm = metrics(labels, vs, 51, timing), metrics(labels, rs, .5, rt)
        positives = np.array(indices)[labels == 1]
        orig_v = float(np.mean(base_v1[positives] >= 51))
        orig_r = float(np.mean(base_rf[positives] >= .5))
        families.append(dict(family=name, original_detection_rate=orig_v, v1_original_detection_rate=orig_v,
                             rf_original_detection_rate=orig_r, v1_mutated_rate=vm['recall'], rf_mutated_rate=rm['recall'],
                             v1_degradation_pp=100*(orig_v-vm['recall']), rf_degradation_pp=100*(orig_r-rm['recall'])))
        scenarios[name] = dict(description='Fixed offline transformation, labels inherited from source URLs',
                               n_samples=len(labels), n_phishing=len(positives), accuracy=rm['accuracy'],
                               recall=rm['recall'], false_positive_rate=rm['fpr'], v1=vm, rf=rm)
    # Independent benign-only convenience sample from this checkout's package metadata.
    funding = set()
    for package in json.loads((ROOT/'package-lock.json').read_text())['packages'].values():
        records = package.get('funding', [])
        for record in records if isinstance(records, list) else [records]:
            link = record.get('url', '') if isinstance(record, dict) else record
            if isinstance(link, str) and link.startswith(('https://github.com/sponsors/', 'https://opencollective.com/')):
                funding.add(link)
    if funding:
        probs, _ = app_scores(sorted(funding), model_path)
        alerts = int(sum(probs >= .5))
        scenarios['package_funding_links'] = dict(
            description='Unique GitHub Sponsors and Open Collective funding links in package-lock.json, assumed benign',
            n_samples=len(probs), false_positives=alerts, accuracy=1-alerts/len(probs),
            recall=None, false_positive_rate=alerts/len(probs))
    fixture = json.loads((ROOT/'tests/fixtures/fixture.json').read_text())
    cases = [(r['category'], r['url']) for r in fixture] + [('malformed', '')]
    fp, _ = app_scores([url for _, url in cases], model_path)
    for cat in sorted(set(c for c, _ in cases)):
        scores = [float(p) for (c, _), p in zip(cases, fp) if c == cat]
        scenarios[cat] = dict(description='Unlabeled parser fixture', n_samples=len(scores), accuracy=None,
                              recall=None, false_positive_rate=None, min_probability=min(scores), max_probability=max(scores))
    return dict(version=1, model='rf_model.json', families=families, scenarios=scenarios,
                invariants=dict(no_nan_or_infinity=True, max_input_length_tested=max(len(u) for _, u in cases)))


def main(output=ML, models=MODELS, splits=DATA/'splits', composition=None):
    WORK.mkdir(parents=True, exist_ok=True)
    model = joblib.load(models/'rf_baseline.joblib')
    assert export(model) == (output/'rf_model.json').read_bytes()
    uv, yv = rows('val', splits)
    vp, _ = app_scores(uv, output/'rf_model.json')
    vs, _ = v1('val', splits/'val.csv', uv, yv)
    primary = vs >= 51
    hybrid = primary | ((vs >= 26) & (vs <= 50) & (vp >= .7))
    base_f1, trial_f1 = map(float, (f1_score(yv, primary), f1_score(yv, hybrid)))
    base_fpr, trial_fpr = map(float, (primary[yv == 0].mean(), hybrid[yv == 0].mean()))
    arbitration = dict(val_f1_v1=base_f1, val_f1_hybrid=trial_f1, val_fpr_v1=base_fpr, val_fpr_hybrid=trial_fpr,
                       enable_arbitration=trial_f1 > base_f1 and trial_fpr <= base_fpr)
    urls, y = rows('test', splits)
    rf, latency = app_scores(urls, output/'rf_model.json')
    sklearn_p = model.predict_proba(matrix(urls))[:, 1]
    diff = float(np.max(np.abs(sklearn_p-rf)))
    assert diff <= 1e-12 and np.array_equal(sklearn_p >= .5, rf >= .5), diff
    scores, time_v1 = v1('test', splits/'test.csv', urls, y)
    rm = metrics(y, rf, .5, latency)
    split_n = len(rows('train', splits)[0])
    out = dict(version=1, model='rf_model.json', threshold=.5, **rm, rf_baseline=rm,
               dataset=dict(n_train=split_n, n_test=len(y), phishing_ratio=float(y.mean())),
               dataset_summary=dict(total=split_n+len(yv)+len(y), train=split_n, val=len(yv), test=len(y),
                                    benign_test=int(sum(y==0)), phishing_test=int(sum(y==1))),
               v1_primary=metrics(y, scores, 51, time_v1), v1_sensitive=metrics(y, scores, 26, time_v1),
               model_size_bytes=(output/'rf_model.json').stat().st_size, python_ts_parity_max_abs_diff=diff,
               hybrid_validation=arbitration, selection=json.loads((models/'selection.json').read_text()),
               max_leaf_nodes=model.max_leaf_nodes, ablation=dict(combined_20=rm))
    selected = max((c for c in out['selection'] if c['bytes'] < 150000),
                   key=lambda c: c['selection_score'])
    out['training_composition'] = composition or dict(original_rows=split_n, path_variants=selected['augmented_rows'],
                                       external_originals=selected['external_original_rows'],
                                       external_scheme_variants=selected['external_scheme_variants'],
                                       external_weight_fraction=selected['external_weight'],
                                       fusion_rows=selected['fusion_rows'], fusion_weight_fraction=selected['fusion_weight'], modern_originals=selected['modern_rows'],
                                       modern_weight_fraction=selected['modern_weight'])
    for name, offset in [('lexical_10', 0), ('derived_10', 10)]:
        ab = json.loads(export(joblib.load(models/f'{name}.joblib')))
        for t in ab['trees']:
            t['feature'] = [i + offset if i >= 0 else i for i in t['feature']]
        save(WORK/'ablation.json', ab)
        p, rt = app_scores(urls, WORK/'ablation.json')
        out['ablation'][name] = metrics(y, p, .5, rt)
    out['feature_importances'] = sorted([dict(name=n, importance=float(w)) for n, w in zip(NAMES, model.feature_importances_)],
                                         key=lambda item: -item['importance'])
    # Report the common benign path-length shortcut directly on the labeled holdout.
    paths = np.array([len(urlsplit(u).path.strip('/')) > 0 for u in urls])
    out['path_slices'] = {}
    for key, mask in [('non_root_path', paths), ('root_path', ~paths)]:
        out['path_slices'][key] = dict(n_benign=int(sum(mask & (y==0))), n_phishing=int(sum(mask & (y==1))),
                                       fp=int(sum(mask & (y==0) & (rf>=.5))), fn=int(sum(mask & (y==1) & (rf<.5))))
    robust = robustness(urls, y, rf, scores, output/'rf_model.json')
    groups = defaultdict(list)
    for i in np.flatnonzero((rf >= .5) != (scores >= 51)):
        err = ('rf' if (rf[i] >= .5) != y[i] else 'v1') + ('_fn' if y[i] else '_fp')
        groups[err].append(i)
    with (output/'disagreement_cases.csv').open('w', newline='') as f:
        w = csv.writer(f)
        w.writerow(['url','label','v1_score','v1_primary','rf_probability','rf_prediction','error'])
        for err, indices in sorted(groups.items()):
            ranked = sorted(indices, key=lambda i: -abs(rf[i]-.5) if err.startswith('rf') else -abs(scores[i]-50.5))
            for i in ranked[:50]:
                w.writerow([urls[i], y[i], scores[i], int(scores[i]>=51), rf[i], int(rf[i]>=.5), err])
    for report, filename in [(out, 'metrics.json'), (robust, 'robustness_metrics.json')]:
        report['model_sha256'] = hashlib.sha256((output/'rf_model.json').read_bytes()).hexdigest()
        save(output/filename, report)


if __name__ == '__main__':
    main()
