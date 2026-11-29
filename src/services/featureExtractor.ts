/**
 * src/services/featureExtractor.ts
 * V2 deterministic 20-feature extractor (offline, pure, no NaN/Infinity).
 */

import { AUTH_KEYWORDS_SET } from '../constants/authKeywords';
import { BRAND_NAMES, TRUSTED_DOMAINS } from '../constants/brands';
import { SHORTENERS } from '../constants/shorteners';
import { SUSPICIOUS_TLDS_SET } from '../constants/suspiciousTlds';
import { FEATURE_NAMES, FeatureVector } from '../types/engine';
import { getBoundedLevenshtein } from '../utils/levenshtein';
import { normalizeUrl } from '../utils/normalizer';
import { parseUrl } from '../utils/parser';
import { analyzeBrandImpersonation } from './brandImpersonation';
import { analyzePathAndQuery } from './pathAnalyzer';

const SHORTENERS_SET = new Set(SHORTENERS.map(s => s.toLowerCase()));
const TRUSTED_DOMAIN_KEYS = Object.keys(TRUSTED_DOMAINS).map(k => k.toLowerCase());
const BRAND_NAMES_LOWER = BRAND_NAMES.map(b => b.toLowerCase());

const SAFE_IPV4_REGEX =
  /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

const MAX_BRAND_DIST = 3;

function safeNum(n: number): number {
  return Number.isFinite(n) ? n : 0;
}

export function extractFeatures(url: string): FeatureVector {
  const normalizedUrl = normalizeUrl(url);
  const parsed = parseUrl(normalizedUrl);

  const hostname = parsed.hostname;
  const hostLower = hostname.toLowerCase();
  const lowerPath = parsed.path.toLowerCase();

  // 6: digit ratio
  let digits = 0;
  for (let i = 0; i < hostname.length; i++) {
    const c = hostname.charCodeAt(i);
    if (c >= 48 && c <= 57) digits++;
  }
  const digitRatio = hostname.length === 0 ? 0 : digits / hostname.length;

  // 7: vowel ratio
  let letters = 0;
  let vowels = 0;
  for (let i = 0; i < hostLower.length; i++) {
    const c = hostLower.charCodeAt(i);
    if (c >= 97 && c <= 122) {
      letters++;
      if (c === 97 || c === 101 || c === 105 || c === 111 || c === 117) vowels++;
    }
  }
  const vowelRatio = letters === 0 ? 0 : vowels / letters;

  // 8: percent-encoding count (unbounded)
  let encodingCount = 0;
  let pos = lowerPath.indexOf('%');
  while (pos !== -1) {
    if (pos + 2 < lowerPath.length) encodingCount++;
    pos = lowerPath.indexOf('%', pos + 1);
  }

  const isIpv4 = SAFE_IPV4_REGEX.test(hostname) ? 1 : 0;

  // 15, 16: brand signals
  const brandSignals = analyzeBrandImpersonation(parsed);
  const hasSubConf = brandSignals.some(s => s.id === 'subdomain_confusion') ? 1 : 0;
  const hasCharSub = brandSignals.some(s => s.id === 'char_substitution') ? 1 : 0;

  // 17: min brand distance
  let minDist = MAX_BRAND_DIST;
  if (parsed.rootDomain && isIpv4 !== 1) {
    const root = parsed.rootDomain.toLowerCase();
    for (const b of BRAND_NAMES_LOWER) {
      const d = getBoundedLevenshtein(root, b, 2);
      if (d < minDist) minDist = d;
    }
  }

  // 18: auth bait keyword count
  const tokens = `${lowerPath} ${parsed.query.toLowerCase()}`
    .trim()
    .split(/[\/\-\_\=\&\?\#\.]+/);
  let authCount = 0;
  for (const t of tokens) {
    if (t.length > 2 && AUTH_KEYWORDS_SET.has(t)) authCount++;
  }

  // 19: redirect abuse
  const hasRedirect = analyzePathAndQuery(parsed, normalizedUrl).some(
    s => s.id === 'redirect_abuse'
  )
    ? 1
    : 0;

  const features: FeatureVector = {
    url_length: normalizedUrl.length,
    hostname_length: hostname.length,
    path_length: parsed.path.length,
    query_length: parsed.query.length,
    subdomain_depth: parsed.subdomains.length,
    hostname_hyphen_count: hostname.split('-').length - 1,
    hostname_digit_ratio: digitRatio,
    hostname_vowel_ratio: vowelRatio,
    path_encoding_count: encodingCount,
    has_at_symbol: normalizedUrl.includes('@') ? 1 : 0,
    is_http_protocol: parsed.protocol === 'http' ? 1 : 0,
    is_ipv4_host: isIpv4,
    is_suspicious_tld:
      parsed.tld && SUSPICIOUS_TLDS_SET.has(parsed.tld.toLowerCase()) ? 1 : 0,
    is_url_shortener: SHORTENERS_SET.has(hostLower) ? 1 : 0,
    is_trusted_root: TRUSTED_DOMAIN_KEYS.some(
      td => hostLower === td || hostLower.endsWith('.' + td)
    )
      ? 1
      : 0,
    has_subdomain_brand_confusion: hasSubConf,
    has_char_substitution_brand: hasCharSub,
    min_brand_levenshtein_dist: minDist,
    auth_bait_keyword_count: authCount,
    has_redirect_brand_abuse: hasRedirect,
  };

  for (const name of FEATURE_NAMES) features[name] = safeNum(features[name]);
  return features;
}

export function featureVectorToArray(features: FeatureVector): number[] {
  return FEATURE_NAMES.map(name => features[name]);
}
