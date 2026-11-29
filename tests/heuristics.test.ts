import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeHeuristics } from '../src/services/heuristics';
import { normalizeUrl } from '../src/utils/normalizer';
import { parseUrl } from '../src/utils/parser';

const run = (url: string) => {
  const normalized = normalizeUrl(url);
  return analyzeHeuristics(parseUrl(normalized), normalized);
};
const ids = (url: string) => run(url).map(r => r.id);

describe('heuristics', () => {
  it('flags IPv4 hosts', () => {
    const r = run('http://192.168.1.1/login');
    const ip = r.find(x => x.id === 'ip_detection');
    assert.ok(ip);
    assert.equal(ip.triggered, true);
    assert.equal(ip.severityTier, 'critical');
    assert.equal(ip.baseScore, 30);
  });

  it('flags suspicious TLDs', () => {
    const tld = run('http://secure-login.xyz').find(x => x.id === 'tld_check');
    assert.ok(tld);
    assert.equal(tld.triggered, true);
    assert.equal(tld.severityTier, 'strong');
  });

  it('flags @ credential traps', () => {
    const at = run('https://google.com@evil.com').find(x => x.id === 'at_symbol');
    assert.ok(at);
    assert.equal(at.triggered, true);
    assert.equal(at.severityTier, 'critical');
  });

  it('flags URL shorteners', () => {
    const s = run('https://bit.ly/3xYz').find(x => x.id === 'shortener_check');
    assert.ok(s);
    assert.equal(s.triggered, true);
  });

  it('flags HTTP but not HTTPS', () => {
    assert.ok(ids('http://example.com').includes('https_check'));
    assert.ok(!ids('https://example.com').includes('https_check'));
  });

  it('returns only triggered results and none for a clean URL', () => {
    assert.deepEqual(ids('https://example.com/'), []);
    assert.ok(run('http://192.168.1.1/login').every(r => r.triggered));
  });

  it('ip not flagged for normal hostnames', () => {
    assert.ok(!ids('https://example.com').includes('ip_detection'));
  });

  it('handles 2500+ char URLs in bounded time', () => {
    const long = 'https://example.com/' + 'a-'.repeat(1300) + '?q=' + '1.'.repeat(300);
    assert.ok(long.length > 2500);
    const start = performance.now();
    assert.doesNotThrow(() => run(long));
    const elapsed = performance.now() - start;
    assert.ok(elapsed < 50, `took ${elapsed}ms`);

    const longHost = 'http://' + '1.'.repeat(1300) + 'com';
    const s2 = performance.now();
    run(longHost);
    assert.ok(performance.now() - s2 < 50);
  });
});
