import { readFileSync, writeFileSync } from 'node:fs';
import { extractFeatures } from '../src/services/featureExtractor';
import { predictUrlMl, type RfModel } from '../src/services/mlEngine';

const [modelPath, inputPath, outputPath] = process.argv.slice(2);
const model: RfModel = JSON.parse(readFileSync(modelPath, 'utf8'));
const urls: string[] = JSON.parse(readFileSync(inputPath, 'utf8'));
const predictions = urls.map(url => {
  const features = extractFeatures(url);
  const start = performance.now();
  const { probability } = predictUrlMl(features, model);
  if (!Number.isFinite(probability)) throw new Error('Non-finite probability');
  return [probability, performance.now() - start];
});
writeFileSync(outputPath, JSON.stringify(predictions));
