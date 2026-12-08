import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MODEL_FEATURE_INFO } from '../src/data/modelFeatureInfo';
import { FeatureContribution, MlPrediction } from '../src/services/mlEngine';
import { buildModelAnalysis, formatModelAnalysisReport } from '../src/services/modelAnalysis';
import { FEATURE_NAMES } from '../src/types/engine';

const ml = (probability: number, topFeatures: FeatureContribution[] = []): MlPrediction =>
  ({ probability, isMalicious: probability >= 0.5, confidence: 'Low', latencyMs: 0, topFeatures });

const UPGRADE_RULE = /only upgrades Moderate results at 70 or above/;

describe('MODEL_FEATURE_INFO', () => {
  it('covers exactly the 20 model features', () => {
    assert.deepEqual(Object.keys(MODEL_FEATURE_INFO).sort(), [...FEATURE_NAMES].sort());
  });
  it('describes measurements without judging them', () => {
    for (const { label, description } of Object.values(MODEL_FEATURE_INFO)) {
      assert.ok(label && description);
      assert.doesNotMatch(
        `${label} ${description}`,
        /danger|malicious|phish|suspicious|risk|attack|scam|unsafe|safe\b/i,
      );
    }
  });
});

describe('buildModelAnalysis', () => {
  it('gives a 0-100 score rounded down, so it never overstates the cutoff', () => {
    assert.equal(buildModelAnalysis(ml(0.6999), false).score, 69);
    assert.equal(buildModelAnalysis(ml(0.7), false).score, 70);
    assert.equal(buildModelAnalysis(ml(0.4999), false).score, 49);
  });
  it('states whether the model raised the verdict', () => {
    assert.match(buildModelAnalysis(ml(0.8), true).verdictNote, /raised this verdict/);
    for (const p of [0.5, 0.69, 0.99]) {
      assert.match(buildModelAnalysis(ml(p), false).verdictNote, UPGRADE_RULE);
    }
    const low = buildModelAnalysis(ml(0.49), false).verdictNote;
    assert.match(low, /did not raise/);
    assert.doesNotMatch(low, UPGRADE_RULE);
  });
  it('formats values, signed points and direction', () => {
    const { factors } = buildModelAnalysis(
      ml(0.5, [
        { name: 'is_http_protocol', featureValue: 1, contribution: -0.042 },
        { name: 'hostname_digit_ratio', featureValue: 0.25, contribution: 0.1234 },
        { name: 'min_brand_levenshtein_dist', featureValue: 3, contribution: -0.0001 },
        { name: 'has_at_symbol', featureValue: 0, contribution: 0.01 },
      ]),
      false,
    );
    assert.deepEqual(
      factors.map(f => [f.value, f.points, f.effectText]),
      [
        ['Yes', '-4.2', 'lowers risk'],
        ['0.250', '+12.3', 'raises risk'],
        ['3 or more', '0.0', 'no net effect'],
        ['No', '+1.0', 'raises risk'],
      ],
    );
  });
});

describe('formatModelAnalysisReport', () => {
  it('includes the label, score, note and each factor, with no percent sign', () => {
    const analysis = buildModelAnalysis(
      ml(0.62, [{ name: 'path_length', featureValue: 12, contribution: 0.05 }]),
      false,
    );
    const text = formatModelAnalysisReport(analysis).join('\n');
    assert.match(text, /Model Analysis \(experimental\)/);
    assert.match(text, /Model Score: 62\/100/);
    assert.match(text, UPGRADE_RULE);
    assert.match(text, /Path length: 12 \(\+5\.0 points, raises risk\)/);
    assert.doesNotMatch(text, /%/);
  });
});
