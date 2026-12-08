import { readFileSync, writeFileSync } from 'node:fs';
import { extractFeatures } from '../src/services/featureExtractor';
import { predictUrlMl, computeHybridVerdict } from '../src/services/mlEngine';
import { analyzeUrl } from '../src/services/urlAnalyzer';

const [modelPath, inputPath, outputPath, enabled] = process.argv.slice(2);
const model = JSON.parse(readFileSync(modelPath, 'utf8'));
const urls: string[] = JSON.parse(readFileSync(inputPath, 'utf8'));
const warnings = urls.map(url => {
  const rf = predictUrlMl(extractFeatures(url), model);
  const { riskLevel } = computeHybridVerdict(analyzeUrl(url), rf, enabled === 'true');
  return riskLevel === 'High' || riskLevel === 'Critical';
});
writeFileSync(outputPath, JSON.stringify(warnings));
