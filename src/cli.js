#!/usr/bin/env node
import { readFileSync, writeFileSync, readdirSync, statSync, openSync, readSync, closeSync } from 'node:fs';
import { join, extname } from 'node:path';
import { checkImages, formatReport, formatGitHubAnnotations, exitCodeFor, parseSize } from './index.js';

const HELP = `image-budget — size and dimension budgets for web images

Usage:
  image-budget [paths...] [options]     (default path: current directory)

Directories are scanned recursively (node_modules and .git are skipped).
Dimensions are read from PNG/JPEG/WebP/GIF/SVG/AVIF/HEIC/BMP headers —
nothing is decoded, so it is fast even on large folders.

Options:
  --budget <fmt>=<size>  per-format budget, repeatable/comma list
                         e.g. --budget jpg=150kb,png=250kb,svg=30kb
                         a bare size (--budget 200kb) applies to all formats
  --total <size>         combined page-weight budget, e.g. --total 1.5mb
  --max-width <px>       warn about images wider than this
  --max-height <px>      warn about images taller than this
  --display-width <px>   CSS width images are shown at (oversize/undersize checks)
  --display-height <px>  CSS height images are shown at
  --dpr <n>              device pixel ratio to serve (default: 2)
  --config <path>        JSON config: {budgets,totalBudget,maxWidth,displayWidth,dpr,...}
  --format <fmt>         output format: text (default), json, or github
                         (GitHub Actions ::error/::warning annotations)
  --json                 print the full result as JSON (same as --format json)
  --strict               warnings also fail (exit 1)
  --ai-audit             heuristic AI-generation metadata scan (C2PA/XMP/PNG text; not proof)
  --max-count <n>        maximum number of images
  --baseline <path>      previous --format json report to regression-check
                         against (grown/new images, total growth)
  --max-growth <pct>     allowed growth vs baseline, e.g. 10 or 10% (default 10)
  --write-baseline <p>   write this run's JSON report to <p> as a baseline
  --quiet                print only the summary line on success
  -h, --help             show this help
  -v, --version          show version

Default budgets: jpeg/webp/heic 200 KiB, png/bmp 300 KiB, avif 150 KiB,
gif 500 KiB, svg 50 KiB. Sizes accept kb/mb (decimal) and kib/mib (binary).

Exit codes: 0 = within budget, 1 = over budget / issues, 2 = usage or IO error.`;

const IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.avif', '.heic', '.heif', '.bmp']);
const SKIP_DIRS = new Set(['node_modules', '.git']);

function fail(message) {
  console.error(`image-budget: ${message}`);
  console.error('Run "image-budget --help" for usage.');
  process.exit(2);
}

function parseArgs(argv) {
  const opts = { paths: [], budgets: {}, json: false, format: undefined, strict: false, quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.indexOf('=');
    const flag = arg.startsWith('--') && eq !== -1 ? arg.slice(0, eq) : arg;
    const inline = arg.startsWith('--') && eq !== -1 ? arg.slice(eq + 1) : undefined;
    const take = () => {
      if (inline !== undefined) return inline;
      if (i + 1 >= argv.length) fail(`${flag} needs a value`);
      return argv[++i];
    };
    const takeNumber = () => {
      const n = Number(take());
      if (!Number.isFinite(n) || n <= 0) fail(`${flag} expects a positive number`);
      return n;
    };
    switch (flag) {
      case '-h': case '--help': console.log(HELP); process.exit(0); break;
      case '-v': case '--version': {
        const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
        console.log(pkg.version);
        process.exit(0);
        break;
      }
      case '--json': opts.json = true; break;
      case '--format': opts.format = take(); break;
      case '--strict': opts.strict = true; break;
      case '--ai-audit': opts.aiAudit = true; break;
      case '--max-count': opts.maxCount = takeNumber(); break;
      case '--baseline': opts.baselinePath = take(); break;
      case '--write-baseline': opts.writeBaseline = take(); break;
      case '--max-growth': {
        const raw = take().replace(/%$/, '');
        const pct = Number(raw);
        if (!Number.isFinite(pct) || pct < 0) fail(`--max-growth expects a percentage, got "${raw}"`);
        opts.maxGrowthRatio = pct / 100;
        break;
      }
      case '--quiet': opts.quiet = true; break;
      case '--total': opts.totalBudget = take(); break;
      case '--max-width': opts.maxWidth = takeNumber(); break;
      case '--max-height': opts.maxHeight = takeNumber(); break;
      case '--display-width': opts.displayWidth = takeNumber(); break;
      case '--display-height': opts.displayHeight = takeNumber(); break;
      case '--dpr': opts.dpr = takeNumber(); break;
      case '--config': opts.config = take(); break;
      case '--budget': {
        for (const part of take().split(',')) {
          const at = part.indexOf('=');
          if (at === -1) opts.defaultBudget = part.trim();
          else opts.budgets[part.slice(0, at).trim()] = part.slice(at + 1).trim();
        }
        break;
      }
      default:
        if (arg.startsWith('-')) fail(`unknown option "${arg}"`);
        opts.paths.push(arg);
    }
  }
  if (opts.paths.length === 0) opts.paths = ['.'];
  return opts;
}

function collect(path, out) {
  let st;
  try {
    st = statSync(path);
  } catch (err) {
    fail(`cannot access ${path}: ${err.code === 'ENOENT' ? 'no such file or directory' : err.message}`);
  }
  if (st.isDirectory()) {
    for (const name of readdirSync(path).sort()) {
      if (SKIP_DIRS.has(name)) continue;
      collect(join(path, name), out);
    }
  } else if (st.isFile()) {
    out.push({ path, size: st.size, explicit: false });
  }
}

/** Read enough of the head for a header; retry larger for JPEGs with big EXIF blocks. */
function readHead(path, size) {
  const limit = Math.min(size, 1024 * 1024);
  const buf = Buffer.alloc(limit);
  const fd = openSync(path, 'r');
  try {
    readSync(fd, buf, 0, limit, 0);
  } finally {
    closeSync(fd);
  }
  return buf;
}

const opts = parseArgs(process.argv.slice(2));

let config = {};
if (opts.config) {
  try {
    config = JSON.parse(readFileSync(opts.config, 'utf8'));
  } catch (err) {
    fail(`cannot read config ${opts.config}: ${err.message}`);
  }
}
const { config: _ignored, paths, json, quiet, format: formatFlag,
  baselinePath, writeBaseline, ...flagOpts } = opts;
const format = formatFlag ?? config.format ?? (json ? 'json' : 'text');
if (!['text', 'json', 'github'].includes(format)) {
  fail(`unknown --format "${format}" (expected text, json or github)`);
}
if (json && format !== 'json') fail('--json cannot be combined with --format ' + format);
const { format: _configFormat, ...configOpts } = config;
const checkOpts = {
  ...configOpts,
  ...Object.fromEntries(Object.entries(flagOpts).filter(([, v]) => v !== undefined)),
  budgets: { ...(configOpts.budgets ?? {}), ...opts.budgets },
};
// Validate sizes early so a typo is a usage error, not a stack trace.
try {
  for (const v of Object.values(checkOpts.budgets)) parseSize(v);
  if (checkOpts.totalBudget !== undefined) parseSize(checkOpts.totalBudget);
  if (checkOpts.defaultBudget !== undefined) parseSize(checkOpts.defaultBudget);
} catch (err) {
  fail(err.message);
}

const found = [];
for (const p of paths) {
  let st;
  try { st = statSync(p); } catch { fail(`cannot access ${p}: no such file or directory`); }
  if (st.isFile()) found.push({ path: p, size: st.size, explicit: true });
  else collect(p, found);
}
const images = found.filter((f) => f.explicit || IMAGE_EXTS.has(extname(f.path).toLowerCase()));
if (images.length === 0) fail(`no image files found under: ${paths.join(', ')}`);

const files = images.map((f) => ({ path: f.path, size: f.size, buffer: readHead(f.path, f.size) }));
if (baselinePath) {
  try {
    checkOpts.baseline = JSON.parse(readFileSync(baselinePath, 'utf8'));
  } catch (err) {
    fail(`cannot read baseline ${baselinePath}: ${err.message}`);
  }
  if (!Array.isArray(checkOpts.baseline?.files)) {
    fail(`baseline ${baselinePath} is not an image-budget JSON report (no files array)`);
  }
}
const result = checkImages(files, checkOpts);
if (writeBaseline) {
  // Store the report without baseline-comparison issues, so the next
  // run compares against sizes, not against its own warnings.
  const { baseline: _b, ...summary } = result.summary;
  const stored = {
    ...result,
    issues: result.issues.filter((i) => !i.code.includes('baseline') && i.code !== 'new-image'),
    summary,
  };
  try {
    writeFileSync(writeBaseline, JSON.stringify(stored, null, 2) + '\n');
  } catch (err) {
    fail(`cannot write baseline ${writeBaseline}: ${err.message}`);
  }
}

if (format === 'json') {
  console.log(JSON.stringify(result, null, 2));
} else if (format === 'github') {
  const annotations = formatGitHubAnnotations(result);
  if (annotations) console.log(annotations);
} else if (quiet && result.ok) {
  const lines = formatReport(result).split('\n');
  console.log(lines[lines.length - 2]);
} else {
  const color = process.stdout.isTTY && !process.env.NO_COLOR;
  console.log(formatReport(result, { color }));
}
process.exit(exitCodeFor(result));
