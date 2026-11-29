/**
 * scripts/eval_v1.ts
 * Usage: npx tsx scripts/eval_v1.ts <input_csv> [output_json]
 * Offline evaluation of the frozen V1 engine. Default output: experiments/v1_test_predictions.json
 */

import * as fs from 'fs';
import * as path from 'path';
import { analyzeUrl } from '../src/services/urlAnalyzer';
import { parseCsv } from './extract_batch';

const DEFAULT_OUTPUT = 'experiments/v1_test_predictions.json';

interface InputRow {
  url: string;
  label?: number;
}

function readRows(inputPath: string): InputRow[] {
  const rows = parseCsv(fs.readFileSync(inputPath, 'utf8'));
  if (rows.length === 0) return [];
  const header = rows[0].map(h => h.trim().toLowerCase());
  const urlIdx = header.indexOf('url');
  if (urlIdx === -1) throw new Error('CSV input requires a "url" header column');
  const labelIdx = header.indexOf('label');

  const out: InputRow[] = [];
  for (const r of rows.slice(1)) {
    const url = (r[urlIdx] ?? '').trim();
    if (url === '') continue;
    const row: InputRow = { url };
    if (labelIdx !== -1) {
      const raw = (r[labelIdx] ?? '').trim();
      const n = Number(raw);
      if (raw !== '' && Number.isFinite(n)) row.label = n;
    }
    out.push(row);
  }
  return out;
}

function main(): void {
  const [inputPath, outputArg] = process.argv.slice(2);
  if (!inputPath) {
    console.error('Usage: npx tsx scripts/eval_v1.ts <input_csv> [output_json]');
    process.exit(1);
  }
  const outputPath = outputArg ?? DEFAULT_OUTPUT;

  const rows = readRows(inputPath);
  const results = rows.map(({ url, label }) => {
    const start = performance.now();
    try {
      const report = analyzeUrl(url);
      const latency_ms = performance.now() - start;
      const ids = new Set<string>();
      for (const h of [...report.findings, ...report.impersonation, ...report.pathAnalysis]) {
        if (h.triggered === true) ids.add(h.id);
      }
      const totalScore = report.score.totalScore;
      return {
        url,
        ...(label !== undefined ? { label } : {}),
        totalScore,
        riskLevel: report.score.riskLevel,
        confidence: report.score.confidence,
        isTrustedRoot: report.suppression.isTrustedRoot,
        triggeredSignals: Array.from(ids),
        y_hat_primary: totalScore >= 51 ? 1 : 0,
        y_hat_sensitive: totalScore >= 26 ? 1 : 0,
        latency_ms,
      };
    } catch (err) {
      return {
        url,
        ...(label !== undefined ? { label } : {}),
        totalScore: 0,
        riskLevel: 'Low',
        confidence: 'Low',
        isTrustedRoot: false,
        triggeredSignals: [] as string[],
        y_hat_primary: 0,
        y_hat_sensitive: 0,
        latency_ms: performance.now() - start,
        error: String(err),
      };
    }
  });

  fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(results, null, 2));
  const errors = results.filter(r => 'error' in r).length;
  console.log(`Wrote ${results.length} predictions to ${outputPath} (${errors} errors)`);
}

main();
