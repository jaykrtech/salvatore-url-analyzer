"""Fetch official training URLs, labels and dates without downloading any webpage HTML."""
import csv
import json
import struct
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pyarrow.parquet as pq

REV = 'eca603e0ecd4f698f8d4d226c088659e72681239'
BASE = 'https://huggingface.co/datasets/phreshphish/phreshphish'
RAW = Path(__file__).resolve().parent/'data/raw'


def fetch(url, *args):
    return subprocess.check_output(['curl', '-fsSL', '--retry', '3', '--max-time', '90', *args, url])


def extract(shard):
    size, name = shard['size'], shard['path']
    url = f'{BASE}/resolve/{REV}/{name}'

    def part(start, end):
        interval = f'{start}-{end-1}'
        data = fetch(f'{url}?bytes={interval}', '--range', interval, '--max-filesize', str(end-start))
        if len(data) != end-start:
            raise ValueError(f'Unexpected byte range response for {name}')
        return data

    with tempfile.TemporaryFile(dir=RAW) as f:
        f.truncate(size)
        f.write(b'PAR1')
        start = max(0,size-65536)
        tail = part(start,size)
        if tail[-4:] != b'PAR1':
            raise ValueError('Missing parquet footer')
        metadata_start = size-8-struct.unpack('<I',tail[-8:-4])[0]
        if metadata_start < start:
            f.seek(metadata_start)
            f.write(part(metadata_start,start))
        f.seek(start)
        f.write(tail)
        parquet = pq.ParquetFile(f)
        cols = ['url','label','date']
        ranges = []
        for i in range(parquet.num_row_groups):
            rg = parquet.metadata.row_group(i)
            for j in range(rg.num_columns):
                col = rg.column(j)
                if col.path_in_schema in cols:
                    off = col.dictionary_page_offset if col.has_dictionary_page else col.data_page_offset
                    ranges.append((off, off+col.total_compressed_size))
        merged = []
        for start,end in sorted(ranges):
            if merged and start-merged[-1][1] <= 65536:
                merged[-1] = (merged[-1][0],end)
            else:
                merged.append((start,end))
        for start,end in merged:
            f.seek(start)
            f.write(part(start,end))
        table = parquet.read(columns=cols, use_threads=False).to_pydict()
        return list(zip(*(table[c] for c in cols)))


def main():
    RAW.mkdir(parents=True,exist_ok=True)
    manifest = json.loads(fetch(f'https://huggingface.co/api/datasets/phreshphish/phreshphish/tree/{REV}/data?limit=100'))
    shards = sorted((r for r in manifest if r['path'].startswith('data/train-')),key=lambda r:r['path'])
    if len(shards) != 56:
        raise ValueError('Unexpected official shard count')
    path = RAW/'phresh_official_train.csv'
    tmp = path.with_suffix('.partial')
    count = 0
    with tmp.open('w', newline='') as f, ThreadPoolExecutor(max_workers=6) as pool:
        writer = csv.writer(f)
        writer.writerow(['url','label','date'])
        for i, records in enumerate(pool.map(extract,shards),1):
            writer.writerows(records)
            count += len(records)
            if i%8==0:
                print(f'{i}/{len(shards)} shards, {count} rows',flush=True)
    if count != 498255:
        raise ValueError(f'Unexpected official training row count {count}')
    tmp.replace(path)


if __name__ == '__main__':
    main()
