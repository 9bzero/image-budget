import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as fx from './fixtures.js';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const run = (cwd, args = []) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' });

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'image-budget-'));
  mkdirSync(join(dir, 'assets', 'nested'), { recursive: true });
  mkdirSync(join(dir, 'node_modules', 'pkg'), { recursive: true });
  writeFileSync(join(dir, 'assets', 'hero.jpg'), fx.pad(fx.jpeg(1600, 900), 100_000));
  writeFileSync(join(dir, 'assets', 'nested', 'logo.png'), fx.pad(fx.png(200, 200), 20_000));
  writeFileSync(join(dir, 'assets', 'readme.txt'), 'not an image');
  // Must be ignored when scanning a directory:
  writeFileSync(join(dir, 'node_modules', 'pkg', 'huge.jpg'), fx.pad(fx.jpeg(10, 10), 900_000));
  return dir;
}

test('scans a directory recursively, skips node_modules and non-images', () => {
  const dir = setup();
  const r = run(dir, ['assets']);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /hero\.jpg/);
  assert.match(r.stdout, /logo\.png/);
  assert.match(r.stdout, /Total: 2 image\(s\)/);
  assert.ok(!r.stdout.includes('huge.jpg'));
});

test('exit 1 when over a custom budget or total', () => {
  const dir = setup();
  assert.equal(run(dir, ['assets', '--budget', 'jpg=50kb']).status, 1);
  assert.equal(run(dir, ['assets', '--total', '100kb']).status, 1);
  assert.equal(run(dir, ['assets', '--budget', 'jpg=150kb,png=50kb', '--total', '1mb']).status, 0);
});

test('--json output parses and carries dimensions', () => {
  const dir = setup();
  const r = run(dir, ['assets', '--json']);
  assert.equal(r.status, 0);
  const parsed = JSON.parse(r.stdout);
  const hero = parsed.files.find((f) => f.path.endsWith('hero.jpg'));
  assert.equal(hero.width, 1600);
  assert.equal(parsed.summary.totalSize, 120_000);
});

test('explicit file paths are checked even with odd extensions', () => {
  const dir = setup();
  writeFileSync(join(dir, 'photo.bin'), fx.jpeg(100, 100));
  const r = run(dir, ['photo.bin', '--json']);
  assert.equal(r.status, 0);
  assert.equal(JSON.parse(r.stdout).files[0].format, 'jpeg');
});

test('display-width flag surfaces oversized warnings; strict fails on them', () => {
  const dir = setup();
  const r = run(dir, ['assets/hero.jpg', '--display-width', '400']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /oversized-for-display/);
  assert.equal(run(dir, ['assets/hero.jpg', '--display-width', '400', '--strict']).status, 1);
});

test('--config file supplies budgets, flags override it', () => {
  const dir = setup();
  writeFileSync(join(dir, 'budget.json'), JSON.stringify({ budgets: { jpeg: '50kb' }, totalBudget: '1mb' }));
  assert.equal(run(dir, ['assets', '--config', 'budget.json']).status, 1);
  assert.equal(run(dir, ['assets', '--config', 'budget.json', '--budget', 'jpg=150kb']).status, 0);
});

test('exit 2 for missing paths, no images, bad sizes and unknown flags', () => {
  const dir = setup();
  assert.equal(run(dir, ['nope']).status, 2);
  mkdirSync(join(dir, 'empty'));
  assert.equal(run(dir, ['empty']).status, 2);
  assert.equal(run(dir, ['assets', '--total', 'lots']).status, 2);
  assert.equal(run(dir, ['--wat']).status, 2);
});

test('--help, --version and --quiet', () => {
  const dir = setup();
  assert.match(run(dir, ['--help']).stdout, /Exit codes/);
  assert.match(run(dir, ['--version']).stdout.trim(), /^\d+\.\d+\.\d+$/);
  const quiet = run(dir, ['assets', '--quiet']);
  assert.equal(quiet.status, 0);
  assert.match(quiet.stdout, /^Total:/);
  assert.equal(quiet.stdout.trim().split('\n').length, 1);
});

test('--format github prints annotations and keeps exit codes', () => {
  const dir = setup();
  // Clean run: no annotations, exit 0.
  const clean = run(dir, ['assets', '--format', 'github']);
  assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  assert.equal(clean.stdout, '');
  // Over budget: ::error annotation on the file, exit 1.
  const over = run(dir, ['assets', '--format', 'github', '--budget', 'jpg=50kb']);
  assert.equal(over.status, 1);
  assert.match(over.stdout, /^::error file=assets\/hero\.jpg,title=over-budget::assets\/hero\.jpg is /m);
  assert.ok(!over.stdout.includes('Total:'), 'annotations only, no text report');
  // Warning only (near budget): ::warning, exit 0 unless --strict.
  const warn = run(dir, ['assets/hero.jpg', '--format=github', '--budget', 'jpg=110kb']);
  assert.equal(warn.status, 0, warn.stdout);
  assert.match(warn.stdout, /^::warning file=assets\/hero\.jpg,title=near-budget::/m);
  assert.equal(run(dir, ['assets/hero.jpg', '--format', 'github', '--budget', 'jpg=110kb', '--strict']).status, 1);
  // Default text format and --json are unchanged.
  assert.match(run(dir, ['assets']).stdout, /Total: 2 image\(s\)/);
  assert.equal(JSON.parse(run(dir, ['assets', '--format', 'json']).stdout).summary.count, 2);
});

test('--format github escapes special characters in paths', () => {
  const dir = setup();
  writeFileSync(join(dir, 'assets', '100%,done:final.jpg'), fx.pad(fx.jpeg(10, 10), 300_000));
  const r = run(dir, ['assets/100%,done:final.jpg', '--format', 'github']);
  assert.equal(r.status, 1);
  assert.ok(r.stdout.startsWith(
    '::error file=assets/100%25%2Cdone%3Afinal.jpg,title=over-budget::assets/100%25,done:final.jpg is ',
  ), r.stdout);
});

test('--format rejects unknown values and --json conflicts with exit 2', () => {
  const dir = setup();
  assert.equal(run(dir, ['assets', '--format', 'gitlab']).status, 2);
  assert.equal(run(dir, ['assets', '--format']).status, 2);
  assert.equal(run(dir, ['assets', '--json', '--format', 'github']).status, 2);
  assert.equal(run(dir, ['assets', '--json', '--format', 'json']).status, 0);
  assert.match(run(dir, ['--help']).stdout, /--format <fmt>/);
});
