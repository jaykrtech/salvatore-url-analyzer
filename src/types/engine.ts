/**
 * src/types/engine.ts
 * Core Application Backend Interfaces
 */

export type SeverityTier = 'critical' | 'strong' | 'moderate' | 'weak';

export interface HeuristicResult {
  id: string;
  triggered: boolean;
  baseScore: number;
  severityTier: SeverityTier;
  label: string;
  explanation: string;
}

// Add this interface to clear the ParsedUrl type error
export interface ParsedUrl {
  protocol: string;
  hostname: string;
  subdomains: string[];
  rootDomain: string;
  tld: string;
  path: string;
  query: string;
}

// ─────────────────────────────────────────────────────────────
// V2 Feature Vector Types (append-only; V1 types above are frozen)
// ─────────────────────────────────────────────────────────────

export const FEATURE_NAMES = [
  'url_length',
  'hostname_length',
  'path_length',
  'query_length',
  'subdomain_depth',
  'hostname_hyphen_count',
  'hostname_digit_ratio',
  'hostname_vowel_ratio',
  'path_encoding_count',
  'has_at_symbol',
  'is_http_protocol',
  'is_ipv4_host',
  'is_suspicious_tld',
  'is_url_shortener',
  'is_trusted_root',
  'has_subdomain_brand_confusion',
  'has_char_substitution_brand',
  'min_brand_levenshtein_dist',
  'auth_bait_keyword_count',
  'has_redirect_brand_abuse',
] as const;

export type FeatureName = typeof FEATURE_NAMES[number];

export type FeatureVector = Record<FeatureName, number>;
