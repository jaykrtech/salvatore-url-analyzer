import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeDisplayRisk, computeHybridVerdict, MlPrediction, predictUrlMl } from '../src/services/mlEngine';
import { calculateScore } from '../src/services/scoringEngine';
import { AnalysisReport, analyzeUrl } from '../src/services/urlAnalyzer';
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
  it('benign short URL -> 0.523', () => {
    const r = predictUrlMl(fv({ url_length: 30 }));
    close(r.probability, 0.5234783832137675);
    assert.equal(r.isMalicious, true);
    assert.equal(r.confidence, 'Low');
  });
  it('long URL + brand confusion -> 0.487', () => {
    const r = predictUrlMl(fv({ url_length: 90, has_subdomain_brand_confusion: 1 }));
    close(r.probability, 0.48727809449926357);
    assert.equal(r.isMalicious, false);
    assert.equal(r.confidence, 'Low');
  });
  it('long trusted root -> 0.534', () => {
    const r = predictUrlMl(fv({ url_length: 90, is_trusted_root: 1 }));
    close(r.probability, 0.5340941396594701);
  });
  it('ranks topFeatures by mean abs Saabas delta', () => {
    const r = predictUrlMl(fv({ url_length: 90, has_subdomain_brand_confusion: 1 }));
    assert.deepEqual(r.topFeatures.map(f => f.name), [
      'subdomain_depth', 'path_length', 'min_brand_levenshtein_dist',
    ]);
    close(r.topFeatures[0].contribution, 0.057099753070626605);
    close(r.topFeatures[1].contribution, 0.04370144271615513);
  });
  it('passes the input feature value through to topFeatures', () => {
    const model = {
      model_version: 'x', n_estimators: 1, feature_names: [...FEATURE_NAMES],
      trees: [{
        feature: [0, -2, -2], threshold: [50, -2, -2],
        left: [1, -1, -1], right: [2, -1, -1], value: [0.5, 0.2, 0.8],
      }],
    };
    const [top] = predictUrlMl(fv({ url_length: 90 }), model).topFeatures;
    assert.equal(top.name, 'url_length');
    assert.equal(top.featureValue, 90);
    close(top.contribution, 0.3);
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
  it('Moderate upgrades to High at 0.7 or above', () => {
    for (const p of [0.7, 0.99]) {
      const v = computeHybridVerdict(report(40, 'Moderate'), ml(p), true);
      assert.equal(v.riskLevel, 'High');
      assert.equal(v.source, 'ml_arbitrated');
      assert.equal(v.arbitrationApplied, true);
    }
  });
  it('Moderate is never downgraded below the cutoff', () => {
    for (const p of [0, 0.25, 0.5, 0.6999]) {
      const v = computeHybridVerdict(report(40, 'Moderate'), ml(p), true);
      assert.equal(v.riskLevel, 'Moderate');
      assert.equal(v.source, 'v1_authoritative');
      assert.equal(v.arbitrationApplied, false);
    }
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

describe('computeDisplayRisk', () => {
  const display = (r: AnalysisReport, p: number, arb = true) =>
    computeDisplayRisk(r, computeHybridVerdict(r, ml(p), arb));

  it('raises a Moderate report to High with a score of 51 and the High color', () => {
    const moderate = analyzeUrl('http://wallet-recovery-portal.icu/login');
    const high = calculateScore(
      [{ id: 'x', triggered: true, baseScore: 51, severityTier: 'strong', label: 'x', explanation: 'x' }],
      [], null, [],
      { isTrustedRoot: false, suppressionMultiplier: 1, suppressedSignals: [], explanation: null } as never,
    );
    assert.equal(moderate.score.riskLevel, 'Moderate');
    const d = display(moderate, 0.7);
    assert.deepEqual([d.level, d.score, d.raisedByModel], ['High', 51, true]);
    assert.equal(high.riskLevel, 'High');
    assert.equal(d.color, high.color);
  });
  it('keeps the V1 score and color when the model does not upgrade', () => {
    const moderate = analyzeUrl('http://wallet-recovery-portal.icu/login');
    for (const d of [display(moderate, 0.6999), display(moderate, 0.99, false)]) {
      assert.deepEqual(
        [d.level, d.score, d.color, d.raisedByModel],
        ['Moderate', moderate.score.totalScore, moderate.score.color, false],
      );
    }
  });
  it('never changes Low, High or Critical results', () => {
    for (const [score, level] of [[10, 'Low'], [60, 'High'], [90, 'Critical']] as const) {
      const d = display(report(score, level), 0.99);
      assert.deepEqual([d.level, d.score, d.raisedByModel], [level, score, false]);
    }
  });
});
