# image-budget

[![CI](https://github.com/9bzero/image-budget/actions/workflows/ci.yml/badge.svg)](https://github.com/9bzero/image-budget/actions/workflows/ci.yml) [![Release](https://img.shields.io/github/v/release/9bzero/image-budget)](https://github.com/9bzero/image-budget/releases) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Enforce size and dimension budgets on your web images — in CI, before a
4 MB hero photo ships.

Zero dependencies, Node ≥ 18. Dimensions are read by parsing image
**headers** directly (PNG, JPEG, WebP, GIF, SVG, AVIF/HEIC, BMP), so
nothing is decoded and scanning a large asset folder is fast. JPEG EXIF
orientation is honoured, so phone photos are judged by their displayed
dimensions, not their stored ones.

## Quick start

```bash
npx image-budget assets --display-width 800 --total 500kb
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
- run: npx image-budget public/images --format github --total 1.2mb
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
npx image-budget public/images --config budget.json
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

## Notes & limits

- Only headers are parsed: a file with a valid header and corrupt image
  data will pass the dimension checks. This is a budget tool, not an
  image validator.
- Animated GIF/WebP are flagged (`animated: true` in JSON) but frames
  are not counted.
- SVG dimensions come from `width`/`height` attributes or the `viewBox`;
  percentage-sized SVGs report no dimensions.

## Development

```bash
node --test   # fixtures are generated buffers — no binary files in the repo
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
