# How image-budget compares

Scope comparison, not a benchmark of competitors.

| | image-budget | Lighthouse CI | size-limit / bundlesize |
| --- | --- | --- | --- |
| Input | Asset folder / files | Served URL in headless Chrome | Bundle files |
| Measures | Bytes on disk, header dimensions, count | Transfer size, LCP, audits | JS/CSS bundle bytes (gzip/brotli) |
| Per-image budgets | Yes, per format | Via resource budgets/assertions | No (bundles, not images) |
| Display-size awareness | CSS width × DPR warnings | Yes, via audits | No |
| Baseline regression | JSON report diff, path-matched | Median-run assertions | Limit config in repo |
| Browser needed | No | Yes | No |
| Dependencies | 0 | Chrome + Lighthouse | npm packages |

Where the others are stronger, plainly: Lighthouse sees the real
page — responsive variants actually chosen, compression on the wire,
rendering impact — and no folder scan can substitute for that.
size-limit understands bundler output and gzip sizes for code.
image-budget's niche is earlier and narrower: the asset folder in
CI, in seconds, with per-format/count/total budgets, display-size
warnings, EXIF-aware dimensions and a baseline diff, before a
browser ever loads the page. Use it as the cheap gate; keep
Lighthouse for the truth about the page.
