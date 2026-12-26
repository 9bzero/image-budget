# Are your web images within budget?

[![CI](https://github.com/9bzero/image-budget/actions/workflows/ci.yml/badge.svg)](https://github.com/9bzero/image-budget/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/9bzero/image-budget)](https://github.com/9bzero/image-budget/releases) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![Node >=18](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](package.json)

**Enforce size, count and dimension budgets on your web images — in
CI, before a 4 MB hero photo ships, and before this pull request
quietly makes last month's images heavier.**

- **Header-only, so fast:** dimensions are parsed from PNG, JPEG,
  WebP, GIF, SVG, AVIF/HEIC and BMP headers directly. Nothing is
  decoded; JPEG EXIF orientation is honoured, so phone photos are
  judged by displayed dimensions.
- **Budgets that match how pages fail:** per-format size, total page
  weight, image count, dimension caps, and oversized/undersized-for-
  display checks against CSS size × DPR.
- **Baseline regression gate:** commit a JSON report once, then fail
  CI when an image grows more than your allowance — no browser, no
  Lighthouse run.
- **Local-first:** zero dependencies, Node ≥ 18, GitHub Actions
  annotations that attach violations to the image file in the PR.

## 10-second demo

```bash
git clone https://github.com/9bzero/image-budget.git
cd image-budget
node src/cli.js path/to/assets --display-width 800 --total 500kb --max-count 20
node --test        # 47 tests
npm run benchmark  # labeled corpus, see below
```

Not published to npm yet, so clone-and-run is the supported install
path; do not assume an `npx image-budget` package is this project.

## Evidence, not adjectives

| Check | Published result |
| --- | ---: |
| Benchmark cases | 83 labeled header/budget cases |
| Exact matches | 83 / 83 |
| Issue-code precision / recall | 1.00 / 1.00 |
| Tests | 47 passing |
| Runtime dependencies | 0 |

Reproduce it: `npm run benchmark`. Fixtures are generated header
buffers in [`benchmark/`](benchmark/) — regression evidence, not a
claim about every file in the wild. How this relates to Lighthouse
CI and bundle-size tools, including where they are stronger:
[`docs/COMPARISON.md`](docs/COMPARISON.md).

## Quick start

```bash
image-budget assets --display-width 800 --total 500kb --max-count 20
```

```text
✗ assets/hero.jpg  jpeg  3000×2000  412 KB (201% of budget)
✓ assets/logo.png  png  800×800  96 KB (31% of budget)
✓ assets/icon.svg  svg  24×24  88 B (0% of budget)
✗ [over-budget] assets/hero.jpg is 412 KB, over the jpeg budget of 205 KB by 207 KB. Compress or resize it.
⚠ [oversized-for-display] assets/hero.jpg is 3000px wide but displayed at 800px CSS (1600px at 2x) — 1.9x more pixels than needed. Resize to ~1600px wide.
⚠ [undersized-for-display] assets/logo.png is 800px wide but displayed at 800px CSS (1600px at 2x); it will look soft on retina screens.
✗ [total-over-budget] Total image weight is 508 KB, over the 500 KB budget by 8.1 KB.
Total: 3 image(s), 508 KB of 500 KB budget. jpeg: 1 file(s), 412 KB · png: 1 file(s), 96 KB · svg: 1 file(s), 88 B
2 error(s), 2 warning(s).
```

Directories are scanned recursively (`node_modules` and `.git` are
skipped); explicit file paths are always checked, whatever their
extension.

## What it checks

| Code | Severity | Meaning |
|---|---|---|
| `over-budget` | error | File exceeds its per-format size budget |
| `near-budget` | warning | File is ≥ 80% of its budget |
| `total-over-budget` / `total-near-budget` | error / warning | Combined page weight vs `--total` |
| `oversized-for-display` | warning | Intrinsic size far exceeds display size × DPR — wasted pixels |
| `undersized-for-display` | warning | Too small for the display size × DPR — will look soft |
| `too-wide` / `too-tall` | warning | Exceeds `--max-width` / `--max-height` |
| `extension-mismatch` | warning | Named `.png` but contains JPEG data (wrong `Content-Type` risk) |
| `empty-file` / `unrecognized-format` / `truncated` | error | Broken or mislabelled assets |
| `svg-no-dimensions` | warning | SVG without width/height/viewBox (layout-shift risk) |
| `too-many-images` | error | More images than `--max-count` |
| `grew-since-baseline` / `total-grew-since-baseline` | error | Image (or total) grew past `--max-growth` vs the baseline report |
| `new-image` | warning | Image not present in the baseline (intended, or accidental?) |

### Baseline regression (`--baseline`)

Budgets catch images that are too big in absolute terms; a baseline
catches the pull request that makes them heavier than they were.
Write one once, commit it, then compare in CI:

```bash
image-budget public/images --write-baseline image-baseline.json
# later, in CI:
image-budget public/images --baseline image-baseline.json --max-growth 10%
```

Growth over the allowance (default 10%, ignoring changes under 1 KiB)
fails with `grew-since-baseline`; brand-new images warn as
`new-image` so they are a decision, not an accident. Paths are
matched exactly, so run both sides from the same directory — a
renamed file reads as one removal plus one new image. In the
library: `checkImages(files, { baseline, maxGrowthRatio })` or
`compareBaseline(current, baseline)` standalone.

### AI-image metadata audit (`--ai-audit`)

`image-budget --ai-audit` (library: `auditAiImageMetadata(buffer)`, or
`checkImages(files, { aiAudit: true })`) scans the bytes you already
pass in for AI-generation metadata signals: C2PA Content Credentials,
XMP `digitalSourceType` (`trainedAlgorithmicMedia`), Stable
Diffusion-style parameter blocks, known generator names, PNG text
chunks, XMP/EXIF software tags, and common generator canvas sizes.
Each file gets `aiAudit: { verdict, signals, disclaimer }`; it never
affects budgets or the exit code.

This is a heuristic metadata scan, **not proof**: metadata is trivially
stripped or forged, so signals are evidence to review and their absence
proves nothing about how an image was made.

Default budgets: jpeg/webp/heic 200 KiB · png/bmp 300 KiB · avif
150 KiB · gif 500 KiB · svg 50 KiB.

## CLI

```text
image-budget [paths...] [options]     (default path: current directory)

  --budget <fmt>=<size>  per-format budget, repeatable/comma list
                         e.g. --budget jpg=150kb,png=250kb,svg=30kb
                         a bare size (--budget 200kb) applies to all formats
  --total <size>         combined page-weight budget, e.g. --total 1.5mb
  --max-width <px>       warn about images wider than this
  --max-height <px>      warn about images taller than this
  --display-width <px>   CSS width images are shown at
  --display-height <px>  CSS height images are shown at
  --dpr <n>              device pixel ratio to serve (default: 2)
  --config <path>        JSON config file (flags override it)
  --format <fmt>         output format: text (default), json, or github
  --json                 print the full result as JSON (same as --format json)
  --max-count <n>        maximum number of images
  --baseline <path>      previous JSON report to regression-check against
  --max-growth <pct>     allowed growth vs baseline (default 10%)
  --write-baseline <p>   write this run's JSON report as a baseline
  --strict               warnings also fail
  --quiet                print only the summary line on success
```

Sizes accept `kb`/`mb` (decimal, ×1000) and `kib`/`mib` (binary, ×1024).

Exit codes: **0** within budget · **1** over budget / issues ·
**2** usage or IO error.

### GitHub Actions

With `--format github`, each violation is printed as a workflow-command
annotation (`::error` for errors, `::warning` for warnings), so it is
attached to the image file in the Actions log and on pull requests
instead of scrolling by as plain text. Special characters in paths and
messages are escaped per the workflow-command spec. Exit codes are
unchanged, and a clean run prints nothing.

```yaml
- uses: actions/checkout@v4
- uses: actions/setup-node@v4
  with:
    node-version: 20
- run: node image-budget/src/cli.js public/images --format github --total 1.2mb --baseline image-baseline.json
```

```text
::error file=public/images/hero.jpg,title=over-budget::public/images/hero.jpg is 412 KB, over the jpeg budget of 205 KB by 207 KB. Compress or resize it.
::warning file=public/images/logo.png,title=near-budget::public/images/logo.png is 170 KB, 83% of the png budget (205 KB).
::error title=total-over-budget::Total image weight is 582 KB, over the 500 KB budget by 82 KB.
```

Config file example ([`examples/budget.json`](examples/budget.json)):

```json
{
  "budgets": { "jpeg": "180kb", "png": "250kb", "webp": "150kb", "svg": "30kb" },
  "totalBudget": "1.2mb",
  "maxWidth": 2560,
  "displayWidth": 800,
  "dpr": 2
}
```

```bash
image-budget public/images --config budget.json
```

## Library

```js
import { checkImages, parseImageHeader } from 'image-budget';

parseImageHeader(buffer);
// { format: 'jpeg', width: 4000, height: 3000, progressive: false,
//   orientation: 6, displayWidth: 3000, displayHeight: 4000 }

const result = checkImages(
  [{ path: 'hero.jpg', buffer }, { path: 'logo.png', size: 96_000 }],
  { budgets: { jpeg: '180kb' }, totalBudget: '1mb', displayWidth: 800 },
);
if (!result.ok) console.error(result.issues);
console.log(result.summary); // counts, totalSize, byFormat, largest, …
```

`parseSize`, `formatBytes`, `formatFromPath`, `formatReport`,
`formatGitHubAnnotations` and `exitCodeFor` are also exported, with TypeScript declarations included.

## FAQ

**Why not just Lighthouse CI?** Lighthouse measures what a browser
actually loads for a URL — transfer size, LCP, real optimisation
opportunities — and is stronger there. It also needs a served build
and headless Chrome. image-budget is the cheap pre-check on the asset
folder itself: no browser, seconds in CI, and it sees images no page
references yet. They compose well.

**Does it compress or resize anything?** No, deliberately. It
reports; your existing pipeline (sharp, Squoosh, the framework's
image component) fixes. A checker that also rewrites files is harder
to trust in CI.

**What counts as "size"?** Bytes on disk. If your CDN serves WebP/
AVIF variants or gzip/brotli for SVG, budget the files you ship, or
set per-format budgets to match the served variants.

**Baseline or budgets — which one?** Both. Budgets stop the first
4 MB hero; the baseline stops the slow creep no single budget catches.

## Honest limits

- Only headers are parsed: a file with a valid header and corrupt image
  data will pass the dimension checks. This is a budget tool, not an
  image validator.
- Animated GIF/WebP are flagged (`animated: true` in JSON) but frames
  are not counted.
- SVG dimensions come from `width`/`height` attributes or the `viewBox`;
  percentage-sized SVGs report no dimensions.
- Baseline matching is by exact path; renames look like remove + add.
- The AI-metadata audit is a heuristic signal scan, never proof of
  how an image was made.

## Development

```bash
node --test   # fixtures are generated buffers — no binary files in the repo
npm run benchmark
```

## License

MIT

## Related tools

Part of a small local-first toolkit for Arabic AI workflows:

- [arabic-prompt-check](https://github.com/9bzero/arabic-prompt-check) — lint Arabic prompts before they reach a model.
- [ai-output-validator](https://github.com/9bzero/ai-output-validator) — validate structured model output and flag leaks.
- [rag-eval-lite](https://github.com/9bzero/rag-eval-lite) — measure retrieval quality locally.
- [rtl-check](https://github.com/9bzero/rtl-check) — catch Arabic/BiDi and RTL CSS problems.
- [env-check](https://github.com/9bzero/env-check) — validate environment and LLM configuration safely.
