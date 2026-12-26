// image-budget — size/dimension budgets for web image assets.
// Zero dependencies: dimensions are read by parsing PNG, JPEG, WebP,
// GIF, SVG, AVIF/HEIC and BMP headers directly. No image is decoded.

export const DEFAULT_BUDGETS = Object.freeze({
  jpeg: 200 * 1024,
  png: 300 * 1024,
  webp: 200 * 1024,
  avif: 150 * 1024,
  heic: 200 * 1024,
  gif: 500 * 1024,
  svg: 50 * 1024,
  bmp: 300 * 1024,
});

const EXT_FORMAT = {
  jpg: 'jpeg', jpeg: 'jpeg', png: 'png', webp: 'webp', gif: 'gif',
  svg: 'svg', avif: 'avif', heic: 'heic', heif: 'heic', bmp: 'bmp',
};

export function normalizeFormat(name) {
  if (!name) return null;
  const lower = String(name).toLowerCase().replace(/^\./, '');
  return EXT_FORMAT[lower] ?? lower;
}

export function formatFromPath(path) {
  const m = String(path).toLowerCase().match(/\.([a-z0-9]+)(?:\?.*)?$/);
  return m ? (EXT_FORMAT[m[1]] ?? null) : null;
}

/** "200kb" -> 200000, "200kib" -> 204800, "1.5mb", "512b", 4096 -> 4096. */
export function parseSize(input) {
  if (typeof input === 'number') {
    if (!Number.isFinite(input) || input < 0) throw new TypeError(`Invalid size: ${input}`);
    return Math.round(input);
  }
  const m = String(input).trim().toLowerCase().match(/^([\d.]+)\s*(b|kb|mb|gb|kib|mib|gib|k|m|g)?$/);
  if (!m) throw new TypeError(`Invalid size: "${input}" (examples: 200kb, 1.5mb, 512kib, 4096)`);
  const mult = {
    b: 1, kb: 1e3, mb: 1e6, gb: 1e9, k: 1e3, m: 1e6, g: 1e9,
    kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3,
  }[m[2] ?? 'b'];
  return Math.round(parseFloat(m[1]) * mult);
}

export function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return '—';
  if (bytes < 1000) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let n = bytes;
  let u = -1;
  do { n /= 1000; u++; } while (n >= 1000 && u < units.length - 1);
  return `${n >= 100 ? Math.round(n) : n.toFixed(1).replace(/\.0$/, '')} ${units[u]}`;
}

// ---------------------------------------------------------------- headers

function truncated(format) {
  const err = new Error(`${format} file is truncated or corrupt (header incomplete)`);
  err.code = 'truncated';
  err.format = format;
  return err;
}

const u16be = (b, o) => (b[o] << 8) | b[o + 1];
const u32be = (b, o) => b[o] * 2 ** 24 + (b[o + 1] << 16) + (b[o + 2] << 8) + b[o + 3];
const u16le = (b, o) => b[o] | (b[o + 1] << 8);
const u32le = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const ascii = (b, o, len) => String.fromCharCode(...b.subarray(o, o + len));

function parsePng(b) {
  if (b.length < 33) throw truncated('png');
  if (ascii(b, 12, 4) !== 'IHDR') throw truncated('png');
  const width = u32be(b, 16);
  const height = u32be(b, 20);
  if (!width || !height) throw truncated('png');
  return { format: 'png', width, height, bitDepth: b[24], colorType: b[25] };
}

function parseGif(b) {
  if (b.length < 13) throw truncated('gif');
  const width = u16le(b, 6);
  const height = u16le(b, 8);
  if (!width || !height) throw truncated('gif');
  // A second image descriptor / NETSCAPE2.0 block implies animation;
  // a cheap scan is enough for a report flag.
  const text = ascii(b, 0, Math.min(b.length, 65536));
  return { format: 'gif', width, height, animated: text.includes('NETSCAPE2.0') };
}

const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

function parseJpeg(b) {
  let offset = 2; // skip SOI
  let orientation = null;
  while (offset < b.length) {
    if (b[offset] !== 0xff) throw truncated('jpeg');
    let marker = b[offset + 1];
    while (marker === 0xff) { offset++; marker = b[offset + 1]; } // padding
    if (marker === undefined) throw truncated('jpeg');
    if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS: no SOF found
    if (marker >= 0xd0 && marker <= 0xd8 || marker === 0x01) { offset += 2; continue; }
    if (offset + 4 > b.length) throw truncated('jpeg');
    const segLen = u16be(b, offset + 2);
    if (segLen < 2) throw truncated('jpeg');
    if (JPEG_SOF.has(marker)) {
      if (offset + 9 > b.length) throw truncated('jpeg');
      const height = u16be(b, offset + 5);
      const width = u16be(b, offset + 7);
      if (!width || !height) throw truncated('jpeg');
      const swap = orientation >= 5 && orientation <= 8;
      return {
        format: 'jpeg', width, height,
        progressive: marker === 0xc2,
        ...(orientation ? { orientation, displayWidth: swap ? height : width, displayHeight: swap ? width : height } : {}),
      };
    }
    if (marker === 0xe1 && offset + 10 <= b.length && ascii(b, offset + 4, 4) === 'Exif') {
      orientation = exifOrientation(b.subarray(offset + 10, offset + 2 + segLen)) ?? orientation;
    }
    offset += 2 + segLen;
  }
  throw truncated('jpeg');
}

/** Minimal TIFF IFD0 walk for the Orientation tag (0x0112). */
function exifOrientation(tiff) {
  try {
    if (tiff.length < 8) return null;
    const le = ascii(tiff, 0, 2) === 'II';
    if (!le && ascii(tiff, 0, 2) !== 'MM') return null;
    const u16 = le ? u16le : u16be;
    const u32 = le ? u32le : u32be;
    const ifd = u32(tiff, 4);
    if (ifd + 2 > tiff.length) return null;
    const count = u16(tiff, ifd);
    for (let i = 0; i < count; i++) {
      const entry = ifd + 2 + i * 12;
      if (entry + 12 > tiff.length) return null;
      if (u16(tiff, entry) === 0x0112) return u16(tiff, entry + 8);
    }
  } catch { /* orientation is best-effort */ }
  return null;
}

function parseWebp(b) {
  if (b.length < 21) throw truncated('webp');
  const chunk = ascii(b, 12, 4);
  if (chunk === 'VP8X') {
    if (b.length < 30) throw truncated('webp');
    const width = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
    const height = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
    return { format: 'webp', width, height, variant: 'extended', animated: Boolean(b[20] & 0x02) };
  }
  if (chunk === 'VP8L') {
    if (b.length < 25 || b[20] !== 0x2f) throw truncated('webp');
    const bits = u32le(b, 21);
    return {
      format: 'webp',
      width: 1 + (bits & 0x3fff),
      height: 1 + ((bits >> 14) & 0x3fff),
      variant: 'lossless',
    };
  }
  if (chunk === 'VP8 ') {
    if (b.length < 30) throw truncated('webp');
    // Frame tag (3) + start code 9d 01 2a (3), then 14-bit dims with scale bits.
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) throw truncated('webp');
    return {
      format: 'webp',
      width: u16le(b, 26) & 0x3fff,
      height: u16le(b, 28) & 0x3fff,
      variant: 'lossy',
    };
  }
  throw truncated('webp');
}

function parseBmp(b) {
  if (b.length < 26) throw truncated('bmp');
  const dibSize = u32le(b, 14);
  if (dibSize === 12) { // BITMAPCOREHEADER
    return { format: 'bmp', width: u16le(b, 18), height: u16le(b, 20) };
  }
  const width = u32le(b, 18) | 0;
  const height = Math.abs(u32le(b, 22) | 0); // negative = top-down
  if (!width || !height) throw truncated('bmp');
  return { format: 'bmp', width, height };
}

function parseAvif(b) {
  // ftyp brand decides avif vs heic; dimensions live in the ispe box.
  const brand = ascii(b, 8, 4);
  const format = /^(heic|heix|hevc|mif1|msf1)$/.test(brand) ? 'heic' : 'avif';
  for (let i = 0; i + 16 <= b.length; i++) {
    if (ascii(b, i, 4) === 'ispe') {
      const width = u32be(b, i + 8);  // skip version/flags
      const height = u32be(b, i + 12);
      if (width && height) return { format, width, height };
    }
  }
  throw truncated(format);
}

function parseSvg(b) {
  const text = new TextDecoder().decode(b.subarray(0, 65536));
  const tag = text.match(/<svg\b([^>]*)>/i);
  if (!tag) return null;
  const attrs = tag[1];
  const num = (name) => {
    const m = attrs.match(new RegExp(`\\b${name}\\s*=\\s*["']([\\d.]+)(px)?["']`, 'i'));
    return m ? parseFloat(m[1]) : null;
  };
  let width = num('width');
  let height = num('height');
  const viewBox = attrs.match(/viewBox\s*=\s*["']([\d.\s,-]+)["']/i);
  if (viewBox) {
    const parts = viewBox[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      if (width === null && height === null) { width = parts[2]; height = parts[3]; }
      else if (width !== null && height === null) height = Math.round(width * parts[3] / parts[2]);
      else if (height !== null && width === null) width = Math.round(height * parts[2] / parts[3]);
    }
  }
  return { format: 'svg', width: width ? Math.round(width) : null, height: height ? Math.round(height) : null };
}

/**
 * Read format + dimensions from image bytes without decoding.
 * Returns null for unrecognised data; throws an Error with
 * `code: 'truncated'` when the format is recognised but the header
 * is incomplete/corrupt.
 */
export function parseImageHeader(input) {
  const b = input instanceof Uint8Array ? input : new Uint8Array(input ?? []);
  if (b.length < 2) return null;
  if (b[0] === 0x89 && ascii(b, 1, 3) === 'PNG') return parsePng(b);
  if (b[0] === 0xff && b[1] === 0xd8) return parseJpeg(b);
  if (ascii(b, 0, 4) === 'GIF8') return parseGif(b);
  if (ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return parseWebp(b);
  if (ascii(b, 0, 2) === 'BM') return parseBmp(b);
  if (b.length >= 12 && ascii(b, 4, 4) === 'ftyp') return parseAvif(b);
  // SVG is text: allow leading whitespace / XML declaration / comments.
  const head = new TextDecoder().decode(b.subarray(0, 1024)).trimStart();
  if (head.startsWith('<')) return parseSvg(b);
  return null;
}

// ---------------------------------------------------------------- checking

function normalizeBudgets(budgets = {}) {
  const out = {};
  for (const [k, v] of Object.entries(budgets)) {
    out[normalizeFormat(k)] = parseSize(v);
  }
  return out;
}

/**
 * Check image files against budgets.
 *
 * @param {Array<{path:string, size?:number, buffer?:Uint8Array,
 *   format?:string, width?:number, height?:number}>} files
 * @param {object} [opts]
 * @param {Record<string, number|string>} [opts.budgets] per-format byte budgets (merged over defaults)
 * @param {number|string} [opts.defaultBudget] budget for formats without one
 * @param {number|string} [opts.totalBudget]   combined page-weight budget
 * @param {number} [opts.warnRatio]  warn when size >= budget * ratio (default 0.8)
 * @param {number} [opts.maxWidth] / [opts.maxHeight]  dimension caps (warning)
 * @param {number} [opts.displayWidth] / [opts.displayHeight] CSS px the image is shown at
 * @param {number} [opts.dpr]        device pixel ratio to serve (default 2)
 * @param {number} [opts.oversizeRatio] warn when intrinsic > needed * ratio (default 1.5)
 * @param {boolean} [opts.strict]    warnings also make the result not-ok
 * @param {boolean} [opts.aiAudit]   attach heuristic AI-metadata audit per file (never affects ok/budgets)
 * @param {number} [opts.maxCount]   maximum number of images (error when exceeded)
 * @param {object} [opts.baseline]   previous checkImages() result (or {files:[{path,size}]})
 *                                   to regression-check against
 * @param {number} [opts.maxGrowthRatio] allowed per-file/total growth vs baseline (default 0.1 = 10%)
 * @param {number} [opts.minGrowthBytes] ignore growth below this many bytes (default 1024)
 */
export function checkImages(files, opts = {}) {
  const budgets = { ...DEFAULT_BUDGETS, ...normalizeBudgets(opts.budgets) };
  const defaultBudget = opts.defaultBudget !== undefined ? parseSize(opts.defaultBudget) : null;
  const totalBudget = opts.totalBudget !== undefined && opts.totalBudget !== null ? parseSize(opts.totalBudget) : null;
  const warnRatio = opts.warnRatio ?? 0.8;
  const dpr = opts.dpr ?? 2;
  const oversizeRatio = opts.oversizeRatio ?? 1.5;

  const issues = [];
  const results = [];
  const byFormat = {};
  let totalSize = 0;

  for (const file of files) {
    const path = file.path ?? file.name ?? '(unnamed)';
    const size = file.size ?? file.buffer?.length ?? 0;
    totalSize += size;
    let format = normalizeFormat(file.format) ?? formatFromPath(path);
    let width = file.width ?? null;
    let height = file.height ?? null;
    let meta = {};

    if (size === 0) {
      issues.push({ severity: 'error', code: 'empty-file', path, message: `${path} is empty (0 bytes).` });
    }

    if (file.buffer) {
      try {
        const parsed = parseImageHeader(file.buffer);
        if (!parsed) {
          issues.push({ severity: 'error', code: 'unrecognized-format', path, message: `${path}: could not recognise the image format from its contents.` });
          format = formatFromPath(path);
        } else {
          const extFormat = formatFromPath(path);
          if (extFormat && extFormat !== parsed.format) {
            issues.push({ severity: 'warning', code: 'extension-mismatch', path, message: `${path} is named .${path.split('.').pop()} but contains ${parsed.format} data. Rename it so servers send the right Content-Type.` });
          }
          format = parsed.format;
          width = parsed.displayWidth ?? parsed.width;
          height = parsed.displayHeight ?? parsed.height;
          meta = parsed;
        }
      } catch (err) {
        issues.push({ severity: 'error', code: 'truncated', path, message: `${path}: ${err.message}.` });
        format = err.format ?? format;
      }
    } else if (!format) {
      issues.push({ severity: 'warning', code: 'unknown-format', path, message: `${path}: unknown image type; no budget applied.` });
    }

    const budget = (format && budgets[format]) ?? defaultBudget;
    let ratio = null;
    if (budget && size > 0) {
      ratio = size / budget;
      if (size > budget) {
        issues.push({
          severity: 'error', code: 'over-budget', path,
          message: `${path} is ${formatBytes(size)}, over the ${format} budget of ${formatBytes(budget)} by ${formatBytes(size - budget)}. Compress or resize it${format === 'png' ? ' (photos usually belong in JPEG/WebP/AVIF)' : ''}.`,
        });
      } else if (ratio >= warnRatio) {
        issues.push({
          severity: 'warning', code: 'near-budget', path,
          message: `${path} is ${formatBytes(size)}, ${Math.round(ratio * 100)}% of the ${format} budget (${formatBytes(budget)}).`,
        });
      }
    }

    if (width && opts.maxWidth && width > opts.maxWidth) {
      issues.push({ severity: 'warning', code: 'too-wide', path, message: `${path} is ${width}px wide, over the ${opts.maxWidth}px cap.` });
    }
    if (height && opts.maxHeight && height > opts.maxHeight) {
      issues.push({ severity: 'warning', code: 'too-tall', path, message: `${path} is ${height}px tall, over the ${opts.maxHeight}px cap.` });
    }

    if (width && opts.displayWidth && format !== 'svg') { // SVG scales, never undersized
      const needed = Math.round(opts.displayWidth * dpr);
      if (width > needed * oversizeRatio) {
        issues.push({
          severity: 'warning', code: 'oversized-for-display', path,
          message: `${path} is ${width}px wide but displayed at ${opts.displayWidth}px CSS (${needed}px at ${dpr}x) — ${(width / needed).toFixed(1)}x more pixels than needed. Resize to ~${needed}px wide.`,
        });
      } else if (width < needed * 0.75) {
        issues.push({
          severity: 'warning', code: 'undersized-for-display', path,
          message: `${path} is ${width}px wide but displayed at ${opts.displayWidth}px CSS (${needed}px at ${dpr}x); it will look soft on retina screens.`,
        });
      }
    }
    if (height && opts.displayHeight && format !== 'svg') {
      const needed = Math.round(opts.displayHeight * dpr);
      if (height > needed * oversizeRatio) {
        issues.push({
          severity: 'warning', code: 'oversized-for-display', path,
          message: `${path} is ${height}px tall but displayed at ${opts.displayHeight}px CSS (${needed}px at ${dpr}x). Resize to ~${needed}px tall.`,
        });
      }
    }
    if (format === 'svg' && file.buffer && !width && !height) {
      issues.push({ severity: 'warning', code: 'svg-no-dimensions', path, message: `${path} has no width/height or viewBox; browsers cannot reserve space for it (layout shift).` });
    }

    const key = format ?? 'unknown';
    byFormat[key] ??= { count: 0, size: 0 };
    byFormat[key].count++;
    byFormat[key].size += size;

    results.push({
      path, format, width, height, size, budget: budget ?? null,
      ratio: ratio === null ? null : Math.round(ratio * 1000) / 1000,
      ...(meta.animated ? { animated: true } : {}),
      ...(meta.progressive !== undefined && format === 'jpeg' ? { progressive: meta.progressive } : {}),
      ...(meta.variant ? { variant: meta.variant } : {}),
      ...(meta.orientation ? { orientation: meta.orientation } : {}),
      ...(opts.aiAudit && file.buffer
        ? { aiAudit: auditAiImageMetadata(file.buffer, { width, height }) }
        : {}),
    });
  }

  if (opts.maxCount !== undefined && opts.maxCount !== null && results.length > opts.maxCount) {
    issues.push({
      severity: 'error', code: 'too-many-images',
      message: `${results.length} images, over the count budget of ${opts.maxCount}. Each image is a request and decode cost, even a small one — sprite, lazy-load, or drop some.`,
    });
  }

  let baselineSummary = null;
  if (opts.baseline) {
    const comparison = compareBaseline(
      { files: results, summary: { totalSize } }, opts.baseline, opts);
    issues.push(...comparison.issues);
    baselineSummary = comparison.summary;
  }

  if (totalBudget !== null) {
    if (totalSize > totalBudget) {
      issues.push({
        severity: 'error', code: 'total-over-budget',
        message: `Total image weight is ${formatBytes(totalSize)}, over the ${formatBytes(totalBudget)} budget by ${formatBytes(totalSize - totalBudget)}.`,
      });
    } else if (totalSize >= totalBudget * warnRatio) {
      issues.push({
        severity: 'warning', code: 'total-near-budget',
        message: `Total image weight is ${formatBytes(totalSize)}, ${Math.round(totalSize / totalBudget * 100)}% of the ${formatBytes(totalBudget)} budget.`,
      });
    }
  }

  const errors = issues.filter((i) => i.severity === 'error').length;
  const warnings = issues.length - errors;
  const largest = results.reduce((a, f) => (!a || f.size > a.size ? f : a), null);
  return {
    ok: errors === 0 && (!opts.strict || warnings === 0),
    strict: Boolean(opts.strict),
    files: results,
    issues,
    summary: {
      count: results.length,
      totalSize,
      totalBudget,
      byFormat,
      largest: largest ? { path: largest.path, size: largest.size } : null,
      ...(baselineSummary ? { baseline: baselineSummary } : {}),
      errors,
      warnings,
    },
  };
}

export function exitCodeFor(result) {
  return result.ok ? 0 : 1;
}

/** Human-readable page-weight report, largest files first. */
export function formatReport(result, { color = false } = {}) {
  const paint = (code, s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const lines = [];
  const sorted = [...result.files].sort((a, b) => b.size - a.size);
  for (const f of sorted) {
    const dims = f.width && f.height ? `${f.width}×${f.height}` : '—';
    const pct = f.ratio === null ? '' : ` (${Math.round(f.ratio * 100)}% of budget)`;
    const icon = f.budget && f.size > f.budget ? paint(31, '✗') : paint(32, '✓');
    lines.push(`${icon} ${f.path}  ${f.format ?? 'unknown'}  ${dims}  ${formatBytes(f.size)}${pct}`);
    if (f.aiAudit && f.aiAudit.signals.length > 0) {
      lines.push(`  ai-audit (heuristic): ${f.aiAudit.verdict} — ${f.aiAudit.signals.map((s) => s.id).join(', ')}`);
    }
  }
  for (const issue of result.issues) {
    const icon = issue.severity === 'error' ? paint(31, '✗') : paint(33, '⚠');
    lines.push(`${icon} [${issue.code}] ${issue.message}`);
  }
  const s = result.summary;
  const byFmt = Object.entries(s.byFormat)
    .sort((a, b) => b[1].size - a[1].size)
    .map(([fmt, v]) => `${fmt}: ${v.count} file(s), ${formatBytes(v.size)}`)
    .join(' · ');
  lines.push(`Total: ${s.count} image(s), ${formatBytes(s.totalSize)}${s.totalBudget ? ` of ${formatBytes(s.totalBudget)} budget` : ''}. ${byFmt}`);
  lines.push(`${s.errors} error(s), ${s.warnings} warning(s).`);
  return lines.join('\n');
}

// ------------------------------------------------------- GitHub Actions

// Workflow-command escaping (docs.github.com/actions/using-workflows/
// workflow-commands): in message data, % CR LF must be percent-encoded;
// in property values, ":" and "," are encoded too, since they delimit
// the property list. "%" goes first so escapes are not double-encoded.
const escapeData = (s) => String(s)
  .replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
const escapeProperty = (s) => escapeData(s)
  .replace(/:/g, '%3A').replace(/,/g, '%2C');

/**
 * Render issues as GitHub Actions workflow commands, one per line:
 *
 *   ::error file=assets/hero.jpg,title=over-budget::assets/hero.jpg is …
 *   ::warning file=assets/logo.png,title=near-budget::…
 *
 * Errors become `::error`, warnings `::warning`, so violations annotate
 * the image file in the Actions log and on pull requests. Issues with no
 * file (e.g. total page weight) omit the `file=` property. A clean
 * result renders as an empty string. Exit codes are unaffected — pair
 * with exitCodeFor() as usual.
 */
export function formatGitHubAnnotations(result) {
  return result.issues.map((issue) => {
    const level = issue.severity === 'error' ? 'error' : 'warning';
    const props = [
      ...(issue.path ? [`file=${escapeProperty(issue.path)}`] : []),
      `title=${escapeProperty(issue.code)}`,
    ].join(',');
    return `::${level} ${props}::${escapeData(issue.message)}`;
  }).join('\n');
}

// ------------------------------------------------- AI-image metadata audit
//
// Heuristic, local-only scan of the bytes you already pass in: embedded
// provenance / generator metadata (C2PA Content Credentials, XMP
// digitalSourceType, PNG text chunks, EXIF/XMP software tags, known
// generator parameter blocks) plus weak dimension hints.
//
// Honest limits: metadata is trivially stripped or forged, so a signal
// is evidence to review — not proof an image is AI-generated — and the
// absence of signals proves nothing at all. Nothing is decoded and no
// network call is made; the scan is a bounded latin-1 text search over
// at most the first 2 MiB.

const AI_METADATA_SIGNALS = [
  { id: 'c2pa', strength: 'strong', label: 'C2PA Content Credentials manifest',
    pattern: /c2pa|contentcredentials|content_credentials/i },
  { id: 'xmp-trained-algorithmic', strength: 'strong',
    label: 'XMP digitalSourceType = trainedAlgorithmicMedia',
    pattern: /trainedAlgorithmicMedia|compositeWithTrainedAlgorithmicMedia/i },
  { id: 'xmp-digital-source', strength: 'medium',
    label: 'XMP digitalSourceType declaration',
    pattern: /digitalSourceType/i },
  { id: 'stable-diffusion-params', strength: 'strong',
    label: 'Stable Diffusion-style generation parameters block',
    pattern: /Steps:\s*\d+,\s*Sampler:|Negative prompt:|CFG scale:/i },
  { id: 'generator-name', strength: 'medium',
    label: 'Known AI generator name in metadata',
    pattern: /midjourney|dall[·.\- ]?e|stable diffusion|firefly|imagen|ideogram|leonardo\.ai|runway|flux\.1|comfyui|automatic1111/i },
  { id: 'png-text-chunk', strength: 'weak',
    label: 'PNG text chunk (tEXt/iTXt/zTXt) present',
    pattern: /tEXt|iTXt|zTXt/ },
  { id: 'xmp-packet', strength: 'weak', label: 'XMP packet present',
    pattern: /<x:xmpmeta|http:\/\/ns\.adobe\.com\/xap\/1\.0\//i },
  { id: 'exif-software', strength: 'weak',
    label: 'Software/CreatorTool metadata tag',
    pattern: /CreatorTool|Software\x00|tiff:Software/i },
];

// Canvas sizes several generators emit by default. Extremely weak on
// their own (cameras and exports hit these too) — reported, never scored
// as evidence by themselves.
const AI_COMMON_DIMENSIONS = new Set([
  '1024x1024', '1792x1024', '1024x1792', '1536x1024', '1024x1536',
  '2048x2048', '768x768', '512x512',
]);

/**
 * Audit image bytes for AI-generation metadata signals.
 *
 * @param {Uint8Array} buffer
 * @param {{width?:number, height?:number}} [dims]  Falls back to the header.
 * @returns {{verdict:'metadata-signals-found'|'weak-signals-only'|'no-metadata-signals',
 *   signals:Array<{id:string,strength:string,label:string}>,
 *   disclaimer:string}}
 */
export function auditAiImageMetadata(buffer, dims = {}) {
  const b = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer ?? []);
  const scanned = b.subarray(0, 2 * 1024 * 1024);
  // latin-1 keeps byte offsets 1:1 and lets ASCII markers match anywhere.
  let text = '';
  for (let i = 0; i < scanned.length; i += 0x8000) {
    text += String.fromCharCode(...scanned.subarray(i, i + 0x8000));
  }
  const signals = [];
  for (const signal of AI_METADATA_SIGNALS) {
    if (signal.pattern.test(text)) {
      signals.push({ id: signal.id, strength: signal.strength, label: signal.label });
    }
  }
  let { width, height } = dims;
  if (!width || !height) {
    try {
      const header = parseImageHeader(b);
      width = header?.width ?? width;
      height = header?.height ?? height;
    } catch { /* dimensions are a weak hint only */ }
  }
  if (width && height && AI_COMMON_DIMENSIONS.has(`${width}x${height}`)) {
    signals.push({
      id: 'common-generator-dimensions', strength: 'weak',
      label: `Dimensions ${width}x${height} match a common generator canvas (also common for ordinary exports)`,
    });
  }
  const hasStrongOrMedium = signals.some((s) => s.strength !== 'weak');
  return {
    verdict: hasStrongOrMedium
      ? 'metadata-signals-found'
      : signals.length > 0
        ? 'weak-signals-only'
        : 'no-metadata-signals',
    signals,
    disclaimer:
      'Heuristic metadata scan only: signals can be stripped or forged, and no signal does not prove an image is human-made.',
  };
}


// --------------------------------------------------- baseline regression
//
// Budgets answer "is this image too big?"; a baseline answers "did
// this pull request make images heavier than last time?" — the
// Lighthouse-CI-style regression gate, without a browser. The baseline
// is a previous `--format json` report (or any {files:[{path,size}]}
// object). Paths are matched exactly, so run both sides from the same
// directory. A renamed file reads as one removal plus one new image.

/**
 * Compare a current result against a baseline result.
 * @returns {{issues: object[], summary: {compared:number, grown:number,
 *   newImages:number, removedImages:number, totalDelta:number,
 *   totalDeltaRatio:number|null}}}
 */
export function compareBaseline(current, baseline, opts = {}) {
  const maxGrowthRatio = opts.maxGrowthRatio ?? 0.1;
  const minGrowthBytes = opts.minGrowthBytes ?? 1024;
  const baseFiles = new Map((baseline?.files ?? []).map((f) => [f.path, f.size ?? 0]));
  const currentFiles = current?.files ?? [];
  const issues = [];
  let compared = 0;
  let grown = 0;
  let newImages = 0;

  for (const file of currentFiles) {
    if (!baseFiles.has(file.path)) {
      newImages++;
      issues.push({
        severity: 'warning', code: 'new-image', path: file.path,
        message: `${file.path} is new since the baseline (${formatBytes(file.size)}). New images are fine when intended — this is here so they are never accidental.`,
      });
      continue;
    }
    compared++;
    const before = baseFiles.get(file.path);
    const delta = file.size - before;
    if (delta > minGrowthBytes && (before === 0 || delta / before > maxGrowthRatio)) {
      grown++;
      const pct = before === 0 ? 'from 0 bytes' : `+${Math.round(delta / before * 100)}%`;
      issues.push({
        severity: 'error', code: 'grew-since-baseline', path: file.path,
        message: `${file.path} grew from ${formatBytes(before)} to ${formatBytes(file.size)} (${pct}, allowance ${Math.round(maxGrowthRatio * 100)}%). Recompress/resize it, or refresh the baseline if the growth is intended.`,
      });
    }
  }

  const currentPaths = new Set(currentFiles.map((f) => f.path));
  const removedImages = [...baseFiles.keys()].filter((p) => !currentPaths.has(p)).length;
  const baseTotal = baseline?.summary?.totalSize
    ?? [...baseFiles.values()].reduce((a, b) => a + b, 0);
  const currentTotal = current?.summary?.totalSize
    ?? currentFiles.reduce((a, f) => a + (f.size ?? 0), 0);
  const totalDelta = currentTotal - baseTotal;
  if (totalDelta > minGrowthBytes && baseTotal > 0 && totalDelta / baseTotal > maxGrowthRatio) {
    issues.push({
      severity: 'error', code: 'total-grew-since-baseline',
      message: `Total image weight grew from ${formatBytes(baseTotal)} to ${formatBytes(currentTotal)} (+${Math.round(totalDelta / baseTotal * 100)}%, allowance ${Math.round(maxGrowthRatio * 100)}%).`,
    });
  }

  return {
    issues,
    summary: {
      compared, grown, newImages, removedImages, totalDelta,
      totalDeltaRatio: baseTotal > 0
        ? Math.round(totalDelta / baseTotal * 1000) / 1000 : null,
    },
  };
}
