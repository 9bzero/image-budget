# Changelog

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
