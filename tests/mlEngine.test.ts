import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeHybridVerdict, MlPrediction, predictUrlMl } from '../src/services/mlEngine';
import { AnalysisReport } from '../src/services/urlAnalyzer';
import { FEATURE_NAMES, FeatureVector } from '../src/types/engine';

const fv = (o: Partial<FeatureVector> = {}): FeatureVector => {
  const base = {} as FeatureVector;
  for (const n of FEATURE_NAMES) base[n] = 0;
  return { ...base, ...o };
};
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} !== ${b}`);

const report = (score: number, riskLevel: 'Low' | 'Moderate' | 'High' | 'Critical'): AnalysisReport =>
  ({ score: { totalScore: score, riskLevel } } as unknown as AnalysisReport);
const ml = (probability: number): MlPrediction =>
  ({ probability, isMalicious: probability >= 0.5, confidence: 'Low' as const, latencyMs: 0, topFeatures: [] });

describe('predictUrlMl', () => {
  it('benign short URL -> 0.10', () => {
    const r = predictUrlMl(fv({ url_length: 30 }));
    close(r.probability, 0.1);
    assert.equal(r.isMalicious, false);
    assert.equal(r.confidence, 'High');
  });
  it('long URL + brand confusion -> 0.93', () => {
    const r = predictUrlMl(fv({ url_length: 90, has_subdomain_brand_confusion: 1 }));
    close(r.probability, 0.93);
    assert.equal(r.isMalicious, true);
    assert.equal(r.confidence, 'High');
  });
  it('long trusted root -> 0.06', () => {
    const r = predictUrlMl(fv({ url_length: 90, is_trusted_root: 1 }));
    close(r.probability, 0.06);
  });
  it('ranks topFeatures by mean abs Saabas delta', () => {
    const r = predictUrlMl(fv({ url_length: 90, has_subdomain_brand_confusion: 1 }));
    // tree0: url_length +0.31, is_trusted_root +0.12; tree1: brand +0.50
    assert.deepEqual(r.topFeatures.map(f => f.name), [
      'has_subdomain_brand_confusion', 'url_length', 'is_trusted_root',
    ]);
    close(r.topFeatures[0].contribution, 0.25);
    close(r.topFeatures[1].contribution, 0.155);
    assert.equal(r.topFeatures[1].featureValue, 90);
  });
  it('terminates on a cyclic tree', () => {
    const model = {
      model_version: 'x', n_estimators: 1, feature_names: [...FEATURE_NAMES],
      trees: [{ feature: [0], threshold: [1], left: [0], right: [0], value: [0.5] }],
    };
    close(predictUrlMl(fv(), model).probability, 0.5);
  });
});

describe('computeHybridVerdict', () => {
  for (const [score, level] of [[90, 'Critical'], [60, 'High'], [10, 'Low']] as const) {
    for (const arb of [true, false]) {
      it(`${level} stays V1 authoritative (arbitration=${arb})`, () => {
        const v = computeHybridVerdict(report(score, level), ml(0.99), arb);
        assert.equal(v.riskLevel, level);
        assert.equal(v.source, 'v1_authoritative');
      });
    }
  }
  it('Moderate elevates / downgrades / holds when arbitration on', () => {
    assert.equal(computeHybridVerdict(report(40, 'Moderate'), ml(0.7), true).riskLevel, 'High');
    assert.equal(computeHybridVerdict(report(40, 'Moderate'), ml(0.25), true).riskLevel, 'Low');
    const mid = computeHybridVerdict(report(40, 'Moderate'), ml(0.5), true);
    assert.equal(mid.riskLevel, 'Moderate');
    assert.equal(mid.source, 'ml_arbitrated');
  });
  it('Moderate stays authoritative when arbitration off', () => {
    const v = computeHybridVerdict(report(40, 'Moderate'), ml(0.99), false);
    assert.equal(v.riskLevel, 'Moderate');
    assert.equal(v.source, 'v1_authoritative');
  });
  it('defaults arbitration from metrics.json (true)', () => {
    assert.equal(computeHybridVerdict(report(40, 'Moderate'), ml(0.9)).riskLevel, 'High');
  });
});
