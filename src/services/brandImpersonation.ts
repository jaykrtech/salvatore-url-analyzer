/**
 * src/services/brandImpersonation.ts
 * High-Speed Brand Impersonation Engine (O(1) Registries & Bounded Levenshtein Lookups)
 */

// Import BOTH the raw iterable array and the compiled O(1) tracking Set
import { BRAND_NAMES, BRAND_NAMES_SET, TRUSTED_DOMAINS } from '../constants/brands';
import { CHAR_SUBSTITUTIONS } from '../constants/charSubstitutions';
import { HeuristicResult, ParsedUrl } from '../types/engine';
import { getBoundedLevenshtein } from '../utils/levenshtein';

const TRUSTED_DOMAINS_SET = new Set<string>(Object.keys(TRUSTED_DOMAINS).map(d => d.toLowerCase()));

/**
 * Type-B Helper: Deobfuscates character substitution strings in linear time O(n)
 */
function deobfuscateString(input: string): string {
  let result = '';
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    result += CHAR_SUBSTITUTIONS[char] || char; 
  }
  return result;
}

export function analyzeBrandImpersonation(parsedUrl: ParsedUrl): HeuristicResult[] {
  const results: HeuristicResult[] = [];
  const { hostname, subdomains, rootDomain, tld } = parsedUrl;
  const currentRootWithTld = `${rootDomain}.${tld}`.toLowerCase();

  // If this is completely identical to a legitimate trusted root domain, exit immediately.
  if (TRUSTED_DOMAINS_SET.has(currentRootWithTld)) {
    return [];
  }

  // --- TYPE E: Subdomain Trust Confusion ---
  let hasSubdomainConfusion = false;
  for (const sub of subdomains) {
    const cleanSub = sub.toLowerCase();
    // Optimized constant time lookup via the compiled Set structure
    if (BRAND_NAMES_SET.has(cleanSub) || TRUSTED_DOMAINS_SET.has(`${cleanSub}.${tld}`)) {
      hasSubdomainConfusion = true;
      break;
    }
  }

  results.push({
    id: 'subdomain_confusion',
    triggered: hasSubdomainConfusion,
    baseScore: 45,
    severityTier: 'critical',
    label: 'Subdomain Trust Confusion',
    explanation: hasSubdomainConfusion ? 'The URL embeds a highly trusted brand root token inside its subdomains to mask the malicious root domain.' : ''
  });

  // --- TYPE B: Character Substitution Obfuscation ---
  const cleanRoot = rootDomain.toLowerCase();
  const deobfuscatedRoot = deobfuscateString(cleanRoot);
  // Optimized constant time lookup via the compiled Set structure
  const isCharSubstitution = deobfuscatedRoot !== cleanRoot && BRAND_NAMES_SET.has(deobfuscatedRoot);

  results.push({
    id: 'char_substitution',
    triggered: isCharSubstitution,
    baseScore: 40,
    severityTier: 'critical',
    label: 'Character Substitution Obfuscation',
    explanation: isCharSubstitution ? 'The domain substitutes visually similar characters (homoglyphs) to replicate a signature brand root.' : ''
  });

  // --- TYPE C: High-Speed Typosquatting Evaluation ---
  let isTyposquat = false;
  let detectedTargetBrand = '';

  if (!isCharSubstitution && !hasSubdomainConfusion) {
    // Correctly loop over the iterable flat array array list
    for (const brand of BRAND_NAMES) {
      const targetBrandLower = brand.toLowerCase();
      
      // Call our early breakout calculation utility (Threshold = 2)
      const distance = getBoundedLevenshtein(cleanRoot, targetBrandLower, 2);

      // Rule: Distance 1 on domains >= 5 chars, or Distance 2 on domains >= 7 chars
      if (
        (distance === 1 && cleanRoot.length >= 5) || 
        (distance === 2 && cleanRoot.length >= 7)
      ) {
        isTyposquat = true;
        detectedTargetBrand = brand;
        break; 
      }
    }
  }

  results.push({
    id: 'typosquatting',
    triggered: isTyposquat,
    baseScore: 40,
    severityTier: 'critical',
    label: 'Brand Levenshtein Typosquatting',
    explanation: isTyposquat ? `The domain root is visually offset by minor spelling mutations from trusted brand: ${detectedTargetBrand}.` : ''
  });

  return results.filter(res => res.triggered);
}