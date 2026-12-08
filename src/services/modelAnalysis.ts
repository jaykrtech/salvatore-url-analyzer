/**
 * src/services/modelAnalysis.ts
 * Presentation data for the Model Analysis section and the copied report.
 */
import { MODEL_FEATURE_INFO, ModelFeatureInfo } from '../data/modelFeatureInfo';
import { FeatureName } from '../types/engine';
import { MlPrediction } from './mlEngine';

export type FactorEffect = 'raises' | 'lowers' | 'none';

export interface ModelFactor {
  name: FeatureName;
  label: string;
  value: string;
  points: string; // signed, one decimal
  effect: FactorEffect;
  effectText: string;
  description: string;
}

export interface ModelAnalysis {
  score: number; // 0-100
  verdictNote: string;
  factors: ModelFactor[];
}

const EFFECT_TEXT: Record<FactorEffect, string> = {
  raises: 'raises risk',
  lowers: 'lowers risk',
  none: 'no net effect',
};

function formatValue(value: number, kind: ModelFeatureInfo['kind']): string {
  if (kind === 'yesNo') return value ? 'Yes' : 'No';
  if (kind === 'brandDistance' && value >= 3) return '3 or more';
  return Number.isInteger(value) ? String(value) : value.toFixed(3);
}

function verdictNote(score: number, raisedByModel: boolean): string {
  if (raisedByModel) return 'The model raised this verdict from Moderate to High.';
  if (score >= 50) {
    return 'The model did not raise this verdict. The rule-based verdict applies because the model only upgrades Moderate results at 70 or above.';
  }
  return 'The model did not raise this verdict.';
}

export function buildModelAnalysis(ml: MlPrediction, raisedByModel: boolean): ModelAnalysis {
  // Rounded down so a score never reads 70 when it is below the upgrade cutoff.
  const score = Math.floor(ml.probability * 100 + 1e-9);
  const factors = ml.topFeatures.map(({ name, contribution, featureValue }): ModelFactor => {
    const { label, description, kind } = MODEL_FEATURE_INFO[name];
    const rounded = Math.round(contribution * 1000) / 10;
    const effect: FactorEffect = rounded > 0 ? 'raises' : rounded < 0 ? 'lowers' : 'none';
    return {
      name,
      label,
      value: formatValue(featureValue, kind),
      points: `${rounded > 0 ? '+' : ''}${(rounded || 0).toFixed(1)}`,
      effect,
      effectText: EFFECT_TEXT[effect],
      description,
    };
  });
  return { score, verdictNote: verdictNote(score, raisedByModel), factors };
}

export function formatModelAnalysisReport(analysis: ModelAnalysis): string[] {
  return [
    'Model Analysis (experimental):',
    `Model Score: ${analysis.score}/100`,
    analysis.verdictNote,
    'Top Factors:',
    ...analysis.factors.map(
      (f) => `  - ${f.label}: ${f.value} (${f.points} points, ${f.effectText})`,
    ),
  ];
}
