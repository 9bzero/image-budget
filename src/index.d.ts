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
