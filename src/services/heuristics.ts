/**
 * src/services/heuristics.ts
 * Bounded Structural Heuristics Engine (ReDoS-Proof & O(1) Optimized)
 */

import { SHORTENERS } from '../constants/shorteners'; // Assume this is an array or set
import { SUSPICIOUS_TLDS_SET } from '../constants/suspiciousTlds';
import { HeuristicResult, ParsedUrl } from '../types/engine';

// Convert shorteners array to an O(1) Set at runtime if it isn't one already
const SHORTENERS_SET = new Set<string>(SHORTENERS.map(s => s.toLowerCase()));

// Hardened IPv4 Regular Expression: Strictly bounded numerical blocks (0-255)
// This avoids open-ended wildcards like (.*) which invite catastrophic backtracking.
const SAFE_IPV4_REGEX = /^(?:(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)\.){3}(?:25[0-5]|2[0-4][0-9]|[01]?[0-9][0-9]?)$/;

export function analyzeHeuristics(parsedUrl: ParsedUrl, rawUrl: string): HeuristicResult[] {
  const results: HeuristicResult[] = [];
  const { hostname, subdomains, tld, path } = parsedUrl;
  const lowerHostname = hostname.toLowerCase();

  // 1. HTTP vs HTTPS Check (Simple string match - 0% Regex Risk)
  const isHttp = rawUrl.toLowerCase().startsWith('http://');
  results.push({
    id: 'https_check',
    triggered: isHttp,
    baseScore: 10,
    severityTier: 'weak',
    label: 'Unencrypted Protocol',
    explanation: isHttp ? 'The URL uses unencrypted HTTP instead of secure HTTPS.' : ''
  });

  // 2. Hardened IP Detection (Uses the strict bounded regex)
  const isRawIp = SAFE_IPV4_REGEX.test(hostname);
  results.push({
    id: 'ip_detection',
    triggered: isRawIp,
    baseScore: 30,
    severityTier: 'critical',
    label: 'Raw IP Address Hostname',
    explanation: isRawIp ? 'The URL targets a raw IP address instead of a verified domain name.' : ''
  });

  // 3. O(1) Constant-Time Suspicious TLD Verification
  const isSuspiciousTld = tld ? SUSPICIOUS_TLDS_SET.has(tld.toLowerCase()) : false;
  results.push({
    id: 'tld_check',
    triggered: isSuspiciousTld,
    baseScore: 15,
    severityTier: 'strong',
    label: 'High-Risk Top Level Domain',
    explanation: isSuspiciousTld ? `The TLD .${tld} is highly correlated with registration abuse.` : ''
  });

  // 4. Bounded Domain Length Evaluation (Safe arithmetic - 0% Regex Risk)
  const isExcessiveLength = hostname.length > 30;
  results.push({
    id: 'length_check',
    triggered: isExcessiveLength,
    baseScore: 10,
    severityTier: 'moderate',
    label: 'Excessive Domain Length',
    explanation: isExcessiveLength ? 'The domain name is unusually long, likely masking threat indicators.' : ''
  });

  // 5. Linear Hyphen Abuse Evaluation (Replaced messy regex with native split counting)
  // Splitting a string has a deterministic linear complexity of O(n).
  const hyphenCount = hostname.split('-').length - 1;
  const isHyphenAbuse = hyphenCount > 4;
  results.push({
    id: 'hyphen_check',
    triggered: isHyphenAbuse,
    baseScore: 20,
    severityTier: 'strong',
    label: 'Hyphen Chaining Abuse',
    explanation: isHyphenAbuse ? 'The domain features excessive hyphens, a pattern common in typosquatting.' : ''
  });

  // 6. Subdomain Depth Calculation (Safe array length parsing)
  const isDeepSubdomains = subdomains.length > 3;
  results.push({
    id: 'subdomain_depth',
    triggered: isDeepSubdomains,
    baseScore: 15,
    severityTier: 'strong',
    label: 'Deep Subdomain Nesting',
    explanation: isDeepSubdomains ? 'The URL contains nested subdomains to impersonate legitimate brand mapping structures.' : ''
  });

  // 7. Guarded Credential Trap (@ Symbol Check via simple character search)
  const hasAtSymbol = rawUrl.includes('@');
  results.push({
    id: 'at_symbol',
    triggered: hasAtSymbol,
    baseScore: 35,
    severityTier: 'critical',
    label: 'Credential Trap Component',
    explanation: hasAtSymbol ? 'The URL contains an "@" symbol, which forces browsers to ignore preceding text and route to an arbitrary destination.' : ''
  });

  // 8. O(1) Constant-Time Known URL Shortener Detection
  const isUrlShortener = SHORTENERS_SET.has(lowerHostname);
  results.push({
    id: 'shortener_check',
    triggered: isUrlShortener,
    baseScore: 15,
    severityTier: 'moderate',
    label: 'Obfuscated URL Shortener',
    explanation: isUrlShortener ? 'The URL leverages a shortener tool to obscure the final target vector.' : ''
  });

  // Filter pipeline to only ship triggered indicators up to the scoring compiler
  return results.filter(res => res.triggered);
}