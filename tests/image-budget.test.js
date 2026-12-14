import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseImageHeader, parseSize, formatBytes, formatFromPath,
  checkImages, formatReport, formatGitHubAnnotations, exitCodeFor, DEFAULT_BUDGETS,
} from '../src/index.js';
import * as fx from './fixtures.js';

const codes = (r) => r.issues.map((i) => i.code);

// ---------- header parsing ----------

test('PNG dimensions, bit depth and colour type', () => {
  const h = parseImageHeader(fx.png(1920, 1080));
  assert.deepEqual([h.format, h.width, h.height, h.bitDepth], ['png', 1920, 1080, 8]);
});

test('JPEG baseline and progressive dimensions', () => {
  const base = parseImageHeader(fx.jpeg(800, 600));
  assert.deepEqual([base.format, base.width, base.height, base.progressive], ['jpeg', 800, 600, false]);
  assert.equal(parseImageHeader(fx.jpeg(800, 600, { progressive: true })).progressive, true);
});

test('JPEG EXIF orientation swaps display dimensions', () => {
  const h = parseImageHeader(fx.jpeg(4000, 3000, { orientation: 6 }));
  assert.equal(h.orientation, 6);
  assert.equal(h.displayWidth, 3000);
  assert.equal(h.displayHeight, 4000);
  const upright = parseImageHeader(fx.jpeg(4000, 3000, { orientation: 1 }));
  assert.equal(upright.displayWidth, 4000);
});

test('GIF dimensions and animation flag', () => {
  assert.deepEqual(
    (({ format, width, height, animated }) => [format, width, height, animated])(parseImageHeader(fx.gif(320, 240))),
    ['gif', 320, 240, false],
  );
  assert.equal(parseImageHeader(fx.gif(320, 240, { animated: true })).animated, true);
});

test('WebP lossy, lossless and extended dimensions', () => {
  const lossy = parseImageHeader(fx.webpLossy(1024, 768));
  assert.deepEqual([lossy.width, lossy.height, lossy.variant], [1024, 768, 'lossy']);
  const lossless = parseImageHeader(fx.webpLossless(333, 777));
  assert.deepEqual([lossless.width, lossless.height, lossless.variant], [333, 777, 'lossless']);
  const ext = parseImageHeader(fx.webpExtended(4000, 3000, { animated: true }));
  assert.deepEqual([ext.width, ext.height, ext.variant, ext.animated], [4000, 3000, 'extended', true]);
});

test('SVG width/height, viewBox fallback and aspect derivation', () => {
  assert.deepEqual(
    (({ width, height }) => [width, height])(parseImageHeader(fx.svg('width="120" height="80"'))),
    [120, 80],
  );
  assert.deepEqual(
    (({ width, height }) => [width, height])(parseImageHeader(fx.svg('viewBox="0 0 640 360"'))),
    [640, 360],
  );
  const derived = parseImageHeader(fx.svg('width="320" viewBox="0 0 640 360"'));
  assert.equal(derived.height, 180);
  const none = parseImageHeader(fx.svg(''));
  assert.equal(none.format, 'svg');
  assert.equal(none.width, null);
});

test('AVIF and HEIC dimensions from the ispe box', () => {
  const a = parseImageHeader(fx.avif(1600, 900));
  assert.deepEqual([a.format, a.width, a.height], ['avif', 1600, 900]);
  assert.equal(parseImageHeader(fx.avif(1600, 900, 'heic')).format, 'heic');
});

test('BMP dimensions, including top-down (negative height)', () => {
  assert.deepEqual(
    (({ width, height }) => [width, height])(parseImageHeader(fx.bmp(640, 480))),
    [640, 480],
  );
  assert.equal(parseImageHeader(fx.bmp(640, -480)).height, 480);
});

test('unrecognised data returns null; truncated headers throw', () => {
  assert.equal(parseImageHeader(Buffer.from('hello world, not an image')), null);
  assert.equal(parseImageHeader(Buffer.alloc(0)), null);
  assert.throws(() => parseImageHeader(fx.png(10, 10).subarray(0, 20)), /truncated/);
  assert.throws(() => parseImageHeader(Buffer.from([0xff, 0xd8, 0xff, 0xd9])), /truncated/);
  assert.throws(() => parseImageHeader(fx.webpLossy(10, 10).subarray(0, 24)), /truncated/);
});

// ---------- sizes ----------

test('parseSize handles decimal, binary and plain bytes', () => {
  assert.equal(parseSize('200kb'), 200_000);
  assert.equal(parseSize('200kib'), 204_800);
  assert.equal(parseSize('1.5mb'), 1_500_000);
  assert.equal(parseSize('512b'), 512);
  assert.equal(parseSize(4096), 4096);
  assert.equal(parseSize(' 2 MB '), 2_000_000);
  assert.throws(() => parseSize('lots'), /Invalid size/);
  assert.throws(() => parseSize(-1), /Invalid size/);
});

test('formatBytes and formatFromPath', () => {
  assert.equal(formatBytes(500), '500 B');
  assert.equal(formatBytes(204_800), '205 KB');
  assert.equal(formatBytes(1_500_000), '1.5 MB');
  assert.equal(formatFromPath('a/b/photo.JPG'), 'jpeg');
  assert.equal(formatFromPath('icon.svg'), 'svg');
  assert.equal(formatFromPath('notes.txt'), null);
});

// ---------- checkImages ----------

test('files within budget pass with a summary', () => {
  const r = checkImages([
    { path: 'hero.jpg', buffer: fx.pad(fx.jpeg(1600, 900), 120_000) },
    { path: 'logo.png', buffer: fx.pad(fx.png(400, 400), 40_000) },
  ]);
  assert.equal(r.ok, true, JSON.stringify(r.issues));
  assert.equal(r.summary.count, 2);
  assert.equal(r.summary.totalSize, 160_000);
  assert.equal(r.summary.byFormat.jpeg.count, 1);
  assert.equal(r.summary.largest.path, 'hero.jpg');
  assert.equal(exitCodeFor(r), 0);
});

test('over-budget is an error, near-budget a warning', () => {
  const over = checkImages([{ path: 'big.jpg', buffer: fx.pad(fx.jpeg(10, 10), DEFAULT_BUDGETS.jpeg + 1) }]);
  assert.ok(codes(over).includes('over-budget'));
  assert.equal(over.ok, false);
  const near = checkImages([{ path: 'near.jpg', buffer: fx.pad(fx.jpeg(10, 10), Math.floor(DEFAULT_BUDGETS.jpeg * 0.9)) }]);
  assert.ok(codes(near).includes('near-budget'));
  assert.equal(near.ok, true);
  assert.equal(checkImages(
    [{ path: 'near.jpg', buffer: fx.pad(fx.jpeg(10, 10), Math.floor(DEFAULT_BUDGETS.jpeg * 0.9)) }],
    { strict: true },
  ).ok, false);
});

test('custom budgets, default budget and total budget', () => {
  const files = [
    { path: 'a.png', buffer: fx.pad(fx.png(10, 10), 100_000) },
    { path: 'b.png', buffer: fx.pad(fx.png(10, 10), 100_000) },
  ];
  assert.ok(codes(checkImages(files, { budgets: { png: '50kb' } })).includes('over-budget'));
  assert.ok(codes(checkImages(files, { totalBudget: '150kb' })).includes('total-over-budget'));
  assert.ok(codes(checkImages(files, { totalBudget: '220kb' })).includes('total-near-budget'));
  // jpg alias in budgets maps to jpeg
  const jpg = [{ path: 'a.jpg', buffer: fx.pad(fx.jpeg(10, 10), 60_000) }];
  assert.ok(codes(checkImages(jpg, { budgets: { jpg: '50kb' } })).includes('over-budget'));
});

test('extension mismatch, empty, unrecognized and truncated files', () => {
  const r = checkImages([
    { path: 'photo.png', buffer: fx.jpeg(100, 100) },
    { path: 'empty.jpg', buffer: Buffer.alloc(0), size: 0 },
    { path: 'mystery.jpg', buffer: Buffer.from('definitely not an image at all') },
    { path: 'cut.png', buffer: fx.png(10, 10).subarray(0, 20), size: 20 },
  ]);
  assert.ok(codes(r).includes('extension-mismatch'));
  assert.ok(codes(r).includes('empty-file'));
  assert.ok(codes(r).includes('unrecognized-format'));
  assert.ok(codes(r).includes('truncated'));
  assert.equal(r.ok, false);
  // The mismatched file is still budgeted as what it actually is.
  assert.equal(r.files[0].format, 'jpeg');
});

test('dimension caps warn', () => {
  const r = checkImages(
    [{ path: 'wide.jpg', buffer: fx.jpeg(4000, 3000) }],
    { maxWidth: 2560, maxHeight: 2560 },
  );
  assert.ok(codes(r).includes('too-wide'));
  assert.ok(codes(r).includes('too-tall'));
});

test('oversized and undersized for display size (with dpr)', () => {
  const big = checkImages(
    [{ path: 'card.jpg', buffer: fx.jpeg(3000, 2000) }],
    { displayWidth: 400, dpr: 2 },
  );
  assert.ok(codes(big).includes('oversized-for-display'));
  assert.match(big.issues[0].message, /800px/);
  const small = checkImages(
    [{ path: 'hero.jpg', buffer: fx.jpeg(600, 400) }],
    { displayWidth: 1200, dpr: 2 },
  );
  assert.ok(codes(small).includes('undersized-for-display'));
  const justRight = checkImages(
    [{ path: 'ok.jpg', buffer: fx.jpeg(1600, 900) }],
    { displayWidth: 800, dpr: 2 },
  );
  assert.equal(justRight.issues.length, 0);
});

test('EXIF-rotated JPEG is judged by display dimensions', () => {
  const r = checkImages(
    [{ path: 'phone.jpg', buffer: fx.jpeg(4000, 3000, { orientation: 6 }) }],
    { maxWidth: 3500 },
  );
  assert.equal(r.files[0].width, 3000);
  assert.ok(!codes(r).includes('too-wide'));
});

test('size-only inputs (no buffer) still get budgets', () => {
  const r = checkImages([{ path: 'a.webp', size: 500_000 }]);
  assert.ok(codes(r).includes('over-budget'));
  assert.equal(r.files[0].width, null);
  const unknown = checkImages([{ path: 'a.tiff', size: 1000 }]);
  assert.ok(codes(unknown).includes('unknown-format'));
});

test('SVG without dimensions warns about layout shift', () => {
  const r = checkImages([{ path: 'icon.svg', buffer: fx.svg('') }]);
  assert.ok(codes(r).includes('svg-no-dimensions'));
});

test('formatReport lists largest first with totals', () => {
  const r = checkImages([
    { path: 'small.png', buffer: fx.pad(fx.png(10, 10), 5_000) },
    { path: 'big.jpg', buffer: fx.pad(fx.jpeg(10, 10), 90_000) },
  ], { totalBudget: '1mb' });
  const text = formatReport(r);
  assert.ok(text.indexOf('big.jpg') < text.indexOf('small.png'));
  assert.match(text, /Total: 2 image\(s\), 95 KB of 1 MB budget/);
  assert.match(text, /jpeg: 1 file\(s\)/);
});

test('result is JSON-serialisable', () => {
  const r = checkImages([{ path: 'a.gif', buffer: fx.gif(10, 10, { animated: true }) }]);
  const parsed = JSON.parse(JSON.stringify(r));
  assert.equal(parsed.files[0].animated, true);
});

// ---------- GitHub Actions annotations ----------

test('formatGitHubAnnotations: error/warning levels, file and title properties', () => {
  const r = checkImages([
    { path: 'assets/hero.jpg', buffer: fx.pad(fx.jpeg(10, 10), 300_000) },
    { path: 'assets/logo.png', buffer: fx.pad(fx.png(10, 10), 260_000) },
  ], { totalBudget: '500kb' });
  const lines = formatGitHubAnnotations(r).split('\n');
  assert.equal(lines.length, r.issues.length);
  assert.match(lines[0], /^::error file=assets\/hero\.jpg,title=over-budget::assets\/hero\.jpg is /);
  assert.ok(lines.some((l) => l.startsWith('::warning file=assets/logo.png,title=near-budget::')), lines.join('\n'));
  // Total-weight issues have no file: the file property is omitted.
  assert.ok(lines.some((l) => l.startsWith('::error title=total-over-budget::Total image weight')), lines.join('\n'));
});

test('formatGitHubAnnotations escapes workflow-command special characters', () => {
  const r = {
    issues: [{
      severity: 'error', code: 'over-budget',
      path: 'img/100%,done:final.jpg',
      message: 'img/100%,done:final.jpg is 50% over\r\nsecond line',
    }, {
      severity: 'warning', code: 'near-budget',
      path: 'a,b:c%.png', message: 'plain: message, with % sign',
    }],
  };
  const [a, b] = formatGitHubAnnotations(r).split('\n');
  // Property values: % : , CR LF are encoded; the delimiters stay literal.
  assert.equal(a, '::error file=img/100%25%2Cdone%3Afinal.jpg,title=over-budget::'
    + 'img/100%25,done:final.jpg is 50%25 over%0D%0Asecond line');
  // Message data: only % CR LF are encoded, ":" and "," stay readable.
  assert.equal(b, '::warning file=a%2Cb%3Ac%25.png,title=near-budget::plain: message, with %25 sign');
});

test('formatGitHubAnnotations is empty for a clean result', () => {
  const r = checkImages([{ path: 'a.png', buffer: fx.pad(fx.png(10, 10), 1_000) }]);
  assert.equal(r.issues.length, 0);
  assert.equal(formatGitHubAnnotations(r), '');
});
