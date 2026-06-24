/**
 * src/utils/normalizer.ts
 * Defensive URL Normalization Layer
 */

// A safe maximum boundary limit for standard URL processing (Matches commercial browser constraints)
const MAX_URL_LENGTH = 2048;

export function normalizeUrl(rawUrl: string | null | undefined): string {
  // 1. Fail-safe boundary check for null, undefined, or empty payloads
  if (!rawUrl || typeof rawUrl !== 'string') {
    return 'https://';
  }

  // 2. Neutralize heavy buffer payloads immediately before processing
  let sanitized = rawUrl.trim();
  if (sanitized.length > MAX_URL_LENGTH) {
    sanitized = sanitized.substring(0, MAX_URL_LENGTH);
  }

  // 3. Ultra-secure protocol parsing using a strict, non-backtracking linear check
  // Avoids catastrophic backtracking by enforcing anchored start-of-string bounds (^.+)
  const hasProtocol = /^(https?:\/\/|ftp:\/\/|file:\/\/)/i.test(sanitized);

  if (!hasProtocol) {
    // Default to secure fallback scheme if missing
    sanitized = `https://${sanitized}`;
  }

  return sanitized;
}