"""Fit on official PhreshPhish training data, then run the frozen temporal audit."""
import csv
import gzip
import hashlib
import json
import random
import re
import subprocess
import sys
from collections import defaultdict
from urllib.parse import urlsplit

import joblib
import numpy as np
from sklearn.ensemble import RandomForestClassifier
from sklearn.metrics import balanced_accuracy_score

from ml import evaluate
from ml.external_data import RAW, partitions
from ml.features import ROOT, normalize
from ml.fusion_data import FILES, domain, domains, fresh_sample, fusion_partitions, modern_partitions
from ml.reference import run_ts
from ml.train import DATA, ML, MODELS, PARAMS, export, matrix, rows

OUT = ML/'phresh_candidate'
MODEL_DIR = MODELS/'official_phresh'
SPLITS = DATA/'official_phresh'
TRAIN_FILE = 'phresh_official_train.csv'
TEST_FILE = 'test_url_metadata.csv.gz'
CHECKSUM = 'e1c420962845fd529d5b522091a767c079d2d91878639a2f9f64d85d7a28667f'


def prior_domains():
    original = {s:rows(s) for s in ('train','val','test')}
    ext = partitions(original)
    fusion = fusion_partitions(domains(original,ext))
    modern, _, excluded = modern_partitions(original,ext,fusion)
    excluded.update(domains(modern))
    prior_test, _, _ = fresh_sample(excluded,92821)
    excluded.update(domain(u) for u in prior_test)
    return excluded


def load_groups(filename, excluded):
    path = RAW/filename
    checksum = CHECKSUM if filename==TRAIN_FILE else FILES[filename]
    if hashlib.sha256(path.read_bytes()).hexdigest() != checksum:
        raise ValueError(f'Unexpected source bytes: {filename}')
    opener = gzip.open if filename==TEST_FILE else open
    unique, conflicts = {}, set()
    with opener(path,'rt',newline='') as file:
        for row in csv.DictReader(file):
            raw = row['url'].strip()
            if not raw.lower().startswith(('https://','http://')):
                continue
            u = normalize(raw)
            try:
                d = domain(u)
            except ValueError:
                continue
            if not d or d in excluded:
                continue
            label = {'phish':1,'benign':0}[row.get('label') or row['source_label']]
            date = row.get('date') or row['collection_date']
            prev = unique.get(u)
            if prev and prev[1]!=label:
                conflicts.add(u)
            elif not prev or date<prev[2]:
                unique[u] = (d,label,date)
    groups = defaultdict(list)
    for u,(d,label,date) in unique.items():
        if u not in conflicts:
            groups[d].append((u,label,date))
    return groups


def write_split(name, records):
    with (SPLITS/f'{name}.csv').open('w',newline='') as f:
        w=csv.writer(f)
        w.writerow(['url','label'])
        w.writerows((u,y) for u,y,_ in records)
    dates = [day for _,_,day in records]
    return dict(rows=len(records), domains=len({domain(u) for u,_,_ in records}),
                benign=sum(y==0 for _,y,_ in records), phishing=sum(y==1 for _,y,_ in records),
                earliest=min(dates),latest=max(dates))


def balanced(records, limit, rng):
    bins=[[r for r in records if r[1]==y] for y in (0,1)]
    n=min(limit, *(len(b) for b in bins))
    if n<100:
        raise ValueError('Insufficient class support')
    out=rng.sample(bins[0],n)+rng.sample(bins[1],n)
    rng.shuffle(out)
    return out


def cutoff(y,p):
    # With inclusive >= inference, ties at the boundary must move above it.
    neg=np.sort(p[y==0])[::-1]
    return float(np.nextafter(neg[len(neg)//100],np.inf))


def train_and_test():
    for directory in (OUT, MODEL_DIR, SPLITS, evaluate.WORK):
        directory.mkdir(parents=True,exist_ok=True)
    excluded=prior_domains()
    groups=load_groups(TRAIN_FILE,excluded)
    rng=random.Random(9517)
    fit, validation=[],[]
    for d, urls in sorted(groups.items()):
        fold=int(hashlib.sha256(d.encode()).hexdigest()[:8],16)%5
        if fold:
            eligible=[r for r in urls if r[2]<'2025-08-01']
            fit.extend(rng.sample(sorted(eligible),min(12,len(eligible))))
        else:
            eligible=[r for r in urls if '2025-08-01'<=r[2]<'2025-10-01']
            if eligible:
                validation.append(rng.choice(sorted(eligible)))
    validation=balanced(validation,5000,rng)
    summary={'train':write_split('train',fit),'val':write_split('val',validation)}
    print('Prepared:',summary,flush=True)
    subprocess.run([sys.executable,ROOT/'tests/test_feature_parity.py'],check=True)
    sampled=rng.sample(fit,200)
    write_split('parity',sampled)
    parity=SPLITS/'parity.json'
    run_ts('scripts/extract_batch.ts',SPLITS/'parity.csv',parity)
    vectors=json.loads(parity.read_text())
    assert [r['url'] for r in vectors]==[u for u,_,_ in sampled]
    x_py=matrix([u for u,_,_ in sampled])
    x_ts=np.array([r['features'] for r in vectors])
    np.testing.assert_allclose(x_py,x_ts,rtol=0,atol=1e-12)
    np.testing.assert_array_equal(np.delete(x_py,[6,7],axis=1),np.delete(x_ts,[6,7],axis=1))
    xu,y=rows('train',SPLITS)
    vu,vy=rows('val',SPLITS)
    x,v=matrix(xu),matrix(vu)
    best=None
    candidates=[]
    for leaves in (16,22,25):
        for features in (4,10,20):
            model=RandomForestClassifier(**PARAMS,max_leaf_nodes=leaves,max_features=features,class_weight='balanced').fit(x,y)
            model.salvatore_version='salvatore-official-phresh-v1'
            blob=export(model)
            p=model.predict_proba(v)[:,1]
            accuracy=float(balanced_accuracy_score(vy,p>=.5))
            threshold=cutoff(vy,p)
            detection=float(np.mean(p[vy==1]>=threshold))
            objective=(accuracy+detection)/2
            candidates.append(dict(bytes=len(blob),max_leaf_nodes=leaves,max_features=features,
                                   validation_balanced_accuracy=accuracy,threshold_at_1pct=threshold,
                                   validation_recall_at_1pct=detection,selection_score=objective))
            if len(blob)<150000 and (best is None or objective>best[0]):
                best=(objective,model,blob)
    if best is None:
        raise ValueError('No model under 150 KB')
    _,model,blob=best
    (OUT/'rf_model.json').write_bytes(blob)
    joblib.dump(model,MODEL_DIR/'rf_baseline.joblib',compress=3)
    evaluate.save(MODEL_DIR/'selection.json',candidates)
    for name,sl in [('lexical_10',slice(0,10)),('derived_10',slice(10,20))]:
        ab=RandomForestClassifier(**PARAMS,max_leaf_nodes=model.max_leaf_nodes,
                                  max_features=min(10,model.max_features),class_weight='balanced').fit(x[:,sl],y)
        joblib.dump(ab,MODEL_DIR/f'{name}.joblib',compress=3)
    # Reserve every domain in this official training snapshot, even discarded rows.
    excluded.update(groups)
    test_groups=load_groups(TEST_FILE,excluded)
    test=[]
    for _,urls in sorted(test_groups.items()):
        eligible=[r for r in urls if r[2]>='2025-10-01']
        if eligible:
            test.append(rng.choice(sorted(eligible)))
    test=balanced(test,5000,rng)
    summary['test']=write_split('test',test)
    assert summary['train']['latest']<summary['val']['earliest']<=summary['val']['latest']<summary['test']['earliest']
    assert {domain(u) for u in xu}.isdisjoint(domain(u) for u in vu)
    print('Frozen model:',len(blob),'bytes. Test:',summary['test'],flush=True)
    evaluate.main(OUT,MODEL_DIR,SPLITS,dict(source='official PhreshPhish train',**summary['train']))
    compare(summary)


def compare(summary):
    report=dict(split_summary=summary, models={})
    vu,vy=rows('val',SPLITS)
    tu,ty=rows('test',SPLITS)
    predictions = {}
    for name,directory in [('previous',ML),('official_phresh',OUT)]:
        path=directory/'rf_model.json'
        val,_=evaluate.app_scores(vu,path)
        threshold=cutoff(vy,val)
        p,latency=evaluate.app_scores(tu,path)
        gate=json.loads((directory/'metrics.json').read_text())['hybrid_validation']['enable_arbitration']
        target=SPLITS/'hybrid.json'
        run_ts('ml/phresh_hybrid.ts',path,evaluate.WORK/'app_input.json',target,str(gate).lower())
        hybrid=np.array(json.loads(target.read_text()),dtype=bool)
        report['models'][name]=dict(model_sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
            default=evaluate.metrics(ty,p,.5,latency),threshold=threshold,
            validated_threshold=evaluate.metrics(ty,p,threshold,latency),
            validation_fpr=float(np.mean(val[vy==0]>=threshold)), hybrid_arbitration=gate,
            hybrid_high_or_critical=dict(accuracy=float(np.mean(hybrid==ty)),tp=int(sum(hybrid&(ty==1))),
                    fp=int(sum(hybrid&(ty==0))),fn=int(sum(~hybrid&(ty==1))),tn=int(sum(~hybrid&(ty==0)))))
        predictions[name] = p
        slices = {}
        tests = {
            'https': [u.lower().startswith('https://') for u in tu],
            'login': [bool(re.search(r'log[-_]?in|sign[-_]?in', urlsplit(u).path, re.I)) for u in tu],
            'checkout': [bool(re.search(r'checkout|check-out|payment', urlsplit(u).path, re.I)) for u in tu],
            'password_reset': [bool(re.search(r'reset|recover|forgot', urlsplit(u).path, re.I)) for u in tu],
        }
        for key, mask in tests.items():
            got, actual = (p[np.array(mask)] >= .5), ty[np.array(mask)]
            slices[key] = dict(benign=int(sum(actual==0)), phishing=int(sum(actual==1)),
                               false_positives=int(sum(got & (actual==0))), missed=int(sum(~got & (actual==1))))
        report['models'][name]['test_slices'] = slices
    with (SPLITS/'paired_predictions.csv').open('w',newline='') as f:
        writer = csv.writer(f)
        writer.writerow(['url','source_label','previous_probability','official_phresh_probability'])
        writer.writerows(zip(tu,ty,predictions['previous'],predictions['official_phresh']))
    evaluate.save(OUT/'comparison.json',report)


if __name__=='__main__':
    train_and_test()
