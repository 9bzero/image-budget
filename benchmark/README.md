# Benchmark

A small, synthetic, reproducible corpus — regression evidence, not a
claim about every image file in the wild.

## Corpus

83 labeled cases in `cases.json`:

- Header parsing across PNG, JPEG (incl. progressive and EXIF
  orientation), WebP (lossy/lossless/extended, animated), GIF
  (animated), SVG (attributes/viewBox/none), AVIF/HEIC and BMP at
  six dimension pairs, with expected format and dimensions.
- Truncated headers that must error, and non-images that must not parse.
- Budget checks with exact expected issue codes: over/near budget,
  total weight, extension mismatch, display-size warnings, count
  budget, baseline growth/new/clean, empty files.

Fixtures are generated buffers (`tests/fixtures.js`): valid headers,
no real image data, because the tool only parses headers. That is
also the limit — corrupt pixel data is out of scope by design.

## Run

```bash
npm run benchmark                 # prints metrics + median timing
node benchmark/run.mjs --write    # refresh results.json
```

## Current snapshot

| Metric | Result |
| --- | ---: |
| Cases | 83 |
| Exact matches | 83 |
| Issue-code precision / recall | 1.00 / 1.00 |

A stronger corpus would add real-world files (camera JPEGs with
large EXIF, odd SVG exports, truncated downloads) with labels from a
reference decoder. Small synthetic reproducers are the most useful
contribution.
