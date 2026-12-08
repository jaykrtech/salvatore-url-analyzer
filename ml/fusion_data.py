"""Domain exclusion and label checks for the additional training and audit sources."""
import csv
import gzip
import hashlib
import random
from collections import defaultdict
from functools import lru_cache

import numpy as np
from ada_url import URL

from ml.external_data import RAW, group
from ml.features import normalize

FILES = {
    'PhishTank.csv': 'b2adb3b26dc28de3a9a29f89298c736d3eaa81ddce71a1f35b014b093deb5e8d',
    'PhishFusion.csv': 'c8af8da76bb6a521fcb7515eab802fec450dd10eafdfb49593096dcc07f1de8c',
    'test_url_metadata.csv.gz': 'ecc1efc3a8207f91b3953546011da5f35bc17907e7ae96ada6beb6635efa6dd7',
}


@lru_cache(maxsize=262144)
def domain(url):
    return group(URL(normalize(url)).hostname)


def domains(*partitions):
    return {domain(u) for splits in partitions for urls, _ in splits.values() for u in urls}


def read_source(name, excluded):
    path = RAW/name
    if hashlib.sha256(path.read_bytes()).hexdigest() != FILES[name]:
        raise ValueError(f'Dataset checksum mismatch: {name}')
    labels = defaultdict(set)
    opener = gzip.open if name.endswith('.gz') else open
    with opener(path, 'rt', newline='', encoding='utf-8-sig') as f:
        for row in csv.DictReader(f):
            u = normalize(row['url'])
            if not row['url'].lower().startswith(('http://','https://')):
                continue
            try:
                if domain(u) in excluded:
                    continue
            except ValueError:
                continue
            label = int(row['phishing']) if 'phishing' in row else {'phish':1,'benign':0}[row['source_label']]
            labels[u].add(label)
    return [(u, next(iter(y))) for u, y in labels.items() if len(y) == 1]


def fusion_partitions(excluded, name='PhishFusion.csv'):
    splits = {'train':[], 'val':[]}
    for u,y in read_source(name, excluded):
        bucket = int(hashlib.sha256(domain(u).encode()).hexdigest()[:8],16) % 5
        splits['train' if bucket else 'val'].append((u,y))
    return {s: ([u for u,_ in items], np.array([y for _,y in items])) for s,items in splits.items()}


def fresh_sample(excluded, seed):
    by_domain = defaultdict(list)
    for u,y in read_source('test_url_metadata.csv.gz', excluded):
        by_domain[domain(u)].append((u,y))
    rng = random.Random(seed)
    examples = [rng.choice(sorted(by_domain[d])) for d in sorted(by_domain)]
    bins = [[item for item in examples if item[1]==label] for label in (0,1)]
    count = min(2500, *(len(b) for b in bins))
    sample = rng.sample(bins[0],count) + rng.sample(bins[1],count)
    rng.shuffle(sample)
    urls, labels = [u for u,_ in sample], np.array([y for _,y in sample])
    assert len({domain(u) for u in urls}) == len(urls)
    return urls, labels, [len(b) for b in bins]


def modern_partitions(original, external, fusion):
    excluded = domains(original, external, fusion)
    diagnostic_urls, diagnostic_y, _ = fresh_sample(excluded, 61473)
    excluded.update(domain(u) for u in diagnostic_urls)
    modern = fusion_partitions(excluded, 'PhishTank.csv')
    return modern, (diagnostic_urls, diagnostic_y), excluded
