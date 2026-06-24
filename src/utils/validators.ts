/**
 * src/utils/validators.ts
 * Fail-safe URL Structural Validator
 */

export function isValidUrl(urlToTest: string): boolean {
  if (!urlToTest || urlToTest.length === 0) {
    return false;
  }

  try {
    // Leverage the runtime's native, compiled C++ URL processing layer
    // This is immune to custom JavaScript regular expression injection and backtracking exploits.
    const parsed = new URL(urlToTest);
    
    // Ensure it contains a valid protocol target structure
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch (e) {
    // Catches completely malformed strings that cannot be securely decomposed
    return false;
  }
}