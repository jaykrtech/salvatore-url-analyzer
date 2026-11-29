import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { analyzeBrandImpersonation } from '../src/services/brandImpersonation';
import { normalizeUrl } from '../src/utils/normalizer';
import { parseUrl } from '../src/utils/parser';

const run = (url: string) => analyzeBrandImpersonation(parseUrl(normalizeUrl(url)));
const ids = (url: string) => run(url).map(r => r.id);

describe('brandImpersonation', () => {
  it('detects homoglyph substitution (paypa1.com)', () => {
    const r = run('https://paypa1.com');
    assert.deepEqual(r.map(x => x.id), ['char_substitution']);
    assert.equal(r[0].triggered, true);
    assert.equal(r[0].severityTier, 'critical');
  });

  it('detects homoglyph substitution (g00gle.com)', () => {
    assert.deepEqual(ids('https://g00gle.com'), ['char_substitution']);
  });

  it('detects Levenshtein distance 1 typosquat', () => {
    assert.deepEqual(ids('https://paypall.com'), ['typosquatting']);
    assert.deepEqual(ids('https://microsfft.com'), ['typosquatting']);
  });

  it('detects Levenshtein distance 2 typosquat on long roots', () => {
    assert.deepEqual(ids('https://mikrosoftt.com'), ['typosquatting']);
  });

  it('does not flag distance 1 on short roots (< 5 chars)', () => {
    assert.deepEqual(ids('https://ebaz.com'), []);
  });

  it('detects subdomain confusion', () => {
    assert.deepEqual(ids('https://paypal.com.evil.xyz/signin'), ['subdomain_confusion']);
  });

  it('returns nothing for exact trusted roots', () => {
    assert.deepEqual(ids('https://paypal.com'), []);
    assert.deepEqual(ids('https://www.google.com'), []);
  });

  it('returns nothing for clean non-impersonating domains', () => {
    assert.deepEqual(ids('https://wikipedia.org'), []);
    assert.deepEqual(ids('https://example.com'), []);
    assert.deepEqual(ids('https://mycoolsite.net'), []);
  });
});
