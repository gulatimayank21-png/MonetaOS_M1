/**
 * Web Worker for Background SQLite WASM & Stream Download Operations
 *
 * Runs off the main thread to ensure smooth UI 60fps rendering during large
 * database downloads (100MB+), IndexedDB caching, and heavy analytical SQL queries.
 */

import initSqlJs, { Database, SqlJsStatic } from 'sql.js';
import sqlWasmBrowserUrl from 'sql.js/dist/sql-wasm-browser.wasm?url';
import { unzipSync } from 'fflate';
import {
  getDatabaseBuffer,
  saveDatabaseBuffer,
  hasValidDatabase,
  clearDatabase,
  setStoredDbVersion,
} from '../utils/indexedDbStorage';
import {
  executeRealDataBacktest,
  buildMarketMatrix,
  InMemMarketMatrix,
} from '../utils/realDataBacktestEngine';
import {
  BacktestConfig,
  BacktestSummary,
  ComputedStockMetric,
  CorporateActionAlertItem,
  EodMacroSnapshot,
  Nifty500ConstituentMeta,
} from '../types';
import {
  APP_DB_VERSION,
  DB_DOWNLOAD_URL,
  STORAGE_VERSION_KEY,
  DB_FILENAME,
} from '../constants/database';
import { syncLatestDeltas, DeltaSyncResult } from '../utils/deltaSyncService';
import {
  BreadthUniverseSource,
  readCorporateAlertsFromDb,
  resolveActiveNifty500UniverseFromDb,
} from '../utils/breadthUniverse';
import {
  computeUniverseCandleMetrics,
  DailyCandlePoint,
  diffCalendarDays,
  resolveBroadUniverseSessionDate,
} from '../utils/candleMetrics';

export const DEFAULT_DB_URL = DB_DOWNLOAD_URL;
export const DB_VERSION_TAG = APP_DB_VERSION;

// --- Message Protocol Types ---

export type WorkerRequestType =
  | 'CHECK_CACHE'
  | 'WARMUP_DB'
  | 'GET_DB_STATUS'
  | 'EXECUTE_QUERY'
  | 'RUN_BACKTEST'
  | 'SYNC_DELTAS'
  | 'COMPUTE_LATEST_METRICS'
  | 'EXPORT_DB';

export interface CheckCacheRequest {
  id: string;
  type: 'CHECK_CACHE';
}

export interface WarmupDbRequest {
  id: string;
  type: 'WARMUP_DB';
  forceDownload?: boolean;
  downloadUrl?: string;
  version?: string;
  apiOrigin?: string;
}

export interface GetDbStatusRequest {
  id: string;
  type: 'GET_DB_STATUS';
}

export interface ExecuteQueryRequest {
  id: string;
  type: 'EXECUTE_QUERY';
  sql: string;
  params?: any[];
}

export interface RunBacktestRequest {
  id: string;
  type: 'RUN_BACKTEST';
  config: BacktestConfig;
}

export interface SyncDeltasRequest {
  id: string;
  type: 'SYNC_DELTAS';
  apiOrigin?: string;
  version?: string;
  force?: boolean;
}

export interface ComputeLatestMetricsRequest {
  id: string;
  type: 'COMPUTE_LATEST_METRICS';
}

export interface ExportDbRequest {
  id: string;
  type: 'EXPORT_DB';
}

export type WorkerRequest =
  | CheckCacheRequest
  | WarmupDbRequest
  | GetDbStatusRequest
  | ExecuteQueryRequest
  | RunBacktestRequest
  | SyncDeltasRequest
  | ComputeLatestMetricsRequest
  | ExportDbRequest;

export type WorkerResponseType =
  | 'PROGRESS'
  | 'STATUS_RESULT'
  | 'QUERY_RESULT'
  | 'CHECK_CACHE_RESULT'
  | 'WARMUP_COMPLETE'
  | 'BACKTEST_COMPLETE'
  | 'SYNC_DELTAS_RESULT'
  | 'LATEST_METRICS_RESULT'
  | 'EXPORT_DB_RESULT'
  | 'ERROR';

export interface ProgressResponse {
  id: string;
  type: 'PROGRESS';
  phase: 'checking' | 'downloading' | 'saving' | 'initializing' | 'ready';
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  message: string;
}

export interface DbStatusData {
  totalCandles: number;
  uniqueSymbols: number;
  minDate: string;
  maxDate: string;
  tableName: string;
  sizeBytes: number;
  tables: string[];
  version?: string;
  deltaSync?: DeltaSyncResult;
  eodMacroSnapshot?: EodMacroSnapshot;
}

export interface StatusResultResponse {
  id: string;
  type: 'STATUS_RESULT';
  data: DbStatusData;
}

export interface SyncDeltasResultResponse {
  id: string;
  type: 'SYNC_DELTAS_RESULT';
  result: DeltaSyncResult;
  status: DbStatusData;
  computedMetrics?: ComputedStockMetric[];
  eodMacroSnapshot?: EodMacroSnapshot;
  corporateAlerts?: CorporateActionAlertItem[];
  nifty500Constituents?: Nifty500ConstituentMeta[];
}

export interface QueryResultResponse {
  id: string;
  type: 'QUERY_RESULT';
  results: Array<{
    columns: string[];
    values: any[][];
  }>;
}

export interface CheckCacheResponse {
  id: string;
  type: 'CHECK_CACHE_RESULT';
  hasCache: boolean;
  version?: string;
}

export interface WarmupCompleteResponse {
  id: string;
  type: 'WARMUP_COMPLETE';
  fromCache: boolean;
  sizeBytes: number;
  status: DbStatusData;
  deltaSync?: DeltaSyncResult;
  computedMetrics?: ComputedStockMetric[];
  eodMacroSnapshot?: EodMacroSnapshot;
  corporateAlerts?: CorporateActionAlertItem[];
  nifty500Constituents?: Nifty500ConstituentMeta[];
}

export interface LatestMetricsResultResponse {
  id: string;
  type: 'LATEST_METRICS_RESULT';
  metrics: ComputedStockMetric[];
  maxDate: string;
  totalComputed: number;
  eodMacroSnapshot?: EodMacroSnapshot;
  corporateAlerts?: CorporateActionAlertItem[];
  nifty500Constituents?: Nifty500ConstituentMeta[];
}

export interface BacktestCompleteResponse {
  id: string;
  type: 'BACKTEST_COMPLETE';
  summary: BacktestSummary;
  executionTimeMs: number;
}

export interface ExportDbResultResponse {
  id: string;
  type: 'EXPORT_DB_RESULT';
  buffer: ArrayBuffer;
  filename: string;
  sizeBytes: number;
  maxDate: string;
  version?: string;
}

export interface ErrorResponse {
  id: string;
  type: 'ERROR';
  error: string;
  code?: string;
}

export type WorkerResponse =
  | ProgressResponse
  | StatusResultResponse
  | QueryResultResponse
  | CheckCacheResponse
  | WarmupCompleteResponse
  | BacktestCompleteResponse
  | SyncDeltasResultResponse
  | LatestMetricsResultResponse
  | ExportDbResultResponse
  | ErrorResponse;

// --- Worker State ---

let SQLModule: SqlJsStatic | null = null;
let dbInstance: Database | null = null;
let rawBuffer: ArrayBuffer | null = null;
let cachedStatus: DbStatusData | null = null;
let cachedMarketMatrix: InMemMarketMatrix | null = null;

/**
 * Initializes the sql.js WebAssembly engine using the local bundled WASM asset
 * matching the installed sql.js package version, with version-matched CDN fallback.
 */
async function getSQL(): Promise<SqlJsStatic> {
  if (SQLModule) return SQLModule;

  const initWithTimeout = async (locateFile?: (file: string) => string, timeoutMs = 15000): Promise<SqlJsStatic> => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const initPromise = locateFile ? initSqlJs({ locateFile }) : initSqlJs();
      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`Timed out initializing sql.js WASM after ${timeoutMs}ms`)), timeoutMs);
      });
      return await Promise.race([initPromise, timeoutPromise]);
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  };

  // 1. Prefer local Vite-bundled sql-wasm-browser.wasm matching the installed sql.js version
  const origin =
    typeof self !== 'undefined' &&
    self.location?.origin &&
    self.location.origin !== 'null' &&
    !self.location.origin.startsWith('blob:')
      ? self.location.origin
      : '';

  const localWasmHref = origin
    ? new URL(sqlWasmBrowserUrl, origin).href
    : sqlWasmBrowserUrl;

  try {
    SQLModule = await initWithTimeout((file: string) =>
      file.endsWith('.wasm') ? localWasmHref : file
    );
    if (SQLModule) return SQLModule;
  } catch (localErr) {
    console.warn('Local bundled sql.js WASM initialization failed, trying version-matched CDNs...', localErr);
  }

  // 2. Fallback to version-matched CDNs (1.17.0 matching installed sql.js)
  const cdnList = [
    'https://cdn.jsdelivr.net/npm/sql.js@1.17.0/dist/',
    'https://unpkg.com/sql.js@1.17.0/dist/',
  ];

  for (const cdn of cdnList) {
    try {
      SQLModule = await initWithTimeout((file: string) => `${cdn}${file}`);
      if (SQLModule) return SQLModule;
    } catch (err) {
      console.warn(`WASM CDN ${cdn} failed, attempting next mirror...`, err);
    }
  }

  // 3. Default init fallback
  SQLModule = await initWithTimeout();
  return SQLModule;
}

/**
 * Helper to uncompress a ZIP archive containing nifty500_historical.db
 */
async function uncompressIfZip(
  buffer: ArrayBuffer,
  onProgress?: (msg: string) => void
): Promise<ArrayBuffer> {
  const u8 = new Uint8Array(buffer, 0, Math.min(buffer.byteLength, 16));
  // Check ZIP magic numbers PK\x03\x04 (0x50, 0x4B, 0x03, 0x04)
  const isZip = u8.length >= 4 && u8[0] === 0x50 && u8[1] === 0x4b && u8[2] === 0x03 && u8[3] === 0x04;

  if (!isZip) {
    return buffer;
  }

  if (onProgress) {
    onProgress('Decompressing SQLite database from ZIP archive with fflate in worker...');
  }

  const unzipped = unzipSync(new Uint8Array(buffer));
  const fileNames = Object.keys(unzipped);
  const targetName =
    fileNames.find((name) => /\.(db|sqlite|sqlite3)$/i.test(name) && unzipped[name].length > 0) ||
    fileNames.find((name) => unzipped[name].length > 0) ||
    fileNames[0];

  if (!targetName || !unzipped[targetName] || unzipped[targetName].length === 0) {
    throw new Error('No valid SQLite .db file found inside the release ZIP archive.');
  }

  const extractedU8 = unzipped[targetName];
  return extractedU8.buffer.slice(
    extractedU8.byteOffset,
    extractedU8.byteOffset + extractedU8.byteLength
  );
}

/**
 * Discovers table structure and computes summary metrics
 */
function inspectDatabase(db: Database, sizeBytes: number, version?: string): DbStatusData {
  const tableRes = db.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
  );
  const tables: string[] = tableRes[0]?.values
    ? tableRes[0].values.map((v) => String(v[0]))
    : [];

  let targetTable =
    tables.find((t) => t.toLowerCase() === 'daily_ohlcv') ||
    tables.find((t) => t.toLowerCase() === 'stock_daily_ohlcv') ||
    tables.find((t) =>
      /ohlc|daily|price|stock|eod|bhav|market|history|candles|nifty/i.test(t)
    ) || (tables.length > 0 ? tables[0] : 'daily_ohlcv');

  let totalCandles = 0;
  let uniqueSymbols = 0;
  let minDate = 'N/A';
  let maxDate = 'N/A';

  if (tables.length > 0) {
    try {
      const countRes = db.exec(`SELECT COUNT(*) FROM "${targetTable}";`);
      if (countRes[0]?.values?.[0]?.[0] !== undefined) {
        totalCandles = Number(countRes[0].values[0][0]);
      }

      const colRes = db.exec(`PRAGMA table_info("${targetTable}");`);
      const cols: string[] = colRes[0]?.values
        ? colRes[0].values.map((c) => String(c[1]).toLowerCase())
        : [];

      const symCol = cols.find((c) => /symbol|ticker|stock|name/i.test(c));
      if (symCol) {
        const countSymRes = db.exec(
          `SELECT COUNT(DISTINCT "${symCol}") FROM "${targetTable}";`
        );
        if (countSymRes[0]?.values?.[0]?.[0] !== undefined) {
          uniqueSymbols = Number(countSymRes[0].values[0][0]);
        }
      }

      const dateCol = cols.find((c) => /date|timestamp|time|datetime/i.test(c));
      if (dateCol) {
        const minMaxRes = db.exec(
          `SELECT MIN("${dateCol}"), MAX("${dateCol}") FROM "${targetTable}";`
        );
        if (minMaxRes[0]?.values?.[0]) {
          minDate = String(minMaxRes[0].values[0][0] || 'N/A');
          maxDate = String(minMaxRes[0].values[0][1] || 'N/A');
        }
      }
    } catch (e) {
      console.warn('Error querying metadata from table:', e);
    }
  }

  return {
    totalCandles,
    uniqueSymbols,
    minDate,
    maxDate,
    tableName: targetTable,
    sizeBytes,
    tables,
    version,
  };
}

function normalizeMacroName(raw: string): string {
  const s = (raw || '').trim().toUpperCase().replace(/[\^_\.]/g, ' ').replace(/\s+/g, ' ');
  if (s.includes('VIX')) return 'INDIA VIX';
  if (s.includes('500')) return 'NIFTY 500';
  if (s.includes('50') && !s.includes('500')) return 'NIFTY 50';
  if (s.includes('GOLD')) return 'GOLDBEES';
  if (s.includes('LIQUID')) return 'LIQUIDBEES';
  return (raw || '').trim().toUpperCase();
}

/**
 * Computes the finalized EOD Macro Circuit Breaker snapshot strictly from SQLite
 * macro_daily + daily_ohlcv breadth anchored to MAX(trade_date).
 */
function computeEodMacroSnapshotFromDb(
  db: Database,
  breadthStats?: {
    pctAbove50Ema: number;
    pctAbove50Dma: number;
    pctAbove200Dma: number;
    aboveCount: number;
    totalCount: number;
    maxDate: string;
    universeSource?: BreadthUniverseSource;
  }
): EodMacroSnapshot | undefined {
  try {
    const masterTablesRes = db.exec("SELECT name FROM sqlite_master WHERE type='table';");
    const tableNames = masterTablesRes[0]?.values
      ? masterTablesRes[0].values.map((v) => String(v[0]).toLowerCase())
      : [];

    if (!tableNames.includes('macro_daily')) {
      return undefined;
    }

    const macroRes = db.exec(
      'SELECT trade_date, index_name, close FROM macro_daily ORDER BY trade_date ASC;'
    );
    const rows = macroRes[0]?.values || [];
    if (rows.length === 0) return undefined;

    const seriesMap = new Map<string, Array<{ date: string; close: number }>>();
    let maxMacroDate = '';

    for (let i = 0; i < rows.length; i++) {
      const dt = String(rows[i][0] || '');
      const name = normalizeMacroName(String(rows[i][1] || ''));
      const close = Number(rows[i][2]);
      if (!dt || !name || !Number.isFinite(close) || close <= 0) continue;
      if (!maxMacroDate || dt > maxMacroDate) maxMacroDate = dt;

      let arr = seriesMap.get(name);
      if (!arr) {
        arr = [];
        seriesMap.set(name, arr);
      }
      arr.push({ date: dt, close });
    }

    const n500Series = seriesMap.get('NIFTY 500') || seriesMap.get('NIFTY 50') || [];
    const vixSeries = seriesMap.get('INDIA VIX') || [];
    const goldSeries = seriesMap.get('GOLDBEES') || [];
    const liquidSeries = seriesMap.get('LIQUIDBEES') || [];

    if (n500Series.length === 0) return undefined;

    const latestN500 = n500Series[n500Series.length - 1];
    const last200 = n500Series.slice(Math.max(0, n500Series.length - 200));
    const sma200 =
      last200.reduce((sum, pt) => sum + pt.close, 0) / Math.max(1, last200.length);

    let ema200 = n500Series[0].close;
    let ema100 = n500Series[0].close;
    const k200 = 2 / (200 + 1);
    const k100 = 2 / (100 + 1);
    for (let i = 1; i < n500Series.length; i++) {
      const c = n500Series[i].close;
      ema200 = (c - ema200) * k200 + ema200;
      ema100 = (c - ema100) * k100 + ema100;
    }

    const latestVix = vixSeries.length > 0 ? vixSeries[vixSeries.length - 1].close : 14.0;
    const goldBeesClose = goldSeries.length > 0 ? goldSeries[goldSeries.length - 1].close : undefined;
    const liquidBeesClose = liquidSeries.length > 0 ? liquidSeries[liquidSeries.length - 1].close : undefined;

    const eodTradeDate = breadthStats?.maxDate || latestN500.date || maxMacroDate;

    return {
      eodTradeDate,
      nifty500: {
        level: Number(latestN500.close.toFixed(2)),
        sma200: Number(sma200.toFixed(2)),
        ema200: Number(ema200.toFixed(2)),
        ema100: Number(ema100.toFixed(2)),
      },
      indiaVix: {
        level: Number(latestVix.toFixed(2)),
      },
      breadth: breadthStats
        ? {
            pctAbove50Ema: breadthStats.pctAbove50Ema,
            pctAbove50Dma: breadthStats.pctAbove50Dma,
            pctAbove200Dma: breadthStats.pctAbove200Dma,
            aboveCount: breadthStats.aboveCount,
            totalCount: breadthStats.totalCount,
            universeSource: breadthStats.universeSource,
          }
        : {
            pctAbove50Ema: 50,
            pctAbove50Dma: 50,
            pctAbove200Dma: 50,
            aboveCount: 0,
            totalCount: 0,
          },
      goldBeesClose,
      liquidBeesClose,
    };
  } catch (err) {
    console.warn('[EOD Macro Snapshot Error]:', err);
    return undefined;
  }
}

/**
 * Computes latest quant metrics (1M, 3M, 1Y returns, 52W High/Low, CMP)
 * across all symbols directly from the SQLite historical database candles
 */
function computeLatestMetricsFromDb(db: Database): {
  metrics: ComputedStockMetric[];
  maxDate: string;
  totalComputed: number;
  eodMacroSnapshot?: EodMacroSnapshot;
  corporateAlerts: CorporateActionAlertItem[];
  nifty500Constituents: Nifty500ConstituentMeta[];
} {
  const masterTablesRes = db.exec("SELECT name FROM sqlite_master WHERE type='table';");
  const tableNames = masterTablesRes[0]?.values ? masterTablesRes[0].values.map((v) => String(v[0]).toLowerCase()) : [];
  const candleTable = tableNames.includes('daily_ohlcv')
    ? 'daily_ohlcv'
    : tableNames.includes('stock_daily_ohlcv')
    ? 'stock_daily_ohlcv'
    : tableNames.find((t) => /ohlc|candle|daily|price/i.test(t)) || 'daily_ohlcv';

  const colRes = db.exec(`PRAGMA table_info("${candleTable}");`);
  const cols = colRes[0]?.values ? colRes[0].values.map((c) => String(c[1]).toLowerCase()) : [];
  const dateCol = cols.includes('trade_date') ? 'trade_date' : cols.includes('date') ? 'date' : 'date';

  const sql = `SELECT symbol, ${dateCol} as trade_date, open, high, low, close FROM "${candleTable}" ORDER BY symbol, ${dateCol} ASC;`;
  const res = db.exec(sql);

  if (!res || res.length === 0 || !res[0].values) {
    return { metrics: [], maxDate: '', totalComputed: 0, corporateAlerts: [], nifty500Constituents: [] };
  }

  const values = res[0].values;
  const symbolMap = new Map<string, DailyCandlePoint[]>();

  for (let i = 0; i < values.length; i++) {
    const row = values[i];
    const sym = String(row[0]).trim().toUpperCase().replace(/\.NS$/i, '');
    const dt = String(row[1]);
    const c = Number(row[5]);
    if (!sym || !dt || !Number.isFinite(c) || c <= 0) continue;
    const h = Number(row[3]) || c;
    const l = Number(row[4]) || c;

    let list = symbolMap.get(sym);
    if (!list) {
      list = [];
      symbolMap.set(sym, list);
    }
    list.push({ date: dt, high: h, low: l, close: c });
  }

  // Resolve active 500-constituent Nifty 500 universe first so breadth and EOD anchor
  // always reflect the full active constituent session (never a small Yahoo backfill subset).
  const universeResolution = resolveActiveNifty500UniverseFromDb(db);
  const activeNifty500Set = universeResolution.activeSet;

  // Determine broad-universe EOD anchor date: latest date covered by >= 100 active symbols
  // (or >= 50% of symbols for small test DBs) so partial Yahoo dates cannot hijack breadth.
  const globalMaxDate = resolveBroadUniverseSessionDate(symbolMap, activeNifty500Set);

  // Clamp any stray symbols with dates ahead of globalMaxDate back to the broad-universe EOD session
  const anchoredSymbolMap = new Map<string, DailyCandlePoint[]>();
  const ema50Multiplier = 2 / (50 + 1);
  const symbolLatestBreadth: Array<{
    cleanSymbol: string;
    lastDate: string;
    close: number;
    ema50: number;
    dma50: number;
    dma200: number;
    len: number;
  }> = [];

  for (const [sym, rawCandles] of symbolMap.entries()) {
    let endIdx = rawCandles.length;
    while (endIdx > 0 && globalMaxDate && rawCandles[endIdx - 1].date > globalMaxDate) {
      endIdx--;
    }
    if (endIdx === 0) continue;
    const candles = endIdx === rawCandles.length ? rawCandles : rawCandles.slice(0, endIdx);
    anchoredSymbolMap.set(sym, candles);

    const len = candles.length;
    const last = candles[len - 1];

    // 50-day EMA, 50-day SMA, and 200-day SMA across contiguous recent candles for EOD Market Breadth
    // Reset moving averages if a multi-month (>120d) data gap occurs (e.g. discontinued & re-inducted ticker)
    let contiguousStart = 0;
    for (let idx = len - 1; idx > 0; idx--) {
      if (diffCalendarDays(candles[idx - 1].date, candles[idx].date) > 120) {
        contiguousStart = idx;
        break;
      }
    }
    const segLen = len - contiguousStart;
    let runningEma50 = candles[contiguousStart].close;
    let sum50 = candles[contiguousStart].close;
    let sum200 = candles[contiguousStart].close;
    for (let idx = contiguousStart + 1; idx < len; idx++) {
      const c = candles[idx].close;
      const pos = idx - contiguousStart;
      runningEma50 = (c - runningEma50) * ema50Multiplier + runningEma50;
      sum50 += c;
      if (pos >= 50) sum50 -= candles[idx - 50].close;
      sum200 += c;
      if (pos >= 200) sum200 -= candles[idx - 200].close;
    }
    const dma50 = sum50 / Math.min(50, segLen);
    const dma200 = sum200 / Math.min(200, segLen);
    symbolLatestBreadth.push({
      cleanSymbol: sym,
      lastDate: last.date,
      close: last.close,
      ema50: runningEma50,
      dma50,
      dma200,
      len: segLen,
    });
  }

  // Compute calendar-anchored 1M/3M/1Y returns and 52W High/Low with continuity & recency guards
  const metrics = computeUniverseCandleMetrics(anchoredSymbolMap, globalMaxDate);

  const finalUniverse = resolveActiveNifty500UniverseFromDb(db, globalMaxDate);
  const finalActiveSet = finalUniverse.activeSet;
  const corporateAlerts = readCorporateAlertsFromDb(db, finalActiveSet);

  // Compute finalized EOD Market Breadth (% > 50 EMA / 50 DMA / 200 DMA) strictly on active Nifty 500 on globalMaxDate
  let above50EmaCount = 0;
  let above50DmaCount = 0;
  let above200DmaCount = 0;
  let totalCount = 0;
  for (let i = 0; i < symbolLatestBreadth.length; i++) {
    const item = symbolLatestBreadth[i];
    if (
      finalActiveSet.has(item.cleanSymbol) &&
      item.len > 50 &&
      item.lastDate === globalMaxDate &&
      item.close > 0
    ) {
      totalCount++;
      if (item.close >= item.ema50) above50EmaCount++;
      if (item.close >= item.dma50) above50DmaCount++;
      if (item.close >= item.dma200) above200DmaCount++;
    }
  }
  const pctAbove50Ema =
    totalCount > 30 ? Number(((above50EmaCount / totalCount) * 100).toFixed(1)) : 50;
  const pctAbove50Dma =
    totalCount > 30 ? Number(((above50DmaCount / totalCount) * 100).toFixed(1)) : 50;
  const pctAbove200Dma =
    totalCount > 30 ? Number(((above200DmaCount / totalCount) * 100).toFixed(1)) : 50;

  const eodMacroSnapshot = computeEodMacroSnapshotFromDb(db, {
    pctAbove50Ema,
    pctAbove50Dma,
    pctAbove200Dma,
    aboveCount: above50EmaCount,
    totalCount,
    maxDate: globalMaxDate,
    universeSource: finalUniverse.source,
  });

  return {
    metrics,
    maxDate: globalMaxDate,
    totalComputed: metrics.length,
    eodMacroSnapshot,
    corporateAlerts,
    nifty500Constituents: finalUniverse.constituents,
  };
}

/**
 * Downloads database binary with streaming progress calculation
 * Tier 1: Direct remote fetch
 * Tier 2: Cloud-Run safe Chunked Proxy fetch (bypasses browser CORS & Cloud Run 32MB payload ceiling)
 */
async function downloadDatabaseStream(
  url: string,
  requestId: string,
  apiOrigin?: string
): Promise<ArrayBuffer> {
  const tryFetch = async (targetUrl: string): Promise<Response> => {
    return await fetch(targetUrl, {
      headers: {
        Accept: 'application/octet-stream, */*',
      },
    });
  };

  let response: Response | null = null;
  let fetchErrorDetails: string = '';

  // Tier 1: Direct remote fetch (bypasses server if browser allows CORS)
  try {
    const directRes = await tryFetch(url);
    if (directRes.ok) {
      response = directRes;
    } else {
      fetchErrorDetails = `Direct download HTTP ${directRes.status}: ${directRes.statusText}`;
    }
  } catch (directErr: any) {
    fetchErrorDetails = directErr?.message || 'CORS or network error';
    console.warn('Direct GitHub fetch failed (likely CORS or network), falling back to chunked server proxy...', directErr);
  }

  // If Tier 1 succeeded and has body
  if (response && response.ok) {
    const contentLengthHeader = response.headers.get('content-length');
    const totalBytes = contentLengthHeader ? parseInt(contentLengthHeader, 10) : 0;
    let loadedBytes = 0;

    if (!response.body) {
      const arrayBuf = await response.arrayBuffer();
      self.postMessage({
        id: requestId,
        type: 'PROGRESS',
        phase: 'downloading',
        loadedBytes: arrayBuf.byteLength,
        totalBytes: arrayBuf.byteLength,
        percent: 100,
        message: `Downloaded ${(arrayBuf.byteLength / (1024 * 1024)).toFixed(1)} MB`,
      } as ProgressResponse);
      return arrayBuf;
    }

    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      if (value) {
        chunks.push(value);
        loadedBytes += value.byteLength;

        const percent =
          totalBytes > 0
            ? Math.min(100, Math.round((loadedBytes / totalBytes) * 100))
            : 0;

        self.postMessage({
          id: requestId,
          type: 'PROGRESS',
          phase: 'downloading',
          loadedBytes,
          totalBytes: totalBytes || loadedBytes,
          percent,
          message: `Streaming database: ${(loadedBytes / (1024 * 1024)).toFixed(1)} MB${
            totalBytes > 0
              ? ` / ${(totalBytes / (1024 * 1024)).toFixed(1)} MB (${percent}%)`
              : ''
          }`,
        } as ProgressResponse);
      }
    }

    const concatenated = new Uint8Array(loadedBytes);
    let offset = 0;
    for (const chunk of chunks) {
      concatenated.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return concatenated.buffer;
  }

  // Tier 2: Cloud-Run Safe Chunked Proxy Download
  // Splits 130MB database into 8MB chunks so each request is well below Cloud Run's 32MB payload ceiling
  const baseUrl =
    apiOrigin ||
    (typeof self !== 'undefined' &&
    self.location &&
    self.location.origin &&
    self.location.origin !== 'null' &&
    !self.location.origin.startsWith('blob:')
      ? self.location.origin
      : '');

  self.postMessage({
    id: requestId,
    type: 'PROGRESS',
    phase: 'downloading',
    loadedBytes: 0,
    totalBytes: 136245248,
    percent: 5,
    message: 'Initiating safe chunked download via server proxy...',
  } as ProgressResponse);

  // 1. Get database size & chunk metadata
  let totalBytes = 136245248;
  let chunkSize = 8 * 1024 * 1024;
  let totalChunks = 17;

  try {
    const infoRes = await fetch(
      `${baseUrl}/api/database/release-db-info?url=${encodeURIComponent(url)}`
    );
    if (infoRes.ok) {
      const infoData = await infoRes.json();
      if (infoData.totalBytes && infoData.totalBytes > 0) {
        totalBytes = infoData.totalBytes;
        chunkSize = infoData.chunkSize || chunkSize;
        totalChunks = infoData.totalChunks || Math.ceil(totalBytes / chunkSize);
      }
    }
  } catch (infoErr) {
    console.warn('Failed to query release info, using standard 8MB chunk calculations:', infoErr);
  }

  const finalBuffer = new Uint8Array(totalBytes);
  let totalDownloaded = 0;

  for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex++) {
    const chunkUrl = `${baseUrl}/api/database/proxy-release-chunk?url=${encodeURIComponent(
      url
    )}&chunkIndex=${chunkIndex}&chunkSize=${chunkSize}&totalBytes=${totalBytes}`;

    let chunkRes: Response | null = null;
    let retries = 3;

    while (retries > 0 && (!chunkRes || !chunkRes.ok)) {
      try {
        chunkRes = await fetch(chunkUrl);
        if (!chunkRes.ok) {
          retries--;
          if (retries > 0) {
            await new Promise((r) => setTimeout(r, 800));
          }
        }
      } catch (e) {
        retries--;
        if (retries > 0) {
          await new Promise((r) => setTimeout(r, 800));
        }
      }
    }

    if (!chunkRes || !chunkRes.ok) {
      throw new Error(
        `Failed to download chunk ${chunkIndex + 1}/${totalChunks} (HTTP ${
          chunkRes?.status || 'network error'
        })`
      );
    }

    const chunkArrayBuffer = await chunkRes.arrayBuffer();
    const chunkBytes = new Uint8Array(chunkArrayBuffer);
    const writeOffset = chunkIndex * chunkSize;

    finalBuffer.set(chunkBytes, writeOffset);
    totalDownloaded += chunkBytes.byteLength;

    const percent = Math.min(100, Math.round((totalDownloaded / totalBytes) * 100));

    self.postMessage({
      id: requestId,
      type: 'PROGRESS',
      phase: 'downloading',
      loadedBytes: totalDownloaded,
      totalBytes,
      percent,
      message: `Downloaded ${(totalDownloaded / (1024 * 1024)).toFixed(1)} MB / ${(
        totalBytes /
        (1024 * 1024)
      ).toFixed(1)} MB (Chunk ${chunkIndex + 1}/${totalChunks})`,
    } as ProgressResponse);
  }

  return finalBuffer.buffer;
}

/**
 * Main Worker Message Event Listener
 */
self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const request = event.data;
  if (!request || !request.type) return;

  const { id, type } = request;

  try {
    switch (type) {
      case 'CHECK_CACHE': {
        const cached = await getDatabaseBuffer();
        const hasCache = !!(cached && cached.buffer && cached.buffer.byteLength > 1024 * 1024);
        const version = cached?.version;
        const isTargetVersion = version === APP_DB_VERSION;

        self.postMessage({
          id,
          type: 'CHECK_CACHE_RESULT',
          hasCache,
          version,
          isTargetVersion,
        } as CheckCacheResponse & { isTargetVersion?: boolean });
        break;
      }

      case 'WARMUP_DB': {
        const warmupReq = request as WarmupDbRequest;
        const forceDownload = !!warmupReq.forceDownload;
        const downloadUrl = warmupReq.downloadUrl || DEFAULT_DB_URL;
        const targetVersion = warmupReq.version || DB_VERSION_TAG;

        let buffer: ArrayBuffer | null = null;
        let fromCache = false;

        // Step 1: Pre-Run Handshake & Cache Validation
        if (!forceDownload) {
          self.postMessage({
            id,
            type: 'PROGRESS',
            phase: 'checking',
            loadedBytes: 0,
            totalBytes: 0,
            percent: 5,
            message: 'Checking local IndexedDB cache version...',
          } as ProgressResponse);

          const cached = await getDatabaseBuffer();
          if (
            cached &&
            cached.buffer &&
            cached.buffer.byteLength > 1024 * 1024 &&
            cached.version === targetVersion
          ) {
            buffer = cached.buffer;
            fromCache = true;
          } else if (cached && cached.version && cached.version !== targetVersion) {
            // Outdated version detected: purge outdated database
            self.postMessage({
              id,
              type: 'PROGRESS',
              phase: 'checking',
              loadedBytes: 0,
              totalBytes: 0,
              percent: 8,
              message: `Outdated database (${cached.version}) detected. Purging storage for ${targetVersion}...`,
            } as ProgressResponse);

            try {
              await clearDatabase();
            } catch (purgeErr) {
              console.warn('Purge error:', purgeErr);
            }
          }
        }

        // Step 2: Auto-Purge & Pull Routine
        if (!buffer) {
          self.postMessage({
            id,
            type: 'PROGRESS',
            phase: 'downloading',
            loadedBytes: 0,
            totalBytes: 0,
            percent: 10,
            message: `New database version detected. Downloading release ${targetVersion}...`,
          } as ProgressResponse);

          // Stream-fetch real SQLite binary / zip from remote / proxy
          const downloadedRaw = await downloadDatabaseStream(downloadUrl, id, warmupReq.apiOrigin);

          // Handle decompression if the downloaded file is a .zip archive (nifty500_historical.db extraction)
          self.postMessage({
            id,
            type: 'PROGRESS',
            phase: 'saving',
            loadedBytes: downloadedRaw.byteLength,
            totalBytes: downloadedRaw.byteLength,
            percent: 80,
            message: `Decompressing ${DB_FILENAME} from release archive...`,
          } as ProgressResponse);

          buffer = await uncompressIfZip(downloadedRaw, (msg) => {
            self.postMessage({
              id,
              type: 'PROGRESS',
              phase: 'saving',
              loadedBytes: downloadedRaw.byteLength,
              totalBytes: downloadedRaw.byteLength,
              percent: 82,
              message: msg,
            } as ProgressResponse);
          });

          self.postMessage({
            id,
            type: 'PROGRESS',
            phase: 'saving',
            loadedBytes: buffer.byteLength,
            totalBytes: buffer.byteLength,
            percent: 85,
            message: `Saving ${DB_FILENAME} (${targetVersion}) to local IndexedDB storage...`,
          } as ProgressResponse);

          // Store extracted .db binary into local browser storage and verify
          try {
            await saveDatabaseBuffer(buffer, targetVersion);
            // Verify write was successful
            const verifyRecord = await getDatabaseBuffer();
            if (verifyRecord && verifyRecord.buffer && verifyRecord.version === targetVersion) {
              setStoredDbVersion(targetVersion);
            }
          } catch (storageErr) {
            console.warn('Could not persist to IndexedDB (in-memory execution active):', storageErr);
          }
        }

        // Step 3: Initialize sql.js WASM engine
        self.postMessage({
          id,
          type: 'PROGRESS',
          phase: 'initializing',
          loadedBytes: buffer.byteLength,
          totalBytes: buffer.byteLength,
          percent: 92,
          message: 'Initializing SQLite WASM engine in Web Worker...',
        } as ProgressResponse);

        const SQL = await getSQL();
        if (dbInstance) {
          try {
            dbInstance.close();
          } catch (_) {}
        }

        rawBuffer = buffer;
        const u8View = new Uint8Array(buffer);
        dbInstance = new SQL.Database(u8View);

        // Invalidate cached market matrix when new DB is loaded
        cachedMarketMatrix = null;

        // Step 4: Automatic Daily EOD Delta Synchronization
        self.postMessage({
          id,
          type: 'PROGRESS',
          phase: 'initializing',
          loadedBytes: buffer.byteLength,
          totalBytes: buffer.byteLength,
          percent: 95,
          message: 'Checking and applying latest EOD market candles from remote delta feed...',
        } as ProgressResponse);

        let deltaSyncResult: DeltaSyncResult | undefined;
        try {
          deltaSyncResult = await syncLatestDeltas(dbInstance, {
            apiOrigin: warmupReq.apiOrigin,
            onProgress: (msg) => {
              self.postMessage({
                id,
                type: 'PROGRESS',
                phase: 'initializing',
                loadedBytes: buffer.byteLength,
                totalBytes: buffer.byteLength,
                percent: 97,
                message: msg,
              } as ProgressResponse);
            },
          });

          // Step 5: If new records, adjusted refreshes, constituents, or alerts were written, persist updated SQLite binary to browser storage (IndexedDB)
          const hasDbMutations =
            deltaSyncResult &&
            (deltaSyncResult.syncedCount > 0 ||
              (deltaSyncResult.refreshedSymbolsCount ?? 0) > 0 ||
              deltaSyncResult.constituentsUpdated ||
              (deltaSyncResult.corporateAlertsCount ?? 0) > 0);

          if (hasDbMutations && deltaSyncResult) {
            self.postMessage({
              id,
              type: 'PROGRESS',
              phase: 'saving',
              loadedBytes: buffer.byteLength,
              totalBytes: buffer.byteLength,
              percent: 98,
              message: `Persisting updated database (${deltaSyncResult.syncedCount} new candles) to browser storage...`,
            } as ProgressResponse);

            const exportedBinary = dbInstance.export();
            const updatedBuffer = exportedBinary.buffer.slice(
              exportedBinary.byteOffset,
              exportedBinary.byteOffset + exportedBinary.byteLength
            );
            rawBuffer = updatedBuffer;
            try {
              await saveDatabaseBuffer(updatedBuffer, targetVersion);
            } catch (persistErr) {
              console.warn('[EOD Delta Sync] Could not save updated binary to IndexedDB:', persistErr);
            }
          }
        } catch (deltaErr) {
          console.warn('[EOD Delta Sync Non-blocking Error]:', deltaErr);
        }

        // Step 6: Inspect and cache database status & compute latest universe metrics
        const currentByteLength = rawBuffer ? rawBuffer.byteLength : buffer.byteLength;
        const status = inspectDatabase(dbInstance, currentByteLength, targetVersion);
        if (deltaSyncResult) {
          status.deltaSync = deltaSyncResult;
        }
        cachedStatus = status;

        let computedMetricsResult:
          | {
              metrics: ComputedStockMetric[];
              maxDate: string;
              totalComputed: number;
              eodMacroSnapshot?: EodMacroSnapshot;
              corporateAlerts: CorporateActionAlertItem[];
              nifty500Constituents: Nifty500ConstituentMeta[];
            }
          | undefined;
        try {
          computedMetricsResult = computeLatestMetricsFromDb(dbInstance);
        } catch (calcErr) {
          console.warn('[Compute Metrics Error in Warmup]:', calcErr);
        }

        if (computedMetricsResult?.eodMacroSnapshot) {
          status.eodMacroSnapshot = computedMetricsResult.eodMacroSnapshot;
          cachedStatus = status;
        }

        const syncNote = deltaSyncResult && deltaSyncResult.syncedCount > 0
          ? ` • Synced ${deltaSyncResult.syncedCount} new candles through ${deltaSyncResult.maxDate}`
          : '';

        self.postMessage({
          id,
          type: 'PROGRESS',
          phase: 'ready',
          loadedBytes: currentByteLength,
          totalBytes: currentByteLength,
          percent: 100,
          message: `Database ${targetVersion} ready (${status.totalCandles.toLocaleString()} candles across ${status.uniqueSymbols} symbols${syncNote}).`,
        } as ProgressResponse);

        self.postMessage({
          id,
          type: 'WARMUP_COMPLETE',
          fromCache,
          sizeBytes: currentByteLength,
          status,
          deltaSync: deltaSyncResult,
          computedMetrics: computedMetricsResult?.metrics,
          eodMacroSnapshot: computedMetricsResult?.eodMacroSnapshot,
          corporateAlerts: computedMetricsResult?.corporateAlerts,
          nifty500Constituents: computedMetricsResult?.nifty500Constituents,
        } as WarmupCompleteResponse);

        break;
      }

      case 'SYNC_DELTAS': {
        const syncReq = request as SyncDeltasRequest;
        const targetVersion = syncReq.version || DB_VERSION_TAG;

        if (!dbInstance) {
          const cached = await getDatabaseBuffer();
          if (cached && cached.buffer) {
            const SQL = await getSQL();
            rawBuffer = cached.buffer;
            dbInstance = new SQL.Database(new Uint8Array(cached.buffer));
          } else {
            throw new Error('Historical database is not loaded. Please warmup or download the database first.');
          }
        }

        const deltaResult = await syncLatestDeltas(dbInstance, {
          apiOrigin: syncReq.apiOrigin,
          force: Boolean(syncReq.force),
          onProgress: (msg) => {
            self.postMessage({
              id,
              type: 'PROGRESS',
              phase: 'initializing',
              loadedBytes: rawBuffer ? rawBuffer.byteLength : 0,
              totalBytes: rawBuffer ? rawBuffer.byteLength : 0,
              percent: 95,
              message: msg,
            } as ProgressResponse);
          },
        });

        const hasDeltaMutations =
          deltaResult.syncedCount > 0 ||
          (deltaResult.refreshedSymbolsCount ?? 0) > 0 ||
          deltaResult.constituentsUpdated ||
          (deltaResult.corporateAlertsCount ?? 0) > 0;

        if (hasDeltaMutations) {
          const exportedBinary = dbInstance.export();
          const updatedBuffer = exportedBinary.buffer.slice(
            exportedBinary.byteOffset,
            exportedBinary.byteOffset + exportedBinary.byteLength
          );
          rawBuffer = updatedBuffer;
          cachedMarketMatrix = null;
          try {
            await saveDatabaseBuffer(updatedBuffer, targetVersion);
          } catch (persistErr) {
            console.warn('[EOD Delta Sync] Could not save updated binary to IndexedDB:', persistErr);
          }
        }

        const currentByteLength = rawBuffer ? rawBuffer.byteLength : 0;
        const status = inspectDatabase(dbInstance, currentByteLength, targetVersion);
        status.deltaSync = deltaResult;
        cachedStatus = status;

        let deltaComputedMetrics:
          | {
              metrics: ComputedStockMetric[];
              maxDate: string;
              totalComputed: number;
              eodMacroSnapshot?: EodMacroSnapshot;
              corporateAlerts: CorporateActionAlertItem[];
              nifty500Constituents: Nifty500ConstituentMeta[];
            }
          | undefined;
        try {
          deltaComputedMetrics = computeLatestMetricsFromDb(dbInstance);
        } catch (calcErr) {
          console.warn('[Compute Metrics Error in Sync Deltas]:', calcErr);
        }

        if (deltaComputedMetrics?.eodMacroSnapshot) {
          status.eodMacroSnapshot = deltaComputedMetrics.eodMacroSnapshot;
          cachedStatus = status;
        }

        self.postMessage({
          id,
          type: 'SYNC_DELTAS_RESULT',
          result: deltaResult,
          status,
          computedMetrics: deltaComputedMetrics?.metrics,
          eodMacroSnapshot: deltaComputedMetrics?.eodMacroSnapshot,
          corporateAlerts: deltaComputedMetrics?.corporateAlerts,
          nifty500Constituents: deltaComputedMetrics?.nifty500Constituents,
        } as SyncDeltasResultResponse);
        break;
      }

      case 'GET_DB_STATUS': {
        if (!dbInstance) {
          const cached = await getDatabaseBuffer();
          if (cached && cached.buffer) {
            const SQL = await getSQL();
            rawBuffer = cached.buffer;
            dbInstance = new SQL.Database(new Uint8Array(cached.buffer));
            cachedStatus = inspectDatabase(dbInstance, cached.buffer.byteLength, cached.version);
          }
        }

        if (!dbInstance || !cachedStatus) {
          throw new Error('Historical database is not loaded. Please warmup or download the database.');
        }

        self.postMessage({
          id,
          type: 'STATUS_RESULT',
          data: cachedStatus,
        } as StatusResultResponse);
        break;
      }

      case 'EXECUTE_QUERY': {
        const queryReq = request as ExecuteQueryRequest;
        if (!dbInstance) {
          const cached = await getDatabaseBuffer();
          if (cached && cached.buffer) {
            const SQL = await getSQL();
            rawBuffer = cached.buffer;
            dbInstance = new SQL.Database(new Uint8Array(cached.buffer));
          } else {
            throw new Error('Historical database is not loaded. Please warmup or download the database first.');
          }
        }

        const results = dbInstance.exec(queryReq.sql, queryReq.params);
        self.postMessage({
          id,
          type: 'QUERY_RESULT',
          results,
        } as QueryResultResponse);
        break;
      }

      case 'RUN_BACKTEST': {
        const backtestReq = request as RunBacktestRequest;
        const startTime = performance.now();

        // 1. Ensure SQLite DB is initialized
        if (!dbInstance) {
          self.postMessage({
            id,
            type: 'PROGRESS',
            phase: 'checking',
            loadedBytes: 0,
            totalBytes: 0,
            percent: 5,
            message: 'Checking local 10-Year SQLite Database in IndexedDB...',
          } as ProgressResponse);

          const cached = await getDatabaseBuffer();
          if (cached && cached.buffer) {
            const SQL = await getSQL();
            rawBuffer = cached.buffer;
            dbInstance = new SQL.Database(new Uint8Array(cached.buffer));
          } else {
            throw new Error('Historical SQLite database is not yet downloaded. Please sync the database first.');
          }
        }

        // 2. Build or use cached continuous market matrix
        if (!cachedMarketMatrix) {
          self.postMessage({
            id,
            type: 'PROGRESS',
            phase: 'initializing',
            loadedBytes: 0,
            totalBytes: 0,
            percent: 25,
            message: 'Querying daily OHLCV rows from SQLite database...',
          } as ProgressResponse);

          // Check available tables in the SQLite database
          const masterTablesRes = dbInstance.exec("SELECT name FROM sqlite_master WHERE type='table';");
          const tableNames = masterTablesRes[0]?.values ? masterTablesRes[0].values.map((v) => String(v[0]).toLowerCase()) : [];

          // Determine candle table: daily_ohlcv (v2.0.0) or stock_daily_ohlcv (legacy)
          const candleTable = tableNames.includes('daily_ohlcv')
            ? 'daily_ohlcv'
            : tableNames.includes('stock_daily_ohlcv')
            ? 'stock_daily_ohlcv'
            : tableNames.find((t) => /ohlc|candle|daily|price/i.test(t)) || 'daily_ohlcv';

          // Check column names for date column (trade_date vs date)
          const colRes = dbInstance.exec(`PRAGMA table_info("${candleTable}");`);
          const cols = colRes[0]?.values ? colRes[0].values.map((c) => String(c[1]).toLowerCase()) : [];
          const dateCol = cols.includes('trade_date') ? 'trade_date' : cols.includes('date') ? 'date' : 'date';

          const sql = `SELECT symbol, ${dateCol} as trade_date, open, high, low, close, volume FROM "${candleTable}" ORDER BY ${dateCol}, symbol;`;
          const queryRes = dbInstance.exec(sql);

          if (!queryRes || queryRes.length === 0 || !queryRes[0].values) {
            throw new Error(`No historical records found in ${candleTable} table.`);
          }

          // Query index_universe_history for Point-in-Time Zero-Lookahead Reconstitution (v2.0.0)
          let indexHistoryRows: any[] = [];
          if (tableNames.includes('index_universe_history')) {
            try {
              const reconRes = dbInstance.exec('SELECT symbol, effective_from, effective_to FROM index_universe_history;');
              if (reconRes && reconRes[0]?.values) {
                indexHistoryRows = reconRes[0].values;
              }
            } catch (err) {
              console.warn('Could not query index_universe_history:', err);
            }
          }

          // Query symbol_lineage for Corporate Mergers / Rebrands (v2.0.0)
          let lineageRows: any[] = [];
          if (tableNames.includes('symbol_lineage')) {
            try {
              const lineageRes = dbInstance.exec('SELECT old_symbol, new_symbol, effective_date FROM symbol_lineage;');
              if (lineageRes && lineageRes[0]?.values) {
                lineageRows = lineageRes[0].values;
              }
            } catch (err) {
              console.warn('Could not query symbol_lineage:', err);
            }
          }

          // Query macro_daily for benchmarks (Nifty 50, Nifty 500, India VIX, GoldBeES, LiquidBeES) (v2.1.0)
          let macroRows: any[] = [];
          if (tableNames.includes('macro_daily')) {
            try {
              const macroRes = dbInstance.exec('SELECT trade_date, index_name, open, high, low, close, volume FROM macro_daily ORDER BY trade_date, index_name;');
              if (macroRes && macroRes[0]?.values) {
                macroRows = macroRes[0].values;
              }
            } catch (err) {
              console.warn('Could not query macro_daily:', err);
            }
          }

          self.postMessage({
            id,
            type: 'PROGRESS',
            phase: 'initializing',
            loadedBytes: 0,
            totalBytes: 0,
            percent: 50,
            message: `Indexing ${queryRes[0].values.length.toLocaleString()} candles with ${
              indexHistoryRows.length > 0 ? `${indexHistoryRows.length} reconstitution periods & ` : ''
            }${macroRows.length > 0 ? `${macroRows.length} macro data points & ` : ''}point-in-time universe filters...`,
          } as ProgressResponse);

          cachedMarketMatrix = buildMarketMatrix(
            queryRes[0].values,
            indexHistoryRows,
            lineageRows,
            macroRows
          );
        }

        // 3. Execute Authentic Real-Data Quant Simulation
        self.postMessage({
          id,
          type: 'PROGRESS',
          phase: 'initializing',
          loadedBytes: 0,
          totalBytes: 0,
          percent: 70,
          message: 'Running multi-timeframe factor ranking & day-by-day portfolio simulator...',
        } as ProgressResponse);

        const summary = executeRealDataBacktest(
          cachedMarketMatrix,
          backtestReq.config,
          (pct, phase) => {
            self.postMessage({
              id,
              type: 'PROGRESS',
              phase: 'initializing',
              loadedBytes: 0,
              totalBytes: 0,
              percent: 70 + Math.round(pct * 0.28),
              message: phase,
            } as ProgressResponse);
          }
        );

        const executionTimeMs = Math.round(performance.now() - startTime);

        self.postMessage({
          id,
          type: 'PROGRESS',
          phase: 'ready',
          loadedBytes: 0,
          totalBytes: 0,
          percent: 100,
          message: `100% Real-Data Simulation completed in ${executionTimeMs} ms (${summary.totalTrades} real trades executed)!`,
        } as ProgressResponse);

        self.postMessage({
          id,
          type: 'BACKTEST_COMPLETE',
          summary,
          executionTimeMs,
        } as BacktestCompleteResponse);
        break;
      }

      case 'COMPUTE_LATEST_METRICS': {
        if (!dbInstance) {
          const cached = await getDatabaseBuffer();
          if (cached && cached.buffer) {
            const SQL = await getSQL();
            rawBuffer = cached.buffer;
            dbInstance = new SQL.Database(new Uint8Array(cached.buffer));
          } else {
            throw new Error('Historical SQLite database is not loaded.');
          }
        }

        const calc = computeLatestMetricsFromDb(dbInstance);
        self.postMessage({
          id,
          type: 'LATEST_METRICS_RESULT',
          metrics: calc.metrics,
          maxDate: calc.maxDate,
          totalComputed: calc.totalComputed,
          eodMacroSnapshot: calc.eodMacroSnapshot,
          corporateAlerts: calc.corporateAlerts,
          nifty500Constituents: calc.nifty500Constituents,
        } as LatestMetricsResultResponse);
        break;
      }

      case 'EXPORT_DB': {
        let cachedVersion = cachedStatus?.version;
        if (!dbInstance) {
          const cached = await getDatabaseBuffer();
          if (cached && cached.buffer) {
            const SQL = await getSQL();
            rawBuffer = cached.buffer;
            dbInstance = new SQL.Database(new Uint8Array(cached.buffer));
            cachedVersion = cached.version;
          } else {
            throw new Error('Historical SQLite database is not loaded. Please wait for sync or download first.');
          }
        }

        // Export live in-memory SQLite instance so all applied EOD deltas & backfills are included
        const exportedBinary = dbInstance.export();
        const exportBuffer = exportedBinary.buffer.slice(
          exportedBinary.byteOffset,
          exportedBinary.byteOffset + exportedBinary.byteLength
        );
        const status = cachedStatus || inspectDatabase(dbInstance, exportBuffer.byteLength, cachedVersion);
        const dateSuffix = status.maxDate && status.maxDate !== 'N/A' ? `_${status.maxDate}` : '';
        const baseName = DB_FILENAME.replace(/\.db$/i, '');
        const filename = `${baseName}_merged${dateSuffix}.db`;

        const postTransferMessage = self.postMessage as unknown as (
          message: ExportDbResultResponse,
          transfer: Transferable[]
        ) => void;
        postTransferMessage(
          {
            id,
            type: 'EXPORT_DB_RESULT',
            buffer: exportBuffer,
            filename,
            sizeBytes: exportBuffer.byteLength,
            maxDate: status.maxDate || 'N/A',
            version: status.version || cachedVersion,
          },
          [exportBuffer]
        );
        break;
      }

      default: {
        throw new Error(`Unsupported worker message type: ${(request as any).type}`);
      }
    }
  } catch (error: any) {
    console.error(`[Worker Error on ${type}]:`, error);
    self.postMessage({
      id,
      type: 'ERROR',
      error: error?.message || String(error) || 'Unknown worker operation error',
      code: error?.name || 'WORKER_ERROR',
    } as ErrorResponse);
  }
};
