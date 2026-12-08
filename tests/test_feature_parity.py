import csv
import json
import random
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from ml.features import NAMES, extract_features
from ml.reference import run_ts


class FeatureParity(unittest.TestCase):
    def check_rows(self, rows):
        for row in rows:
            actual = extract_features(row['url'])
            self.assertEqual(len(actual), 20)
            self.assertEqual(len(row['features']), 20)
            for i, (a, b) in enumerate(zip(actual, row['features'])):
                self.assertLessEqual(abs(a-b), 1e-12 if i in (6, 7) else 0, (row['url'], NAMES[i]))

    def test_fixtures(self):
        rows = json.loads((ROOT / 'tests/fixtures/fixture.json').read_text())
        self.assertEqual(len(rows), 40)
        self.check_rows(rows)

    def test_train_sample(self):
        with (ROOT / 'ml/data/splits/train.csv').open(newline='') as f:
            rows = random.Random(42).sample(list(csv.DictReader(f)), 200)
        with tempfile.TemporaryDirectory() as tmp:
            infile, outfile = Path(tmp)/'input.csv', Path(tmp)/'output.json'
            with infile.open('w', newline='') as f:
                writer = csv.DictWriter(f, ['url', 'label'])
                writer.writeheader()
                writer.writerows(rows)
            run_ts('scripts/extract_batch.ts', infile, outfile)
            actual = json.loads(outfile.read_text())
            self.assertEqual([r['url'] for r in actual], [r['url'] for r in rows])
            self.check_rows(actual)


if __name__ == '__main__':
    unittest.main()
