import type { PerfPhaseStats, PerfQuantileStats } from './types';

export function round2(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function round2OrNull(value: number): number | null {
  if (!Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

export function computeQuantiles(values: readonly number[]): PerfQuantileStats | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += sorted[i];

  const at = (p: number) => {
    const idx = Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1));
    return sorted[idx];
  };

  return {
    count: n,
    min: round2(sorted[0]),
    avg: round2(sum / n),
    p50: round2(at(0.5)),
    p95: round2(at(0.95)),
    p99: round2(at(0.99)),
    max: round2(sorted[n - 1]),
  };
}

export function computePhaseStats(samples: readonly number[]): PerfPhaseStats {
  const n = samples.length;
  if (n === 0) {
    return { count: 0, sumMs: 0, maxMs: 0, p95Ms: 0 };
  }
  const sorted = [...samples].sort((a, b) => a - b);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += sorted[i];
  const p95Idx = Math.min(n - 1, Math.max(0, Math.ceil(0.95 * n) - 1));
  return {
    count: n,
    sumMs: round2(sum),
    maxMs: round2(sorted[n - 1]),
    p95Ms: round2(sorted[p95Idx]),
  };
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '-';
  const kb = 1024;
  const mb = kb * 1024;
  const gb = mb * 1024;
  if (bytes >= gb) return `${(bytes / gb).toFixed(2)} GB`;
  if (bytes >= mb) return `${(bytes / mb).toFixed(1)} MB`;
  if (bytes >= kb) return `${(bytes / kb).toFixed(1)} KB`;
  return `${Math.round(bytes)} B`;
}

export function formatTimestampForFile(date: Date): string {
  const pad = (v: number) => String(v).padStart(2, '0');
  const y = date.getFullYear();
  const m = pad(date.getMonth() + 1);
  const d = pad(date.getDate());
  const hh = pad(date.getHours());
  const mm = pad(date.getMinutes());
  const ss = pad(date.getSeconds());
  return `${y}${m}${d}_${hh}${mm}${ss}`;
}

export function sanitizePerfLabel(label?: string): string {
  if (!label) return '';
  return label
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export function createShortSessionId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID().slice(0, 8);
    }
  } catch {
    // ignore
  }
  return Math.random().toString(36).slice(2, 10);
}
