/**
 * scripts/extract_batch.ts
 * Usage: npx tsx scripts/extract_batch.ts <inputPath(.txt|.csv)> <outputPath(.json)>
 * Offline batch feature extraction. Output: [{ url, features: number[20] }].
 */

import * as fs from 'fs';
import * as path from 'path';
import { extractFeatures, featureVectorToArray } from '../src/services/featureExtractor';
import { FEATURE_NAMES } from '../src/types/engine';

/** RFC-4180-style CSV parser (quoted fields, escaped quotes, embedded commas/newlines). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  const src = text.replace(/^﻿/, '');
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      rows.push(row);
      row = [];
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter(r => !(r.length === 1 && r[0].trim() === ''));
}

export function readUrls(inputPath: string): string[] {
  const text = fs.readFileSync(inputPath, 'utf8');
  const ext = path.extname(inputPath).toLowerCase();
  if (ext === '.csv') {
    const rows = parseCsv(text);
    if (rows.length === 0) return [];
    const idx = rows[0].map(h => h.trim().toLowerCase()).indexOf('url');
    if (idx === -1) throw new Error('CSV input requires a "url" header column');
    return rows
      .slice(1)
      .map(r => (r[idx] ?? '').trim())
      .filter(u => u !== '');
  }
  if (ext === '.txt') {
    return text
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(l => l !== '');
  }
  throw new Error(`Unsupported input extension "${ext}" (use .txt or .csv)`);
}

export function assertVector(url: string, vec: number[]): void {
  if (vec.length !== FEATURE_NAMES.length || vec.length !== 20) {
    throw new Error(`Bad vector length ${vec.length} for url: ${url.slice(0, 80)}`);
  }
  for (let i = 0; i < vec.length; i++) {
    if (typeof vec[i] !== 'number' || !Number.isFinite(vec[i])) {
      throw new Error(`Non-finite feature ${FEATURE_NAMES[i]} for url: ${url.slice(0, 80)}`);
    }
  }
}

function main(): void {
  const [inputPath, outputPath] = process.argv.slice(2);
  if (!inputPath || !outputPath) {
    console.error('Usage: npx tsx scripts/extract_batch.ts <inputPath.txt|.csv> <outputPath.json>');
    process.exit(1);
  }
  if (path.extname(outputPath).toLowerCase() !== '.json') {
    console.error('Output path must end in .json');
    process.exit(1);
  }
  const urls = readUrls(inputPath);
  const out = urls.map(url => {
    const features = featureVectorToArray(extractFeatures(url));
    assertVector(url, features);
    return { url, features };
  });
  fs.mkdirSync(path.dirname(path.resolve(outputPath)), { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(out));
  console.log(`Wrote ${out.length} vectors to ${outputPath}`);
}

if (require.main === module) main();
