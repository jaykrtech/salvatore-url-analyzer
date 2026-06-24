/**
 * src/constants/authKeywords.ts
 * O(1) Bounded Authentication Bait Registry
 */
export const AUTH_KEYWORDS_ARRAY = [
  'secure', 'verify', 'login', 'signin', 'update', 'auth', 'account', 
  'support', 'billing', 'password', 'confirm', 'validation', 'security', 
  'checkpoint', 'recovery', 'service', 'portal', 'alert'
];

// Compiled into a native hash set to wipe out iterative lookup latency
export const AUTH_KEYWORDS_SET = new Set<string>(
  AUTH_KEYWORDS_ARRAY.map(kw => kw.toLowerCase())
);