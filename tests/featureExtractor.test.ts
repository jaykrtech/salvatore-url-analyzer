import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { extractFeatures } from '../src/services/featureExtractor';
import { FEATURE_NAMES } from '../src/types/engine';

interface FixtureEntry {
  id: string;
  url: string;
  features: number[];
  featureMap: Record<string, number>;
}

const fixture: FixtureEntry[] = JSON.parse(
  readFileSync(join(process.cwd(), 'tests', 'fixtures', 'fixture.json'), 'utf8')
);

const INT_FEATURES = new Set<string>([
  'hostname_digit_ratio',
  'hostname_vowel_ratio',
]);

describe('extractFeatures vs fixture', () => {
  it('has 20 feature names and a non-empty fixture', () => {
    assert.equal(FEATURE_NAMES.length, 20);
    assert.ok(fixture.length > 0);
  });

  for (const entry of fixture) {
    it(`matches expected vector for ${entry.id}`, () => {
      const result = extractFeatures(entry.url);
      FEATURE_NAMES.forEach((name, i) => {
        const expected = entry.featureMap[name];
        assert.equal(expected, entry.features[i], `fixture inconsistency at ${name}`);
        const actual = result[name];
        assert.ok(Number.isFinite(actual), `${name} not finite for ${entry.id}`);
        if (INT_FEATURES.has(name)) {
          assert.ok(
            Math.abs(actual - expected) <= 1e-12,
            `${entry.id}.${name}: ${actual} vs ${expected}`
          );
        } else {
          assert.equal(actual, expected, `${entry.id}.${name}`);
        }
      });
    });
  }
});

describe('extractFeatures robustness', () => {
  const inputs = [
    '',
    '   ',
    'https://',
    'https://a b',
    'https://[bad',
    'javascript:alert(1)',
    '//host/path',
    '%%%',
    'http://' + 'a'.repeat(5000),
    'https://example.com/' + '%41'.repeat(1000),
    '\u0000\u0001',
  ];

  for (const input of inputs) {
    it(`does not throw or produce NaN/Infinity for ${JSON.stringify(input.slice(0, 30))}`, () => {
      let result!: ReturnType<typeof extractFeatures>;
      assert.doesNotThrow(() => {
        result = extractFeatures(input);
      });
      for (const name of FEATURE_NAMES) {
        assert.ok(Number.isFinite(result[name]), `${name} is not finite`);
      }
    });
  }

  it('handles null/undefined at runtime', () => {
    assert.doesNotThrow(() => extractFeatures(null as unknown as string));
    assert.doesNotThrow(() => extractFeatures(undefined as unknown as string));
  });
});
