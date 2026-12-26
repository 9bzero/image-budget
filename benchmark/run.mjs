// Reproducible benchmark over the published labeled corpus in
// cases.json. Fixtures are generated header buffers (see
// tests/fixtures.js) — valid headers, no real image data, because
// image-budget only parses headers. Synthetic corpus: regression
// evidence, not a claim about every file in the wild.
// `node benchmark/run.mjs --write` refreshes results.json.
import { readFileSync, writeFileSync } from 'node:fs';
import { checkImages, parseImageHeader } from '../src/index.js';
import * as fixtures from '../tests/fixtures.js';

const corpus = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));

function build(spec) {
  let buffer = fixtures[spec.builder](...spec.args);
  if (spec.size) buffer = fixtures.pad(buffer, spec.size);
  if (spec.slice) buffer = buffer.subarray(0, spec.slice);
  return buffer;
}

export function runBenchmark() {
  let exact = 0;
  let tp = 0, fp = 0, fn = 0;
  const failures = [];
  for (const [index, c] of corpus.cases.entries()) {
    if (c.kind === 'header') {
      const parsed = parseImageHeader(build(c));
      const ok = Object.entries(c.expected)
        .every(([k, v]) => (parsed?.[k] ?? null) === v);
      if (ok) exact++;
      else failures.push({ index, kind: c.kind, expected: c.expected, parsed });
    } else if (c.kind === 'truncated') {
      try {
        parseImageHeader(build(c));
        failures.push({ index, kind: c.kind, expected: 'truncated error' });
      } catch (err) {
        if (err.code === 'truncated') exact++;
        else failures.push({ index, kind: c.kind, error: String(err) });
      }
    } else if (c.kind === 'unknown') {
      if (parseImageHeader(Buffer.from(c.text)) === null) exact++;
      else failures.push({ index, kind: c.kind, text: c.text });
    } else if (c.kind === 'check') {
      const files = c.files.map((spec) => spec.builder
        ? { path: spec.path, buffer: build(spec), size: spec.size }
        : { path: spec.path, size: spec.size });
      const predicted = checkImages(files, c.opts).issues.map((i) => i.code).sort();
      const expected = [...c.expectedCodes].sort();
      if (JSON.stringify(predicted) === JSON.stringify(expected)) exact++;
      else failures.push({ index, id: c.id, expected, predicted });
      const pool = [...predicted];
      for (const code of expected) {
        const at = pool.indexOf(code);
        if (at === -1) fn++;
        else { tp++; pool.splice(at, 1); }
      }
      fp += pool.length;
    }
  }
  const precision = tp + fp === 0 ? 1 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 1 : tp / (tp + fn);
  const round = (n) => Math.round(n * 1000) / 1000;
  return {
    cases: corpus.cases.length,
    exactMatches: exact,
    issueTruePositives: tp, issueFalsePositives: fp, issueFalseNegatives: fn,
    precision: round(precision), recall: round(recall),
    failures,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const runs = [];
  let metrics;
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    metrics = runBenchmark();
    runs.push(performance.now() - start);
  }
  runs.sort((a, b) => a - b);
  const { failures, ...summary } = metrics;
  console.log(JSON.stringify({
    ...summary,
    medianMsPerCorpus: Math.round(runs[2] * 10) / 10,
    failures,
  }, null, 2));
  if (process.argv.includes('--write')) {
    writeFileSync(new URL('./results.json', import.meta.url),
      JSON.stringify(summary, null, 2) + '\n');
  }
  if (failures.length > 0) process.exit(1);
}
