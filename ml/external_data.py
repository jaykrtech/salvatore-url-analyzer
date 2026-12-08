"""Pinned external labels, partitioned by domain before scoring or training."""
import csv
import hashlib
import random
from collections import defaultdict
from functools import lru_cache

import numpy as np
import tldextract
from ada_url import URL

from ml.features import ROOT, normalize

RAW = ROOT/'ml/data/raw'
FILES = [
    ('1.Benign_list_big_final.csv', '07cd35b469ad2c1cbe8c4a56c59e76560b6253978e8e625e90286ff0f6bc18b2'),
    ('2.online-valid.csv', '6a9cb453f9ff880c1e070ec0cbed68ca34541641de74c491100e7df830214fc9'),
]
SOURCE = 'https://github.com/shreyagopal/Phishing-Website-Detection-by-Machine-Learning-Techniques/tree/3cf68511e4a85988180be1d41687c7980181221c/DataFiles'
suffix = tldextract.TLDExtract(suffix_list_urls=None, cache_dir=None)


@lru_cache(maxsize=262144)
def group(host):
    host = host.lower().rstrip('.')
    return suffix(host).top_domain_under_public_suffix or host


def partitions(original):
    excluded = {group(URL(normalize(url)).hostname) for urls, _ in original.values() for url in urls}
    labels = defaultdict(set)
    for label, (name, checksum) in enumerate(FILES):
        file = RAW/name
        if hashlib.sha256(file.read_bytes()).hexdigest() != checksum:
            raise ValueError(f'Unexpected source file {name}')
        with file.open(newline='', encoding='utf-8-sig') as f:
            urls = (r[0] for r in csv.reader(f) if r) if label == 0 else (
                r['url'] for r in csv.DictReader(f) if r['verified'].lower() == 'yes')
            for raw in urls:
                value = raw.strip()
                if value.lower().startswith(('http://', 'https://')):
                    labels[normalize(value)].add(label)
    pools = {s: defaultdict(list) for s in ('train','val','test')}
    for url, y in labels.items():
        if len(y) != 1:
            continue
        try:
            domain = group(URL(url).hostname)
        except ValueError:
            continue
        if domain in excluded:
            continue
        bucket = int(hashlib.sha256(('salvatore-audit-v1|' + domain).encode()).hexdigest()[:8], 16) % 10
        split = 'train' if bucket < 6 else 'val' if bucket < 8 else 'test'
        pools[split][(domain, next(iter(y)))].append(url)
    result = {}
    for split, groups in pools.items():
        rng = random.Random(319)
        bins = [[], []]
        for (_, label), urls in sorted(groups.items()):
            cap = 60 if split == 'train' else 10
            bins[label].extend(rng.sample(sorted(urls), min(cap, len(urls))))
        count = min(map(len, bins))
        records = [(u, label) for label, values in enumerate(bins) for u in rng.sample(values, count)]
        rng.shuffle(records)
        result[split] = [u for u, _ in records], np.array([v for _, v in records])
    return result
