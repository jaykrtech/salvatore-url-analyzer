import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateScore } from '../src/services/scoringEngine';
import { SuppressionReport } from '../src/services/suppressionEngine';
import { HeuristicResult } from '../src/types/engine';

const noSupp: SuppressionReport = {
  isTrustedRoot: false,
  trustedDomainMatched: null,
  suppressionMultiplier: 1.0,
  explanation: null,
  suppressedSignals: [],
};

const sig = (
  id: string,
  baseScore: number,
  severityTier: HeuristicResult['severityTier'] = 'moderate'
): HeuristicResult => ({ id, triggered: true, baseScore, severityTier, label: id, explanation: id });

const score = (
  structural: HeuristicResult[],
  imp: HeuristicResult[] = [],
  supp: SuppressionReport = noSupp
) => calculateScore(structural, imp, null, [], supp);

describe('scoringEngine', () => {
  const boundaries: [number, string][] = [
    [0, 'Low'],
    [25, 'Low'],
    [26, 'Moderate'],
    [50, 'Moderate'],
    [51, 'High'],
    [75, 'High'],
    [76, 'Critical'],
  ];
  for (const [n, level] of boundaries) {
    it(`${n} -> ${level}`, () => {
      const out = score([sig('x', n)]);
      assert.equal(out.totalScore, n);
      assert.equal(out.riskLevel, level);
    });
  }

  it('enforces critical severity floor', () => {
    const out = score([sig('ip_detection', 30, 'critical')]);
    assert.ok(out.totalScore >= 76);
    assert.equal(out.riskLevel, 'Critical');
  });

  it('does not apply floor for strong/moderate/weak tiers', () => {
    assert.equal(score([sig('a', 30, 'strong')]).totalScore, 30);
  });

  it('ignores untriggered signals', () => {
    const out = score([{ ...sig('a', 90, 'critical'), triggered: false }]);
    assert.equal(out.totalScore, 0);
    assert.equal(out.riskLevel, 'Low');
  });

  it('applies correlation boost for impersonation + tld_check + untrusted', () => {
    const withBoost = score([sig('tld_check', 15, 'strong')], [sig('typo', 10, 'weak')]);
    assert.equal(withBoost.totalScore, 40); // 15 + 10 + 15
    const noImp = score([sig('tld_check', 15, 'strong')]);
    assert.equal(noImp.totalScore, 15);
    const noTld = score([sig('other', 15, 'strong')], [sig('typo', 10, 'weak')]);
    assert.equal(noTld.totalScore, 25);
  });

  it('skips correlation boost when trusted root', () => {
    const trusted: SuppressionReport = { ...noSupp, isTrustedRoot: true, trustedDomainMatched: 'x.com' };
    const out = score([sig('tld_check', 15, 'strong')], [sig('typo', 10, 'weak')], trusted);
    assert.equal(out.totalScore, 25);
  });

  it('caps score at 100', () => {
    const out = score([sig('a', 60), sig('b', 60), sig('c', 60)]);
    assert.equal(out.totalScore, 100);
    assert.equal(out.riskLevel, 'Critical');
  });

  it('maps confidence', () => {
    assert.equal(score([sig('a', 10, 'weak')]).confidence, 'Low');
    assert.equal(score([sig('a', 10, 'critical')]).confidence, 'Moderate');
    assert.equal(score([sig('at_symbol', 10, 'critical'), sig('b', 10, 'critical')]).confidence, 'High'); // 35 + 25 = 60
  });
});
