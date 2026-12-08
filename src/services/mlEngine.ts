/**
 * src/services/mlEngine.ts
 * V2 pure-TS Random Forest inference + hybrid V1/ML verdict arbitration.
 */
import { FEATURE_NAMES, FeatureName, FeatureVector } from '../types/engine';
import { AnalysisReport } from './urlAnalyzer';
import { ConfidenceLevel, RiskLevel } from './scoringEngine';
import defaultModel from '../data/rf_model.json';
import metrics from '../data/benchmarks/metrics.json';

export interface RfTree {
  feature: number[];
  threshold: number[];
  left: number[];
  right: number[];
  value: number[];
}

export interface RfModel {
  model_version: string;
  n_estimators: number;
  feature_names: string[];
  trees: RfTree[];
}

export interface FeatureContribution {
  name: FeatureName;
  contribution: number; // signed mean Saabas contribution
  featureValue: number;
}

export interface MlPrediction {
  probability: number;
  isMalicious: boolean;
  confidence: ConfidenceLevel;
  latencyMs: number;
  topFeatures: FeatureContribution[];
}

export interface HybridVerdict {
  riskLevel: RiskLevel;
  v1RiskLevel: RiskLevel;
  v1Score: number;
  mlProbability: number;
  source: 'v1_authoritative' | 'ml_arbitrated';
  arbitrationApplied: boolean;
}

const LEAF = -2;

export function predictUrlMl(
  features: FeatureVector,
  model: RfModel = defaultModel as RfModel
): MlPrediction {
  const start = Date.now();
  const nTrees = model.trees.length;
  let probSum = 0;
  const signedSum: Record<string, number> = {};

  for (const tree of model.trees) {
    let node = 0;
    let steps = 0;
    const perTree: Record<string, number> = {};
    while (tree.feature[node] !== LEAF && steps <= tree.feature.length) {
      const fi = tree.feature[node];
      const name = FEATURE_NAMES[fi];
      const next = features[name] <= tree.threshold[node] ? tree.left[node] : tree.right[node];
      perTree[name] = (perTree[name] ?? 0) + (tree.value[next] - tree.value[node]);
      node = next;
      steps++;
    }
    probSum += tree.value[node];
    for (const [name, d] of Object.entries(perTree)) {
      signedSum[name] = (signedSum[name] ?? 0) + d;
    }
  }

  const probability = nTrees > 0 ? probSum / nTrees : 0;
  const dist = Math.abs(probability - 0.5);
  const confidence: ConfidenceLevel = dist >= 0.3 ? 'High' : dist >= 0.15 ? 'Moderate' : 'Low';

  // Ranked by the size of the net contribution, which is the number shown to the user.
  const topFeatures = Object.keys(signedSum)
    .sort((a, b) => Math.abs(signedSum[b]) - Math.abs(signedSum[a]))
    .slice(0, 5)
    .map(n => ({
      name: n as FeatureName,
      contribution: signedSum[n] / nTrees,
      featureValue: features[n as FeatureName],
    }));

  return {
    probability,
    isMalicious: probability >= 0.5,
    confidence,
    latencyMs: Date.now() - start,
    topFeatures,
  };
}

export function computeHybridVerdict(
  v1Report: AnalysisReport,
  mlResult: MlPrediction,
  enableArbitration: boolean = metrics.hybrid_validation.enable_arbitration
): HybridVerdict {
  const v1RiskLevel = v1Report.score.riskLevel;
  const base = {
    v1RiskLevel,
    v1Score: v1Report.score.totalScore,
    mlProbability: mlResult.probability,
  };
  // Mirrors hybrid_validation in ml/evaluate.py: ML may only upgrade a Moderate result.
  if (enableArbitration && v1RiskLevel === 'Moderate' && mlResult.probability >= 0.7) {
    return { ...base, riskLevel: 'High', source: 'ml_arbitrated', arbitrationApplied: true };
  }
  return { ...base, riskLevel: v1RiskLevel, source: 'v1_authoritative', arbitrationApplied: false };
}

export interface DisplayRisk {
  level: RiskLevel;
  score: number; // 0-100 risk score, not a probability
  color: string;
  raisedByModel: boolean;
}

// Lower bound and color of the High band in scoringEngine.ts.
const HIGH_MIN_SCORE = 51;
const HIGH_COLOR = '#f97316';

/** The single level, score and color shown to the user. */
export function computeDisplayRisk(v1Report: AnalysisReport, verdict: HybridVerdict): DisplayRisk {
  const raisedByModel = verdict.arbitrationApplied;
  const { totalScore, color } = v1Report.score;
  return {
    level: verdict.riskLevel,
    score: raisedByModel ? Math.max(totalScore, HIGH_MIN_SCORE) : totalScore,
    color: raisedByModel ? HIGH_COLOR : color,
    raisedByModel,
  };
}
