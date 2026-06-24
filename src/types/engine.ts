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