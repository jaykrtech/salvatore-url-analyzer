/**
 * scripts/generate_fixture.ts
 * Deterministic edge-case fixture generator -> tests/fixtures/fixture.json
 * Run: npx tsx scripts/generate_fixture.ts
 */

import * as fs from 'fs';
import * as path from 'path';
import { extractFeatures, featureVectorToArray } from '../src/services/featureExtractor';

interface Case {
  category: string;
  url: string;
}

const LONG_PATH = '/a'.repeat(1100); // 2200 chars
const LONG_QUERY = '?q=' + 'x'.repeat(2100);

const CASES: Case[] = [
  // benign HTTPS roots
  { category: 'benign_root', url: 'https://www.wikipedia.org' },
  // multi-part TLDs
  { category: 'multipart_tld', url: 'https://www.example.co.in/home' },
  { category: 'multipart_tld', url: 'https://news.example.co.uk/article' },
  { category: 'multipart_tld', url: 'https://portal.university.ac.in/login' },
  // missing scheme
  { category: 'missing_scheme', url: 'paypal.com/login' },
  { category: 'missing_scheme', url: 'www.example.org/path?x=1' },
  // uppercase / whitespace
  { category: 'normalization', url: '  HTTPS://WWW.EXAMPLE.COM/Login  ' },
  { category: 'normalization', url: '\t\nHTTP://Example.ORG/PATH\n' },
  // @ credential traps
  { category: 'at_trap', url: 'https://google.com@evil.xyz/login' },
  { category: 'at_trap', url: 'http://user:pass@example.com/' },
  // IPv4
  { category: 'ipv4', url: 'http://192.168.1.1/admin' },
  { category: 'ipv4', url: 'https://8.8.8.8/' },
  // IPv6
  { category: 'ipv6', url: 'http://[::1]/' },
  { category: 'ipv6', url: 'https://[2001:db8::1]:8443/login' },
  // suspicious TLDs
  { category: 'suspicious_tld', url: 'https://free-gift.xyz/claim' },
  { category: 'suspicious_tld', url: 'https://secure-update.top/' },
  { category: 'suspicious_tld', url: 'http://prize.tk/win' },
  // shorteners
  { category: 'shortener', url: 'bit.ly/3xYz' },
  { category: 'shortener', url: 'https://tinyurl.com/abc123' },
  // trusted domains
  { category: 'trusted', url: 'https://accounts.google.com/signin' },
  { category: 'trusted', url: 'https://github.com/' },
  // subdomain brand confusion
  { category: 'subdomain_confusion', url: 'https://paypal.com.evil.xyz/' },
  { category: 'subdomain_confusion', url: 'https://login.microsoft.com.example.net/auth' },
  // character substitution
  { category: 'char_substitution', url: 'https://paypa1.com/' },
  { category: 'char_substitution', url: 'https://g00gle.com/' },
  // Levenshtein 1 / 2 / non-brand (dist = 3)
  { category: 'levenshtein_1', url: 'https://gooogle.com/' },
  { category: 'levenshtein_2', url: 'https://gogglee.com/' },
  { category: 'levenshtein_3', url: 'https://zzzzqqqq.com/' },
  // auth bait
  { category: 'auth_bait', url: 'https://example.com/signin/verify-account?token=1' },
  { category: 'auth_bait', url: 'https://example.com/login/password/reset?confirm=1&secure=1' },
  // redirect brand abuse
  { category: 'redirect_abuse', url: 'https://example.com/redirect?url=https://paypal.com' },
  { category: 'redirect_abuse', url: 'https://example.com/go?next=https://www.google.com/' },
  // percent-encoding
  { category: 'percent_encoding', url: 'https://example.com/%2e%2e/%6c%6f%67%69%6e' },
  { category: 'percent_encoding', url: 'https://example.com/' + '%41'.repeat(50) },
  // punycode
  { category: 'punycode', url: 'https://xn--pypal-4ve.com/' },
  // long URLs (> 2048)
  { category: 'long_url', url: 'https://example.com' + LONG_PATH },
  { category: 'long_url', url: 'https://example.com/' + LONG_QUERY },
  // empty / malformed
  { category: 'malformed', url: '' },
  { category: 'malformed', url: 'not-a-url' },
  { category: 'malformed', url: '://broken' },
];

function main(): void {
  if (CASES.length !== 40) throw new Error(`Expected 40 cases, got ${CASES.length}`);
  const counters: Record<string, number> = {};
  const out = CASES.map(c => {
    counters[c.category] = (counters[c.category] ?? 0) + 1;
    const featureMap = extractFeatures(c.url);
    const features = featureVectorToArray(featureMap);
    if (features.length !== 20 || features.some(v => !Number.isFinite(v))) {
      throw new Error(`Invalid vector for ${c.category}: ${c.url.slice(0, 60)}`);
    }
    return {
      id: `${c.category}_${String(counters[c.category]).padStart(2, '0')}`,
      category: c.category,
      url: c.url,
      features,
      featureMap,
    };
  });
  const outPath = path.join(__dirname, '..', 'tests', 'fixtures', 'fixture.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2) + '\n');
  console.log(`Wrote ${out.length} fixtures to ${outPath}`);
}

main();
