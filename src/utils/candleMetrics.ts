import { ComputedStockMetric } from '../types';

export interface DailyCandlePoint {
  date: string;
  high: number;
  low: number;
  close: number;
}

export interface HorizonMetricsResult {
  lastClose: number;
  high52w: number;
  low52w: number;
  return1M: number;
  return3M: number;
  return1Y: number;
  previousReturn1M: number;
  previousReturn3M: number;
  latestTradeDate: string;
  hasIncompleteHistory: boolean;
  historyGapReason?: string;
  trailing365Count: number;
  anchorLag1M: number | null;
  anchorLag3M: number | null;
  anchorLag1Y: number | null;
}

const MS_PER_DAY = 86400000;

export function subtractCalendarDays(ymd: string, days: number): string {
  const ts = Date.parse(`${ymd}T00:00:00Z`);
  if (!Number.isFinite(ts)) return ymd;
  return new Date(ts - days * MS_PER_DAY).toISOString().slice(0, 10);
}

export function diffCalendarDays(fromYmd: string, toYmd: string): number {
  const a = Date.parse(`${fromYmd}T00:00:00Z`);
  const b = Date.parse(`${toYmd}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return Number.POSITIVE_INFINITY;
  return Math.round((b - a) / MS_PER_DAY);
}

/**
 * Normalizes a candle array to ascending chronological order with unique valid dates.
 */
function normalizeCandles(candles: DailyCandlePoint[]): DailyCandlePoint[] {
  let needsSortOrDedupe = false;
  for (let i = 0; i < candles.length; i++) {
    const cur = candles[i];
    if (!cur.date || !Number.isFinite(cur.close) || cur.close <= 0) {
      needsSortOrDedupe = true;
      break;
    }
    if (i > 0 && cur.date <= candles[i - 1].date) {
      needsSortOrDedupe = true;
      break;
    }
  }
  if (!needsSortOrDedupe) return candles;

  const byDate = new Map<string, DailyCandlePoint>();
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (!c.date || !Number.isFinite(c.close) || c.close <= 0) continue;
    byDate.set(c.date, c);
  }
  return Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Binary search for the latest candle with `candle.date <= targetYmd`.
 */
export function findCandleOnOrBefore(
  candles: DailyCandlePoint[],
  targetYmd: string
): DailyCandlePoint | null {
  let lo = 0;
  let hi = candles.length - 1;
  let best = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].date <= targetYmd) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best >= 0 ? candles[best] : null;
}

/**
 * Binary search for the first index with `candle.date >= targetYmd`.
 */
function lowerBoundDate(candles: DailyCandlePoint[], targetYmd: string): number {
  let lo = 0;
  let hi = candles.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (candles[mid].date < targetYmd) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

const DEFAULT_MAX_STALE_LAST_DATE_DAYS = 7;
const DEFAULT_MAX_ANCHOR_LAG_DAYS = 25;
const DEFAULT_MIN_TRAILING_365_CANDLES = 150;

/**
 * Computes 1M/3M/1Y momentum returns and 52W High/Low anchored strictly by calendar dates
 * (never row-count index offsets) and detects multi-month/year historical gaps or stale series.
 */
export function computeSymbolHorizonMetrics(
  rawCandles: DailyCandlePoint[],
  globalMaxDate: string,
  options?: {
    maxStaleLastDateDays?: number;
    maxAnchorLag1MDays?: number;
    maxAnchorLag3MDays?: number;
    maxAnchorLag1YDays?: number;
    minTrailing365Candles?: number;
    maxInternalGapDays?: number;
  }
): HorizonMetricsResult | null {
  const candles = normalizeCandles(rawCandles);
  if (candles.length === 0) return null;

  const maxStaleLastDateDays = options?.maxStaleLastDateDays ?? DEFAULT_MAX_STALE_LAST_DATE_DAYS;
  const maxAnchorLag1MDays = options?.maxAnchorLag1MDays ?? DEFAULT_MAX_ANCHOR_LAG_DAYS;
  const maxAnchorLag3MDays = options?.maxAnchorLag3MDays ?? DEFAULT_MAX_ANCHOR_LAG_DAYS;
  const maxAnchorLag1YDays = options?.maxAnchorLag1YDays ?? DEFAULT_MAX_ANCHOR_LAG_DAYS;
  const minTrailing365Candles = options?.minTrailing365Candles ?? DEFAULT_MIN_TRAILING_365_CANDLES;
  const maxInternalGapDays =
    options?.maxInternalGapDays ?? (maxAnchorLag1MDays > 30 ? maxAnchorLag1MDays + 15 : 30);

  const last = candles[candles.length - 1];
  const lastClose = Number(last.close.toFixed(2));
  const cutoff365 = subtractCalendarDays(last.date, 365);

  // 52W High / Low strictly over the trailing 365 calendar days
  const start52WIdx = lowerBoundDate(candles, cutoff365);
  let high52w = lastClose;
  let low52w = lastClose;
  let maxInternalGap = 0;
  for (let i = start52WIdx; i < candles.length; i++) {
    const c = candles[i];
    if (c.high > high52w) high52w = c.high;
    if (c.low < low52w) low52w = c.low;
    if (i > start52WIdx) {
      const gap = diffCalendarDays(candles[i - 1].date, c.date);
      if (gap > maxInternalGap) maxInternalGap = gap;
    }
  }
  high52w = Number(high52w.toFixed(2));
  low52w = Number(low52w.toFixed(2));

  const trailing365Count = candles.length - start52WIdx;

  // Calendar-date anchors for 1M (~30d), 3M (~91d), 1Y (~365d)
  const target1M = subtractCalendarDays(last.date, 30);
  const target3M = subtractCalendarDays(last.date, 91);
  const target1Y = cutoff365;
  const targetPrev1M = subtractCalendarDays(last.date, 60);
  const targetPrev3M = subtractCalendarDays(last.date, 182);

  const anchor1M = findCandleOnOrBefore(candles, target1M);
  const anchor3M = findCandleOnOrBefore(candles, target3M);
  const anchor1Y = findCandleOnOrBefore(candles, target1Y);
  const anchorPrev1M = findCandleOnOrBefore(candles, targetPrev1M);
  const anchorPrev3M = findCandleOnOrBefore(candles, targetPrev3M);

  const anchorLag1M = anchor1M ? diffCalendarDays(anchor1M.date, target1M) : null;
  const anchorLag3M = anchor3M ? diffCalendarDays(anchor3M.date, target3M) : null;
  const anchorLag1Y = anchor1Y ? diffCalendarDays(anchor1Y.date, target1Y) : null;
  const prevLag1M = anchorPrev1M ? diffCalendarDays(anchorPrev1M.date, targetPrev1M) : null;
  const prevLag3M = anchorPrev3M ? diffCalendarDays(anchorPrev3M.date, targetPrev3M) : null;

  const valid1M = Boolean(anchor1M && anchorLag1M !== null && anchorLag1M <= maxAnchorLag1MDays && anchor1M.close > 0);
  const valid3M = Boolean(anchor3M && anchorLag3M !== null && anchorLag3M <= maxAnchorLag3MDays && anchor3M.close > 0);
  const valid1Y = Boolean(anchor1Y && anchorLag1Y !== null && anchorLag1Y <= maxAnchorLag1YDays && anchor1Y.close > 0);

  const return1M =
    valid1M && anchor1M ? Number((((lastClose - anchor1M.close) / anchor1M.close) * 100).toFixed(1)) : 0;
  const return3M =
    valid3M && anchor3M ? Number((((lastClose - anchor3M.close) / anchor3M.close) * 100).toFixed(1)) : 0;
  const return1Y =
    valid1Y && anchor1Y ? Number((((lastClose - anchor1Y.close) / anchor1Y.close) * 100).toFixed(1)) : 0;

  const validPrev1M = Boolean(
    valid1M && anchor1M && anchorPrev1M && prevLag1M !== null && prevLag1M <= maxAnchorLag3MDays && anchorPrev1M.close > 0
  );
  const validPrev3M = Boolean(
    valid3M && anchor3M && anchorPrev3M && prevLag3M !== null && prevLag3M <= maxAnchorLag3MDays && anchorPrev3M.close > 0
  );

  const previousReturn1M =
    validPrev1M && anchor1M && anchorPrev1M
      ? Number((((anchor1M.close - anchorPrev1M.close) / anchorPrev1M.close) * 100).toFixed(1))
      : 0;
  const previousReturn3M =
    validPrev3M && anchor3M && anchorPrev3M
      ? Number((((anchor3M.close - anchorPrev3M.close) / anchorPrev3M.close) * 100).toFixed(1))
      : 0;

  // Evaluate continuity & recency
  const staleDays = globalMaxDate ? diffCalendarDays(last.date, globalMaxDate) : 0;
  const reasons: string[] = [];

  if (globalMaxDate && staleDays > maxStaleLastDateDays) {
    reasons.push(`Stale EOD data (last trade ${last.date} vs ${globalMaxDate})`);
  }
  if (trailing365Count < minTrailing365Candles) {
    reasons.push(`Insufficient 1Y history (${trailing365Count} sessions in trailing 365d)`);
  }
  if (!valid1Y) {
    reasons.push(
      anchor1Y
        ? `1Y anchor gap (${anchor1Y.date} is ${anchorLag1Y}d before ${target1Y})`
        : `Missing 1Y history prior to ${target1Y}`
    );
  }
  if (!valid3M) {
    reasons.push(
      anchor3M
        ? `3M anchor gap (${anchor3M.date} is ${anchorLag3M}d before ${target3M})`
        : `Missing 3M history prior to ${target3M}`
    );
  }
  if (!valid1M) {
    reasons.push(
      anchor1M
        ? `1M anchor gap (${anchor1M.date} is ${anchorLag1M}d before ${target1M})`
        : `Missing 1M history prior to ${target1M}`
    );
  }
  if (maxInternalGap > maxInternalGapDays) {
    reasons.push(`Price history gap (${maxInternalGap}d between sessions in last 1Y)`);
  }

  return {
    lastClose,
    high52w,
    low52w,
    return1M,
    return3M,
    return1Y,
    previousReturn1M,
    previousReturn3M,
    latestTradeDate: last.date,
    hasIncompleteHistory: reasons.length > 0,
    historyGapReason: reasons.length > 0 ? reasons[0] : undefined,
    trailing365Count,
    anchorLag1M,
    anchorLag3M,
    anchorLag1Y,
  };
}

/**
 * Computes universe-wide horizon metrics while distinguishing a shared base-DB sync gap
 * (e.g. a fresh DB snapshot lagging live deltas) from stock-specific multi-year gaps.
 */
export function computeUniverseCandleMetrics(
  symbolCandlesMap: Map<string, DailyCandlePoint[]>,
  globalMaxDate: string
): ComputedStockMetric[] {
  // Detect whether the majority of active symbols have continuous 1M data (lag <= 25d)
  let recentDenseCount = 0;
  let dense1MCount = 0;
  for (const raw of symbolCandlesMap.values()) {
    if (raw.length === 0) continue;
    const candles = normalizeCandles(raw);
    if (candles.length === 0) continue;
    const last = candles[candles.length - 1];
    if (globalMaxDate && diffCalendarDays(last.date, globalMaxDate) > DEFAULT_MAX_STALE_LAST_DATE_DAYS) {
      continue;
    }
    const cutoff365 = subtractCalendarDays(last.date, 365);
    const start52WIdx = lowerBoundDate(candles, cutoff365);
    if (candles.length - start52WIdx < DEFAULT_MIN_TRAILING_365_CANDLES) continue;
    recentDenseCount++;
    const target1M = subtractCalendarDays(last.date, 30);
    const a1M = findCandleOnOrBefore(candles, target1M);
    if (a1M && diffCalendarDays(a1M.date, target1M) <= DEFAULT_MAX_ANCHOR_LAG_DAYS) {
      dense1MCount++;
    }
  }

  // If >= 50% of 1Y-dense active symbols have a 1M anchor <= 25d, enforce strict 25d 1M lag;
  // otherwise tolerate up to 95d (for fresh base-DB snapshots awaiting intermediate deltas) while still blocking 2-year gaps.
  const hasDense1MCoverage = recentDenseCount === 0 || dense1MCount / recentDenseCount >= 0.5;
  const maxAnchorLag1MDays = hasDense1MCoverage ? DEFAULT_MAX_ANCHOR_LAG_DAYS : 95;

  const metrics: ComputedStockMetric[] = [];
  for (const [sym, rawCandles] of symbolCandlesMap.entries()) {
    const res = computeSymbolHorizonMetrics(rawCandles, globalMaxDate, {
      maxAnchorLag1MDays,
    });
    if (!res) continue;
    metrics.push({
      symbol: sym.endsWith('.NS') ? sym : `${sym}.NS`,
      ticker: sym.replace(/\.NS$/, ''),
      lastClose: res.lastClose,
      cmp: res.lastClose,
      cmpChangePct: 0,
      high52w: res.high52w,
      low52w: res.low52w,
      return1M: res.return1M,
      return3M: res.return3M,
      return1Y: res.return1Y,
      previousReturn1M: res.previousReturn1M,
      previousReturn3M: res.previousReturn3M,
      latestTradeDate: res.latestTradeDate,
      hasIncompleteHistory: res.hasIncompleteHistory,
      historyGapReason: res.historyGapReason,
    });
  }

  return metrics;
}

/**
 * Resolves the latest broad-universe EOD session date from per-symbol candle arrays
 * so a small Yahoo backfill subset (e.g. 27 stocks) cannot advance globalMaxDate / Market Breadth
 * ahead of the full NSE Bhavcopy universe.
 */
export function resolveBroadUniverseSessionDate(
  symbolMap: Map<string, DailyCandlePoint[]>,
  activeSet?: Set<string>
): string {
  let rawMaxDate = '';
  const dateActiveCountMap = new Map<string, number>();

  for (const [sym, candles] of symbolMap.entries()) {
    if (candles.length === 0) continue;
    const isActive = !activeSet || activeSet.size === 0 || activeSet.has(sym);
    const seenDates = new Set<string>();
    const scanStart = Math.max(0, candles.length - 15);
    for (let idx = scanStart; idx < candles.length; idx++) {
      const dt = candles[idx].date;
      if (!rawMaxDate || dt > rawMaxDate) rawMaxDate = dt;
      if (isActive && !seenDates.has(dt)) {
        seenDates.add(dt);
        dateActiveCountMap.set(dt, (dateActiveCountMap.get(dt) || 0) + 1);
      }
    }
  }

  const activePoolSize = activeSet && activeSet.size > 0 ? activeSet.size : symbolMap.size;
  const minBroadThreshold =
    activePoolSize >= 100 ? 100 : Math.max(1, Math.floor(activePoolSize * 0.5));
  let broadDate = '';
  for (const [dt, cnt] of dateActiveCountMap.entries()) {
    if (cnt >= minBroadThreshold && (!broadDate || dt > broadDate)) {
      broadDate = dt;
    }
  }
  return broadDate || rawMaxDate;
}
