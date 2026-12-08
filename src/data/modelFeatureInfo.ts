/**
 * src/data/modelFeatureInfo.ts
 * Plain-language names and explanations for the 20 model features.
 *
 * Each description states only what featureExtractor.ts measures. It must not say
 * whether a value is safe or dangerous: the direction differs from URL to URL and
 * is taken from the model's contribution at display time.
 */
import { FeatureName } from '../types/engine';

export interface ModelFeatureInfo {
  label: string;
  description: string;
  kind: 'number' | 'yesNo' | 'brandDistance';
}

export const MODEL_FEATURE_INFO: Record<FeatureName, ModelFeatureInfo> = {
  url_length: {
    label: 'URL length',
    kind: 'number',
    description:
      'Number of characters in the whole URL after cleanup. "https://" is added if no scheme was typed, and input is cut off at 2048 characters before that.',
  },
  hostname_length: {
    label: 'Host name length',
    kind: 'number',
    description: 'Number of characters in the host name, the part that names the site.',
  },
  path_length: {
    label: 'Path length',
    kind: 'number',
    description:
      'Number of characters in the path, the part after the host name and before any "?". An empty path counts as 1 for "/".',
  },
  query_length: {
    label: 'Query length',
    kind: 'number',
    description: 'Number of characters in the query, including the "?". It is 0 when there is none.',
  },
  subdomain_depth: {
    label: 'Subdomain count',
    kind: 'number',
    description:
      'Number of dot-separated parts left of the last two in the host name. "www" counts as one. Endings such as "co.uk" are counted as two separate parts.',
  },
  hostname_hyphen_count: {
    label: 'Hyphens in host name',
    kind: 'number',
    description: 'Number of "-" characters in the host name.',
  },
  hostname_digit_ratio: {
    label: 'Share of digits in host name',
    kind: 'number',
    description: 'Digits divided by all characters in the host name, from 0 (none) to 1 (all).',
  },
  hostname_vowel_ratio: {
    label: 'Share of vowels in host name',
    kind: 'number',
    description:
      'The letters a, e, i, o and u divided by all letters a to z in the host name, from 0 to 1.',
  },
  path_encoding_count: {
    label: 'Encoded characters in path',
    kind: 'number',
    description:
      'Number of "%" signs in the path that have at least two characters after them, as used in percent-encoding such as "%20".',
  },
  has_at_symbol: {
    label: 'Contains "@"',
    kind: 'yesNo',
    description:
      'Whether "@" appears anywhere in the URL. Before the host name, a browser reads the text ahead of "@" as sign-in details, not as the site.',
  },
  is_http_protocol: {
    label: 'Uses plain HTTP',
    kind: 'yesNo',
    description: 'Whether the URL starts with "http://", which does not encrypt the connection.',
  },
  is_ipv4_host: {
    label: 'IP address as host',
    kind: 'yesNo',
    description: 'Whether the host is a numeric IPv4 address instead of a domain name.',
  },
  is_suspicious_tld: {
    label: 'Domain ending on watch list',
    kind: 'yesNo',
    description:
      'Whether the ending of the domain, such as ".xyz" or ".top", is on the app\'s fixed watch list.',
  },
  is_url_shortener: {
    label: 'Known link shortener',
    kind: 'yesNo',
    description: 'Whether the host name is exactly one of the link shorteners the app lists.',
  },
  is_trusted_root: {
    label: 'On trusted domain list',
    kind: 'yesNo',
    description:
      'Whether the host is a domain on the app\'s built-in trusted list, or a subdomain of one. A "No" only means it is not on that list.',
  },
  has_subdomain_brand_confusion: {
    label: 'Brand name in a subdomain',
    kind: 'yesNo',
    description:
      'Whether a subdomain matches a listed brand while the main domain is not on the trusted list.',
  },
  has_char_substitution_brand: {
    label: 'Look-alike brand spelling',
    kind: 'yesNo',
    description:
      'Whether swapping look-alike characters in the main domain name, such as a digit for a letter, turns it into a listed brand.',
  },
  min_brand_levenshtein_dist: {
    label: 'Spelling distance to a brand',
    kind: 'brandDistance',
    description:
      'Fewest single-character edits between the main domain name and any listed brand. 0 is an exact name match, whatever the domain ending. "3 or more" means no close match, and is also used for IP addresses and hosts with no main domain name.',
  },
  auth_bait_keyword_count: {
    label: 'Sign-in words in path or query',
    kind: 'number',
    description:
      'Number of words such as "login", "verify" or "account" found in the path and query. The host name is not searched.',
  },
  has_redirect_brand_abuse: {
    label: 'Redirect naming a brand',
    kind: 'yesNo',
    description:
      'Whether the query has a redirect setting such as "next=" or "url=" and a listed brand name appears in the path or query.',
  },
};
