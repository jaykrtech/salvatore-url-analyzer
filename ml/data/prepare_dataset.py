"""Prepare domain-disjoint Salvatore splits from the original PhiUSIIL CSV."""

import argparse
import csv
import hashlib
import json
import subprocess
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path

import numpy as np
import tldextract
from sklearn.model_selection import GroupShuffleSplit

# Mirror normalizeUrl and new URL from the TypeScript reference.
# Node parses strings only and never fetches these URLs.
NORMALIZE = r"""
const fs = require('node:fs');
const values = JSON.parse(fs.readFileSync(0, 'utf8'));
const rows = values.map(value => {
  const normalize = raw => {
    const url = raw.trim().substring(0, 2048);
    return /^(https?:\/\/|ftp:\/\/|file:\/\/)/i.test(url) ? url : 'https://' + url;
  };
  const normalized = normalize(value);
  try {
    const parsed = new URL(normalized);
    if (!parsed.hostname || !['https:', 'http:'].includes(parsed.protocol)) return null;
    // Preserve the original input if normalizing the cleaned value again
    // would change it when the feature extractor runs.
    const input = normalize(normalized) === normalized ? normalized : value.trim();
    return [normalized, parsed.hostname, input];
  } catch {
    return null;
  }
});
process.stdout.write(JSON.stringify(rows));
"""


def read_clean_rows(csv_path):
    counts = Counter()
    raw_inputs = []
    raw_labels = []
    with csv_path.open(encoding="utf-8-sig", newline="") as source:
        for row in csv.DictReader(source):
            counts["source_rows"] += 1
            url = row.get("URL") or ""
            label = (row.get("label") or "").strip()
            if label not in {"0", "1"}:
                counts["invalid_labels"] += 1
            elif not url.strip():
                counts["blank_urls"] += 1
            else:
                counts[f"source_label_{label}"] += 1
                raw_inputs.append(url)
                raw_labels.append(int(label == "0"))

    parsed = subprocess.run(
        ["node", "-e", NORMALIZE], input=json.dumps(raw_inputs),
        capture_output=True, text=True, encoding="utf-8", check=True,
    )
    unique = {}
    conflicts = set()
    for entry, label in zip(json.loads(parsed.stdout), raw_labels, strict=True):
        if entry is None:
            counts["invalid_or_non_web_urls"] += 1
            continue
        normalized, host, url = entry
        if normalized in conflicts:
            counts["conflicting_rows"] += 1
            continue
        previous = unique.get(normalized)
        if previous is None:
            unique[normalized] = (url, label, host)
        elif previous[1] == label:
            counts["duplicate_rows"] += 1
        else:
            counts["conflicting_rows"] += 2
            conflicts.add(normalized)
            del unique[normalized]

    rows = list(unique.values())
    counts["clean_rows"] = len(rows)
    assert counts["source_rows"] == sum(counts[name] for name in [
        "invalid_labels", "blank_urls", "invalid_or_non_web_urls",
        "duplicate_rows", "conflicting_rows", "clean_rows",
    ])
    return rows, dict(counts)


def choose_holdout(labels, groups, fraction, seed):
    splitter = GroupShuffleSplit(n_splits=64, test_size=fraction, random_state=seed)
    target = np.bincount(labels, minlength=2) * fraction

    def error(candidate):
        _, holdout = candidate
        observed = np.bincount(labels[holdout], minlength=2)
        return np.sum(((observed - target) / target) ** 2)

    return min(splitter.split(labels, labels, groups), key=error)


def write_splits(rows, output):
    extract = tldextract.TLDExtract(suffix_list_urls=None, cache_dir=None)

    @lru_cache(maxsize=None)
    def group(host):
        host = host.rstrip(".").lower()
        return extract(host).top_domain_under_public_suffix or host

    urls, labels, hosts = zip(*rows, strict=True)
    labels = np.array(labels)
    groups = np.array([group(host) for host in hosts])
    remain, test = choose_holdout(labels, groups, 0.15, 42)
    train_local, val_local = choose_holdout(labels[remain], groups[remain], 0.15 / 0.85, 43)
    splits = {"train": remain[train_local], "val": remain[val_local], "test": test}
    output.mkdir(parents=True, exist_ok=True)
    summary = {}
    domain_splits = defaultdict(set)
    all_urls = set()
    for name, indices in splits.items():
        path = output / f"{name}.csv"
        with path.open("w", encoding="utf-8", newline="") as file:
            writer = csv.writer(file, lineterminator="\r\n")
            writer.writerow(("url", "label"))
            writer.writerows((urls[i], labels[i]) for i in indices)
        with path.open(encoding="utf-8", newline="") as file:
            actual = list(csv.reader(file))
        assert actual[0] == ["url", "label"]
        assert len(actual) == len(indices) + 1
        for (url, label), i in zip(actual[1:], indices, strict=True):
            assert url == urls[i] and int(label) == labels[i]
            assert url not in all_urls
            all_urls.add(url)
            domain_splits[groups[i]].add(name)
        phishing = int(labels[indices].sum())
        assert abs(phishing / len(indices) - labels.mean()) < 0.01
        with path.open("rb") as file:
            sha256 = hashlib.file_digest(file, "sha256").hexdigest()
        summary[name] = {
            "rows": len(indices), "legitimate": len(indices) - phishing,
            "phishing": phishing, "domains": len(set(groups[indices])),
            "sha256": sha256,
        }
    assert len(all_urls) == len(rows)
    assert all(len(names) == 1 for names in domain_splits.values())
    return summary


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("--output", type=Path, default=Path(__file__).parent / "splits")
    args = parser.parse_args()
    rows, counts = read_clean_rows(args.source)
    summary = write_splits(rows, args.output)
    with args.source.open("rb") as source:
        source_hash = hashlib.file_digest(source, "sha256").hexdigest()
    print(json.dumps({"source_sha256": source_hash, "counts": counts, "splits": summary}, indent=2))


if __name__ == "__main__":
    main()
