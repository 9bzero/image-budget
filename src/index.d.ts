export interface ImageHeader {
  format: string;
  width: number | null;
  height: number | null;
  bitDepth?: number;
  colorType?: number;
  progressive?: boolean;
  animated?: boolean;
  variant?: 'lossy' | 'lossless' | 'extended';
  orientation?: number;
  displayWidth?: number;
  displayHeight?: number;
}

export interface ImageFileInput {
  path: string;
  size?: number;
  buffer?: Uint8Array;
  format?: string;
  width?: number;
  height?: number;
}

export interface ImageIssue {
  severity: 'error' | 'warning';
  code: string;
  path?: string;
  message: string;
}

export interface ImageFileResult {
  path: string;
  format: string | null;
  width: number | null;
  height: number | null;
  size: number;
  budget: number | null;
  ratio: number | null;
  animated?: boolean;
  progressive?: boolean;
  variant?: string;
  orientation?: number;
  aiAudit?: AiAuditResult;
}

export interface CheckOptions {
  budgets?: Record<string, number | string>;
  defaultBudget?: number | string;
  totalBudget?: number | string | null;
  warnRatio?: number;
  maxWidth?: number;
  maxHeight?: number;
  displayWidth?: number;
  displayHeight?: number;
  dpr?: number;
  oversizeRatio?: number;
  strict?: boolean;
  /** Attach heuristic AI-metadata audit per file; never affects ok. */
  aiAudit?: boolean;
  /** Maximum number of images; exceeding it is an error. */
  maxCount?: number;
  /** Previous checkImages() result to regression-check against. */
  baseline?: { files: { path: string; size: number }[]; summary?: { totalSize: number } };
  /** Allowed growth vs baseline, as a ratio (default 0.1 = 10%). */
  maxGrowthRatio?: number;
  /** Ignore growth below this many bytes (default 1024). */
  minGrowthBytes?: number;
}

export interface AiAuditSignal { id: string; strength: 'strong' | 'medium' | 'weak'; label: string }
export interface AiAuditResult {
  verdict: 'metadata-signals-found' | 'weak-signals-only' | 'no-metadata-signals';
  signals: AiAuditSignal[];
  disclaimer: string;
}

export interface CheckResult {
  ok: boolean;
  strict: boolean;
  files: ImageFileResult[];
  issues: ImageIssue[];
  summary: {
    count: number;
    totalSize: number;
    totalBudget: number | null;
    byFormat: Record<string, { count: number; size: number }>;
    largest: { path: string; size: number } | null;
    baseline?: BaselineSummary;
    errors: number;
    warnings: number;
  };
}

export declare const DEFAULT_BUDGETS: Readonly<Record<string, number>>;
export declare function normalizeFormat(name: string): string | null;
export declare function formatFromPath(path: string): string | null;
export declare function parseSize(input: number | string): number;
export declare function formatBytes(bytes: number | null | undefined): string;
export declare function parseImageHeader(input: Uint8Array): ImageHeader | null;
export declare function checkImages(files: ImageFileInput[], opts?: CheckOptions): CheckResult;
export declare function exitCodeFor(result: CheckResult): 0 | 1;
export declare function formatReport(result: CheckResult, opts?: { color?: boolean }): string;
/** Issues as GitHub Actions `::error`/`::warning` workflow commands ('' when clean). */
export declare function formatGitHubAnnotations(result: CheckResult): string;

/** Heuristic AI-generation metadata scan (C2PA/XMP/PNG text/dimensions). Not proof either way. */
export declare function auditAiImageMetadata(
  buffer: Uint8Array,
  dims?: { width?: number; height?: number },
): AiAuditResult;

export interface BaselineSummary {
  compared: number;
  grown: number;
  newImages: number;
  removedImages: number;
  totalDelta: number;
  totalDeltaRatio: number | null;
}
/** Regression-compare a result against a previous one (path-matched). */
export declare function compareBaseline(
  current: { files: { path: string; size: number }[]; summary?: { totalSize: number } },
  baseline: { files: { path: string; size: number }[]; summary?: { totalSize: number } },
  opts?: { maxGrowthRatio?: number; minGrowthBytes?: number },
): { issues: ImageIssue[]; summary: BaselineSummary };
