# Changelog

## 0.3.0

- Baseline regression checks (`--baseline <report.json>`,
  `--write-baseline <path>`, `--max-growth <pct>`,
  `compareBaseline()`, `checkImages({ baseline })`): images that grew
  past the allowance since a committed JSON report fail CI, new
  images warn, removals and total delta are summarised.
- Image-count budget (`--max-count`, `maxCount`) with
  `too-many-images`.
- Published benchmark corpus (`benchmark/`, 83 labeled cases) with a
  reproducible runner; README rewritten around the budget question
  with an evidence table, FAQ and honest limits; `docs/COMPARISON.md`.
- AI-image metadata audit (`--ai-audit`, `auditAiImageMetadata()`,
  `checkImages({ aiAudit: true })`): heuristic local scan for C2PA
  Content Credentials, XMP digitalSourceType, generator parameter
  blocks/names, PNG text chunks and common generator dimensions.
  Signals are evidence to review, never proof; budgets and exit codes
  are unaffected.

## 0.2.0

- `--format github` prints each violation as a GitHub Actions
  workflow-command annotation (`::error file=<path>,title=<rule>::…`,
  `::warning` for warnings), with spec-compliant escaping of `%`, CR/LF
  in messages and additionally `:` and `,` in property values, so
  violations annotate the image files in Actions logs and pull
  requests. `--format text` (default) and `--format json` / `--json`
  are unchanged, as are the exit codes; a clean github-format run
  prints nothing. Also available in the library as
  `formatGitHubAnnotations(result)`.

## 0.1.0

- Initial release.
- Zero-dependency header parsing for PNG, JPEG (incl. progressive and
  EXIF orientation), WebP (lossy/lossless/extended), GIF, SVG
  (width/height/viewBox), AVIF/HEIC (`ispe` box) and BMP.
- Per-format size budgets with near-budget warnings, total page-weight
  budget, dimension caps, oversized/undersized-for-display checks with
  DPR, extension-mismatch, empty/truncated/unrecognized detection.
- Recursive directory scanning, JSON config file, `--json`, `--strict`,
  `--quiet`. Exit codes 0/1/2.

## [Unreleased]

### Added

- Community and package metadata: contribution and security guides, issue and pull-request templates, README badges, related-tool links, and npm-ready repository metadata.
