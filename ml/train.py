"""Run from the repository root with python -m ml.train."""
import csv
import json
import subprocess
import sys
import random
from urllib.parse import urlsplit, urlunsplit

import joblib
import numpy as np
import tldextract
from ada_url import URL
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import f1_score

from ml.external_data import partitions
from ml.fusion_data import domains, fusion_partitions, modern_partitions
from ml.features import ROOT, NAMES, extract_features, normalize

ML = ROOT / 'ml'
DATA = ML / 'data'
MODELS = ML / 'models'
PARAMS = dict(n_estimators=100, max_depth=14, min_samples_leaf=2, random_state=42, n_jobs=1)


def rows(split, directory=DATA/'splits'):
    with (directory / f'{split}.csv').open(newline='') as f:
        records = list(csv.DictReader(f))
    return [r['url'] for r in records], np.array([int(r['label']) for r in records])


def audit(splits):
    extract = tldextract.TLDExtract(suffix_list_urls=None, cache_dir=None)
    seen_urls, seen_groups = set(), set()
    share = np.concatenate([y for _, y in splits.values()]).mean()
    for urls, y in splits.values():
        groups = set()
        assert set(y) == {0, 1} and abs(y.mean() - share) < .01
        for url in urls:
            s = normalize(url)
            assert s not in seen_urls, 'Duplicate normalized URL'
            seen_urls.add(s)
            host = URL(s).hostname.lower().rstrip('.')
            groups.add(extract(host).top_domain_under_public_suffix or host)
        assert not groups.intersection(seen_groups), 'Registrable domain overlap'
        seen_groups.update(groups)


def matrix(urls):
    return np.array([extract_features(u) for u in urls], dtype=float)


def export(model):
    trees = []
    for est in model.estimators_:
        t = est.tree_
        counts = t.value[:, 0]
        p = counts[:, 1] / counts.sum(axis=1)
        def compact(x):
            return int(x) if float(x).is_integer() else float(x)
        trees.append(dict(feature=t.feature.tolist(), threshold=list(map(compact, t.threshold)),
                          value=list(map(compact, p)), left=t.children_left.tolist(), right=t.children_right.tolist()))
    obj = dict(version=1, model_version=getattr(model, 'salvatore_version', 'salvatore-multisource-v5'), classes=[0, 1], n_features=20,
               feature_names=NAMES, n_estimators=len(trees), n_trees=len(trees), trees=trees)
    return json.dumps(obj, separators=(',', ':'), allow_nan=False).encode()


def path_variants(urls, labels, seed, paths):
    """Sample root URLs within each split and give both classes identical path choices."""
    rng = random.Random(seed)
    extra_urls, extra_y = [], []
    for label in (0, 1):
        roots = [i for i in np.flatnonzero(labels == label) if urlsplit(urls[i]).path in ('', '/')]
        for i in rng.sample(roots, len(roots) // 2):
            u = urlsplit(urls[i])
            path, _, query = rng.choice(paths).partition('?')
            # The corpus also formats every benign host with www. Model both
            # display forms so an ordinary bare hostname can carry a path.
            authority = u.netloc.removeprefix('www.') if rng.random() < .5 else u.netloc
            extra_urls.append(urlunsplit(u._replace(netloc=authority, path=path, query=query, fragment='')))
            extra_y.append(label)
    return matrix(extra_urls), np.array(extra_y)


def main():
    subprocess.run([sys.executable, ROOT / 'tests/test_feature_parity.py'], check=True)
    splits = {s: rows(s) for s in ('train', 'val', 'test')}
    audit(splits)
    x, y = matrix(splits['train'][0]), splits['train'][1]
    xv, yv = matrix(splits['val'][0]), splits['val'][1]
    extra, extra_labels = path_variants(splits['train'][0], y, 42, [
        '/news', '/about/team', '/account/settings', '/help/signin', '/support/login',
        '/shop/products/item-42', '/search?q=guide', '/docs/getting-started?lang=en',
        '/articles/2024/10/community-events', '/account/confirm?next=home'])
    x = np.concatenate([x, extra])
    y = np.concatenate([y, extra_labels])
    challenge, challenge_y = path_variants(splits['val'][0], yv, 43, [
        '/contact', '/members/profile', '/services/account/login', '/find?query=book',
        '/stories/2023/02/local-news', '/guide/installation?language=en'])
    # Reserve the external test partition until the model is frozen.
    external = partitions(splits)
    urls_external, y_external = external['train']
    ext_val_urls, ext_val_y = external['val']
    ext_val = matrix(ext_val_urls)
    # Pair historical URLs across protocols so collection-era HTTP usage is
    # less predictive. Synthetic variants are used only in training.
    reversed_scheme = [('https://' if u.lower().startswith('http://') else 'http://')
                       + u.split('://', 1)[1] for u in urls_external]
    original_count = len(y)
    x = np.concatenate([x, matrix(urls_external + reversed_scheme)])
    y = np.concatenate([y, y_external, y_external])
    fusion = fusion_partitions(domains(splits, external))
    fu, fy = fusion['train']
    fx = matrix(fu)
    fv_urls, fv_y = fusion['val']
    fv = matrix(fv_urls)
    first_fusion = len(y)
    x = np.concatenate([x, fx])
    y = np.concatenate([y, fy])
    modern, diagnostic, _ = modern_partitions(splits, external, fusion)
    modern_urls, modern_y = modern['train']
    modern_val = matrix(modern['val'][0])
    modern_val_y = modern['val'][1]
    diagnostic_x, diagnostic_y = matrix(diagnostic[0]), diagnostic[1]
    first_modern = len(y)
    x = np.concatenate([x, matrix(modern_urls)])
    y = np.concatenate([y, modern_y])
    candidates, best = [], None
    for modern_weight in (.40, .65):
        # Give each class equal total weight within the most recent training source.
        weights = np.ones(len(y))
        weights[:original_count] *= (1-modern_weight)*.50/original_count
        weights[original_count:first_fusion] *= (1-modern_weight)*.25/(first_fusion-original_count)
        weights[first_fusion:first_modern] *= (1-modern_weight)*.25/(first_modern-first_fusion)
        for cls in (0,1):
            idx = np.flatnonzero(modern_y == cls)
            weights[first_modern+idx] = modern_weight/(2*len(idx))
        weights *= len(y)
        for max_features, phishing_weight in ((4,1.), (8,1.), (8,1.3), (16,1.)):
            model = RandomForestClassifier(**PARAMS, class_weight={0:1.,1:phishing_weight},
                                           max_features=max_features, max_leaf_nodes=22).fit(x, y, sample_weight=weights)
            blob = export(model)
            def predict(features):
                return model.predict_proba(features)[:,1] >= .5
            ev, mv, dv = predict(ext_val), predict(modern_val), predict(diagnostic_x)
            f1 = float(f1_score(yv, predict(xv)))
            path_f1 = float(f1_score(challenge_y, predict(challenge)))
            ext_f1 = float(f1_score(ext_val_y, ev))
            fusion_f1 = float(f1_score(fv_y, predict(fv)))
            modern_bal = .5*(mv[modern_val_y==1].mean() + 1-mv[modern_val_y==0].mean())
            diagnostic_acc = float(np.mean(dv == diagnostic_y))
            objective = .4*diagnostic_acc + .25*modern_bal + .15*ext_f1 + .10*f1 + .05*path_f1 + .05*fusion_f1
            candidates.append(dict(validation_path_f1=path_f1, external_validation_f1=ext_f1,
                                   fusion_validation_f1=fusion_f1, modern_validation_balanced_accuracy=modern_bal,
                                   diagnostic_accuracy=diagnostic_acc, selection_score=float(objective),
                                   augmented_rows=len(extra), external_weight=(1-modern_weight)*.25,
                                   fusion_weight=(1-modern_weight)*.25, modern_weight=modern_weight,
                                   modern_rows=len(modern_y), phishing_weight=phishing_weight, fusion_rows=len(fy),
                                   external_original_rows=len(y_external), external_scheme_variants=len(y_external),
                                   max_features=max_features, max_leaf_nodes=22, bytes=len(blob), validation_f1=f1))
            if len(blob)<150000 and (best is None or objective>best[0]):
                best = objective, model, blob, weights.copy()
    if best is None:
        raise ValueError('No candidate fits the deployment size budget')
    _, model, blob, best_weights = best
    MODELS.mkdir(exist_ok=True)
    joblib.dump(model, MODELS/'rf_baseline.joblib', compress=3)
    (ML/'rf_model.json').write_bytes(blob)
    (MODELS/'selection.json').write_text(json.dumps(candidates))
    print(candidates, flush=True)
    for name, sl in [('lexical_10', slice(0, 10)), ('derived_10', slice(10, 20))]:
        ablation = RandomForestClassifier(**PARAMS, class_weight=model.class_weight, max_features=min(10, model.max_features), max_leaf_nodes=model.max_leaf_nodes).fit(x[:, sl], y, sample_weight=best_weights)
        joblib.dump(ablation, MODELS/f'{name}.joblib', compress=3)


if __name__ == '__main__':
    main()
