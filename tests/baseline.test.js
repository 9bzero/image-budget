import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { checkImages, compareBaseline } from '../src/index.js';
import { png, pad } from './fixtures.js';

const file = (path, size) => ({ path, size, buffer: pad(png(100, 100), size) });

test('baseline flags grown and new images, ignores small growth', () => {
  const baseline = checkImages([file('a.png', 100_000), file('b.png', 50_000), file('gone.png', 10_000)]);
  const result = checkImages(
    [file('a.png', 130_000), file('b.png', 50_500), file('new.png', 20_000)],
    { baseline },
  );
  const codes = result.issues.map((i) => i.code);
  assert.ok(codes.includes('grew-since-baseline'));
  assert.ok(codes.includes('new-image'));
  assert.ok(codes.includes('total-grew-since-baseline'));
  assert.equal(result.ok, false);
  assert.deepEqual(
    (({ compared, grown, newImages, removedImages }) =>
      ({ compared, grown, newImages, removedImages }))(result.summary.baseline),
    { compared: 2, grown: 1, newImages: 1, removedImages: 1 },
  );
});

test('growth within allowance passes; maxGrowthRatio is honoured', () => {
  const baseline = { files: [{ path: 'a.png', size: 100_000 }] };
  const within = checkImages([file('a.png', 109_000)], { baseline });
  assert.equal(within.issues.filter((i) => i.code.includes('baseline')).length, 0);
  const strict = checkImages([file('a.png', 109_000)], { baseline, maxGrowthRatio: 0.05 });
  assert.ok(strict.issues.some((i) => i.code === 'grew-since-baseline'));
});

test('compareBaseline works standalone on plain reports', () => {
  const { issues, summary } = compareBaseline(
    { files: [{ path: 'a.jpg', size: 200_000 }] },
    { files: [{ path: 'a.jpg', size: 100_000 }] },
  );
  assert.equal(summary.totalDelta, 100_000);
  assert.equal(summary.totalDeltaRatio, 1);
  assert.ok(issues.some((i) => i.code === 'total-grew-since-baseline'));
});

test('maxCount is a count budget', () => {
  const files = [file('a.png', 1000), file('b.png', 1000), file('c.png', 1000)];
  assert.equal(checkImages(files, { maxCount: 3 }).ok, true);
  const over = checkImages(files, { maxCount: 2 });
  assert.equal(over.ok, false);
  assert.ok(over.issues.some((i) => i.code === 'too-many-images'));
});

test('CLI --write-baseline then --baseline catches growth', () => {
  const dir = mkdtempSync(join(tmpdir(), 'image-budget-'));
  const img = join(dir, 'hero.png');
  const baselinePath = join(dir, 'baseline.json');
  writeFileSync(img, pad(png(800, 600), 50_000));
  execFileSync(process.execPath,
    ['src/cli.js', img, '--write-baseline', baselinePath], { encoding: 'utf8' });
  const stored = JSON.parse(readFileSync(baselinePath, 'utf8'));
  assert.equal(stored.files[0].size, 50_000);

  writeFileSync(img, pad(png(800, 600), 90_000));
  let stdout = '';
  try {
    execFileSync(process.execPath,
      ['src/cli.js', img, '--baseline', baselinePath, '--max-growth', '10%'],
      { encoding: 'utf8' });
    assert.fail('expected exit 1');
  } catch (err) {
    stdout = err.stdout;
    assert.equal(err.status, 1);
  }
  assert.match(stdout, /grew-since-baseline/);
});
