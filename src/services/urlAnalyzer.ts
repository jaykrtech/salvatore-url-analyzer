import { normalizeUrl } from '../utils/normalizer';
import { parseUrl } from '../utils/parser';
import { analyzeHeuristics } from './heuristics';
import { analyzeBrandImpersonation } from './brandImpersonation';
import { calculateScore, ScoringOutput } from './scoringEngine';
import { runEntropyAnalysis } from './entropyEngine';
import { analyzePathAndQuery } from './pathAnalyzer';
import { runSuppressionValidation, SuppressionReport } from './suppressionEngine';
import { HeuristicResult } from '../types/engine';

export interface AnalysisReport {
  url: string;
  normalizedUrl: string;
  score: ScoringOutput;
  findings: HeuristicResult[];        // Triggered structural & entropy heuristics
  impersonation: HeuristicResult[];   // Brand impersonation signals
  pathAnalysis: HeuristicResult[];    // Path & Query semantic signals
  suppression: SuppressionReport;     // False positive suppression results
  timestamp: number;
}

/**
 * Analysis Orchestrator
 *
 * Full pipeline:
 *   Input → Normalize → Parse → Heuristics/Entropy/Path → Brand Impersonation → Suppression → Score → Report
 */
export const analyzeUrl = (inputUrl: string): AnalysisReport => {
  // Stage 1: Normalization
  const normalizedUrl = normalizeUrl(inputUrl);

  // Stage 2: Structural Parsing
  const parsed = parseUrl(normalizedUrl);

  // Stage 3: Feature Extraction (Detection Layer)
  const heuristics = analyzeHeuristics(parsed, inputUrl);
  const entropy = runEntropyAnalysis(parsed);
  const pathSignals = analyzePathAndQuery(parsed, inputUrl);
  const impersonationSignals = analyzeBrandImpersonation(parsed);

  // Stage 4: Trust Validation Layer (Suppression Engine)
  const suppression = runSuppressionValidation(parsed, pathSignals, entropy);

  // Stage 5: Weighted Accumulation Layer (Scoring Engine)
  const score = calculateScore(heuristics, impersonationSignals, entropy, pathSignals, suppression);

  // Aggregate structural & entropy findings for the UI
  const findings = [...heuristics];
  if (entropy && entropy.triggered) {
    findings.push(entropy);
  }

  return {
    url: inputUrl,
    normalizedUrl,
    score,
    findings,
    impersonation: impersonationSignals,
    pathAnalysis: pathSignals,
    suppression,
    timestamp: Date.now(),
  };
};
