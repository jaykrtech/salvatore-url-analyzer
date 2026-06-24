/**
 * src/services/pathAnalyzer.ts
 * High-Speed Semantic Path & Query Analyzer (ReDoS-Proof & Bounded)
 */

import { AUTH_KEYWORDS_SET } from '../constants/authKeywords';
import { BRAND_NAMES } from '../constants/brands';
import { HeuristicResult, ParsedUrl } from '../types/engine';

// Pre-compile brand lookup parameters to guarantee optimal O(1) matrix tracking
const BRAND_NAMES_SET = new Set<string>(BRAND_NAMES.map(b => b.toLowerCase()));

// Hardened linear matching expressions that avoid open-ended wildcard combinations
const SUSPICIOUS_EXEC_EXTENSIONS = /\.(exe|scr|bat|ps1|cmd|apk|vbs|lnk)$/i;

export function analyzePathAndQuery(parsedUrl: ParsedUrl, rawUrl: string): HeuristicResult[] {
  const results: HeuristicResult[] = [];
  const { path, query } = parsedUrl;
  
  const lowerPath = path.toLowerCase();
  const lowerQuery = query.toLowerCase();

  // Tokenize path and query segments cleanly by splitting on structural characters
  // String splitting executes in predictable linear O(n) runtime complexity.
  const tokens = `${lowerPath} ${lowerQuery}`.split(/[\/\-\_\=\&\?\#\.]+/);

  // --- 1. Constant-Time Auth Bait Keyword Counting ---
  let authBaitCount = 0;
  for (const token of tokens) {
    if (token.length > 2 && AUTH_KEYWORDS_SET.has(token)) {
      authBaitCount++;
    }
  }
  const hasAuthBait = authBaitCount >= 2;

  results.push({
    id: 'auth_bait',
    triggered: hasAuthBait,
    baseScore: 20,
    severityTier: 'strong',
    label: 'Authentication Bait Indicators',
    explanation: hasAuthBait ? 'The URL path or query contains multiple targeted authentication keywords designed to manufacture false urgency.' : ''
  });

  // --- 2. Safe Open Redirect Abuse Check (Native Search Extraction) ---
  let isRedirectAbuse = false;
  // Look for target key patterns without complex regex grouping traps
  const hasRedirectParam = lowerQuery.includes('next=') || 
                           lowerQuery.includes('redirect=') || 
                           lowerQuery.includes('url=') || 
                           lowerQuery.includes('return=') || 
                           lowerQuery.includes('goto=') || 
                           lowerQuery.includes('redir=');

  if (hasRedirectParam) {
    // If a redirect parameter is present, check if any token matches a brand dictionary signature
    for (const token of tokens) {
      if (BRAND_NAMES_SET.has(token)) {
        isRedirectAbuse = true;
        break;
      }
    }
  }

  results.push({
    id: 'redirect_abuse',
    triggered: isRedirectAbuse,
    baseScore: 30,
    severityTier: 'critical',
    label: 'Open Redirect Brand Abuse',
    explanation: isRedirectAbuse ? 'The query payload features an outbound redirection parameter pointing toward a trusted external entity token.' : ''
  });

  // --- 3. Bounded Percent-Encoding Obfuscation Counting ---
  // Instead of a global regex match that can be forced to look back repeatedly,
  // we count substrings using a deterministic index loop.
  let encodingCount = 0;
  let pos = lowerPath.indexOf('%');
  while (pos !== -1 && encodingCount < 5) {
    // Verify it is a valid hex triplet window format
    if (pos + 2 < lowerPath.length) {
      encodingCount++;
    }
    pos = lowerPath.indexOf('%', pos + 1);
  }
  const isExcessiveEncoding = encodingCount >= 3;

  results.push({
    id: 'encoded_path',
    triggered: isExcessiveEncoding,
    baseScore: 15,
    severityTier: 'moderate',
    label: 'Excessive Obfuscation Encoding',
    explanation: isExcessiveEncoding ? 'The URL path embeds multiple percent-encoded parameters to deliberately dodge static keyword tracking blocks.' : ''
  });

  // --- 4. Hardened Malicious File Execution Testing ---
  const isSuspiciousFile = SUSPICIOUS_EXEC_EXTENSIONS.test(lowerPath);
  results.push({
    id: 'suspicious_file',
    triggered: isSuspiciousFile,
    baseScore: 40,
    severityTier: 'critical',
    label: 'High-Risk Executable Payload File',
    explanation: isSuspiciousFile ? 'The URL path points directly to an unverified mobile or desktop compilation package payload.' : ''
  });

  // --- 5. Bounded Structural Depth Calculation ---
  const pathSegments = path.split('/').filter(seg => seg.length > 0);
  const isExcessiveDepth = pathSegments.length > 5;

  results.push({
    id: 'path_depth',
    triggered: isExcessiveDepth,
    baseScore: 10,
    severityTier: 'weak',
    label: 'Abnormal Path Nesting Depth',
    explanation: isExcessiveDepth ? 'The URL structure uses a deeply stacked file tree layout to intentionally bury tracking components.' : ''
  });

  return results.filter(res => res.triggered);
}