import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { calculateScore } from '../src/services/scoringEngine';
import { runSuppressionValidation } from '../src/services/suppressionEngine';
import { HeuristicResult } from '../src/types/engine';
import { normalizeUrl } from '../src/utils/normalizer';
import { parseUrl } from '../src/utils/parser';

const supp = (url: string, path: HeuristicResult[] = [], entropy: HeuristicResult | null = null) =>
  runSuppressionValidation(parseUrl(normalizeUrl(url)), path, entropy);

const sig = (id: string, baseScore: number, tier: HeuristicResult['severityTier']): HeuristicResult => ({
  id, triggered: true, baseScore, severityTier: tier, label: id, explanation: id,
});

describe('suppressionEngine', () => {
  it('trusts exact roots', () => {
    const r = supp('https://google.com');
    assert.equal(r.isTrustedRoot, true);
    assert.equal(r.trustedDomainMatched, 'google.com');
    assert.equal(r.suppressionMultiplier, 0.4);
  });

  it('trusts subdomains', () => {
    const r = supp('https://accounts.google.com');
    assert.equal(r.isTrustedRoot, true);
    assert.equal(r.trustedDomainMatched, 'google.com');
  });

  it('applies dev/API subdomain dampening when entropy present', () => {
    const r = supp('https://api.github.com', [], sig('entropy_analysis', 20, 'moderate'));
    assert.equal(r.isTrustedRoot, true);
    assert.ok(r.suppressedSignals.includes('entropy_analysis'));
    assert.ok(Math.abs(r.suppressionMultiplier - 0.32) < 1e-12);
    const noEntropy = supp('https://api.github.com');
    assert.equal(noEntropy.suppressionMultiplier, 0.4);
    assert.deepEqual(noEntropy.suppressedSignals, []);
  });

  it('rejects suffix bypass attempts', () => {
    for (const u of [
      'https://google.com.evil.xyz',
      'https://notgoogle.com',
      'https://google.com@evil.com',
      'https://evilgoogle.com',
    ]) {
      const r = supp(u);
      assert.equal(r.isTrustedRoot, false, u);
      assert.equal(r.trustedDomainMatched, null);
      assert.equal(r.suppressionMultiplier, 1.0);
    }
  });

  it('suppresses auth_bait, path_depth, redirect_abuse on trusted roots only', () => {
    const path = [sig('auth_bait', 20, 'strong'), sig('path_depth', 10, 'weak'), sig('redirect_abuse', 30, 'strong')];
    assert.deepEqual(supp('https://google.com/login', path).suppressedSignals, ['auth_bait', 'path_depth', 'redirect_abuse']);
    assert.deepEqual(supp('https://evil.xyz/login', path).suppressedSignals, []);
  });

  it('dampens scores via calculateScore', () => {
    const path = [sig('auth_bait', 40, 'strong')];
    const trusted = calculateScore([], [], null, path, supp('https://google.com/login', path));
    const untrusted = calculateScore([], [], null, path, supp('https://evil.xyz/login', path));
    assert.equal(untrusted.totalScore, 40);
    // 40 * 0.3 (suppressed) = 12, * 0.4 multiplier, * 0.4 trusted-root dampening = 1.92 -> 2
    assert.equal(trusted.totalScore, 2);
    assert.equal(trusted.riskLevel, 'Low');
  });

  it('dampens critical floor on trusted roots', () => {
    const crit = [sig('at_symbol', 35, 'critical')];
    const s = supp('https://google.com', [], null);
    const out = calculateScore(crit, [], null, [], s);
    // floor 76 * 0.4 = 30.4 -> 30
    assert.equal(out.totalScore, 30);
    assert.equal(out.riskLevel, 'Moderate');
  });
});
