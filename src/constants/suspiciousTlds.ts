/**
 * src/constants/suspiciousTlds.ts
 * O(1) Bounded Suspicious TLD Registry
 */
const SUSPICIOUS_TLDS_ARRAY = [
  'xyz', 'top', 'click', 'gq', 'ml', 'tk', 'icu', 
  'cam', 'monster', 'buzz', 'club', 'work', 'am'
];

// Compiled into a native hash set for constant-time lookup performance
export const SUSPICIOUS_TLDS_SET = new Set<string>(
  SUSPICIOUS_TLDS_ARRAY.map(tld => tld.toLowerCase())
);