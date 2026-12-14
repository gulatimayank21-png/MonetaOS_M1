/**
 * React Hook for Historical SQLite WASM Synchronization & Querying
 *
 * Manages the background Web Worker lifecycle, automatic IndexedDB cache detection,
 * stream download progress tracking, and query execution.
 */

import { useState, useEffect, useRef, useCallback } from 'react';
import type {
  WorkerRequest,
  WorkerResponse,
  ProgressResponse,
  StatusResultResponse,
  QueryResultResponse,
  CheckCacheResponse,
  WarmupCompleteResponse,
  BacktestCompleteResponse,
  SyncDeltasResultResponse,
  LatestMetricsResultResponse,
  ExportDbResultResponse,
  ErrorResponse,
  DbStatusData,
} from '../workers/dbWorker';
import {
  BacktestConfig,
  BacktestSummary,
  ComputedStockMetric,
  CorporateActionAlertItem,
  EodMacroSnapshot,
  Nifty500ConstituentMeta,
} from '../types';
import { publishEodMacroSnapshot } from './useMacroCircuitBreakers';
import {
  APP_DB_VERSION,
  DB_DOWNLOAD_URL,
  STORAGE_VERSION_KEY,
  DB_FILENAME,
} from '../constants/database';
import { DeltaSyncResult } from '../utils/deltaSyncService';
import type { ExportedDatabasePayload } from '../utils/dbExport';

export type SyncStatus = 'idle' | 'checking' | 'downloading' | 'ready' | 'error';

export interface UseHistoricalDataSyncReturn {
  status: SyncStatus;
  progress: number;
  progressMessage: string;
  error: string | null;
  dbStats: DbStatusData | null;
  deltaSync: DeltaSyncResult | null;
  hasCachedData: boolean;
  latestComputedMetrics: ComputedStockMetric[] | null;
  eodMacroSnapshot: EodMacroSnapshot | null;
  corporateAlerts: CorporateActionAlertItem[];
  nifty500Constituents: Nifty500ConstituentMeta[];
  latestReleaseVersion: string;
  isCheckingRelease: boolean;
  isSyncingDeltas: boolean;
  startWarmup: (forceDownload?: boolean, customVersion?: string, customDownloadUrl?: string) => void;
  syncDeltas: (force?: boolean) => Promise<DeltaSyncResult>;
  computeLatestUniverse: () => Promise<{ metrics: ComputedStockMetric[]; maxDate: string; totalComputed: number }>;
  recomputeLatestDB: (forceRedownload?: boolean) => Promise<any>;
  runQuery: <T = any>(sql: string, params?: any[]) => Promise<T[]>;
  runRealBacktest: (config: BacktestConfig) => Promise<{ summary: BacktestSummary; executionTimeMs: number }>;
  exportMergedDatabase: () => Promise<ExportedDatabasePayload>;
  checkCache: () => void;
}

export function useHistoricalDataSync(): UseHistoricalDataSyncReturn {
  const [status, setStatus] = useState<SyncStatus>('checking');
  const [progress, setProgress] = useState<number>(0);
  const [progressMessage, setProgressMessage] = useState<string>('Checking for latest database version...');
  const [error, setError] = useState<string | null>(null);
  const [dbStats, setDbStats] = useState<DbStatusData | null>(null);
  const [deltaSync, setDeltaSync] = useState<DeltaSyncResult | null>(null);
  const [hasCachedData, setHasCachedData] = useState<boolean>(false);
  const [latestComputedMetrics, setLatestComputedMetrics] = useState<ComputedStockMetric[] | null>(null);
  const [eodMacroSnapshot, setEodMacroSnapshot] = useState<EodMacroSnapshot | null>(null);
  const [corporateAlerts, setCorporateAlerts] = useState<CorporateActionAlertItem[]>([]);
  const [nifty500Constituents, setNifty500Constituents] = useState<Nifty500ConstituentMeta[]>([]);
  const [latestReleaseVersion, setLatestReleaseVersion] = useState<string>(APP_DB_VERSION);
  const [isCheckingRelease, setIsCheckingRelease] = useState<boolean>(false);
  const [isSyncingDeltas, setIsSyncingDeltas] = useState<boolean>(false);

  const workerRef = useRef<Worker | null>(null);
  const pendingRequestsRef = useRef<
    Map<
      string,
      {
        resolve: (value: any) => void;
        reject: (reason?: any) => void;
      }
    >
  >(new Map());

  // Generate unique request IDs
  const getNextId = useCallback(() => {
    return `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
  }, []);

  // Post a message and optionally wait for a correlation response
  const sendWorkerMessage = useCallback(
    (message: WorkerRequest): Promise<any> => {
      if (!workerRef.current) {
        return Promise.reject(new Error('Web Worker is not active'));
      }

      return new Promise((resolve, reject) => {
        pendingRequestsRef.current.set(message.id, { resolve, reject });
        workerRef.current?.postMessage(message);
      });
    },
    []
  );

  // Helper to discover latest release metadata from server or GitHub (timeout-guarded)
  const fetchLatestReleaseMetadata = useCallback(async (): Promise<{
    version: string;
    downloadUrl: string;
    assetName?: string;
  }> => {
    const fetchWithTimeout = async (url: string, headers: Record<string, string>, timeoutMs = 4000) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(url, { headers, signal: controller.signal });
      } finally {
        clearTimeout(timer);
      }
    };

    try {
      const res = await fetchWithTimeout('/api/database/latest-release-info', {
        Accept: 'application/json',
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.version && json.downloadUrl) {
          return {
            version: json.version,
            downloadUrl: json.downloadUrl,
            assetName: json.assetName,
          };
        }
      }
    } catch (err) {
      console.warn('[Release Check] Local API check failed, trying direct:', err);
    }

    try {
      const ghRes = await fetchWithTimeout(
        'https://api.github.com/repos/gulatimayank21-png/MonetaOS/releases/latest',
        { Accept: 'application/vnd.github.v3+json, application/json' }
      );
      if (ghRes.ok) {
        const data = await ghRes.json();
        const tagName = data.tag_name;
        const assets = Array.isArray(data.assets) ? data.assets : [];
        const targetAsset =
          assets.find((a: any) => /nifty.*\.zip$/i.test(a.name)) ||
          assets.find((a: any) => /\.(db|zip|sqlite)$/i.test(a.name));
        if (targetAsset?.browser_download_url) {
          return {
            version: tagName || APP_DB_VERSION,
            downloadUrl: targetAsset.browser_download_url,
            assetName: targetAsset.name,
          };
        }
      }
    } catch (_) {}

    return {
      version: APP_DB_VERSION,
      downloadUrl: DB_DOWNLOAD_URL,
      assetName: DB_FILENAME,
    };
  }, []);

  // Initialize Worker & setup event dispatching
  useEffect(() => {
    let worker: Worker;

    try {
      worker = new Worker(new URL('../workers/dbWorker.ts', import.meta.url), {
        type: 'module',
      });
      workerRef.current = worker;
    } catch (err: any) {
      console.error('Failed to instantiate SQLite Web Worker:', err);
      setStatus('error');
      setError('Web Worker initialization failed. Check browser compatibility.');
      return;
    }

    const handleMessage = async (event: MessageEvent<WorkerResponse>) => {
      const response = event.data;
      if (!response || !response.id) return;

      const { id, type } = response;
      const pending = pendingRequestsRef.current.get(id);

      switch (type) {
        case 'PROGRESS': {
          const prog = response as ProgressResponse;
          setProgress(prog.percent);
          setProgressMessage(prog.message);

          if (prog.phase === 'downloading') {
            setStatus('downloading');
          } else if (prog.phase === 'checking') {
            setStatus('checking');
          } else if (prog.phase === 'ready') {
            setStatus('ready');
          }
          break;
        }

        case 'CHECK_CACHE_RESULT': {
          const res = response as CheckCacheResponse & { isTargetVersion?: boolean };
          setIsCheckingRelease(true);

          let targetRelease = {
            version: APP_DB_VERSION,
            downloadUrl: DB_DOWNLOAD_URL,
          };

          try {
            targetRelease = await fetchLatestReleaseMetadata();
            setLatestReleaseVersion(targetRelease.version);
          } catch (e) {
            console.warn('Could not query remote release metadata:', e);
          } finally {
            setIsCheckingRelease(false);
          }

          const targetVersion = targetRelease.version;
          const targetUrl = targetRelease.downloadUrl;

          const storedVersion =
            typeof localStorage !== 'undefined'
              ? localStorage.getItem(STORAGE_VERSION_KEY)
              : null;

          const isVersionMatch =
            res.hasCache &&
            res.version === targetVersion &&
            storedVersion === targetVersion;

          setHasCachedData(isVersionMatch);

          if (isVersionMatch) {
            setProgressMessage(`Database ${targetVersion} verified in cache. Warming up & syncing deltas...`);
            const warmupId = getNextId();
            worker.postMessage({
              id: warmupId,
              type: 'WARMUP_DB',
              forceDownload: false,
              version: targetVersion,
              downloadUrl: targetUrl,
              apiOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
            } as WorkerRequest);
          } else {
            setStatus('downloading');
            setProgress(5);
            setProgressMessage(
              `Latest database ${targetVersion} detected. Downloading release archive from GitHub...`
            );
            const warmupId = getNextId();
            worker.postMessage({
              id: warmupId,
              type: 'WARMUP_DB',
              forceDownload: true,
              version: targetVersion,
              downloadUrl: targetUrl,
              apiOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
            } as WorkerRequest);
          }

          if (pending) {
            pending.resolve(res);
            pendingRequestsRef.current.delete(id);
          }
          break;
        }

        case 'WARMUP_COMPLETE': {
          const res = response as WarmupCompleteResponse & { eodMacroSnapshot?: EodMacroSnapshot };
          setDbStats(res.status);
          if (res.deltaSync) {
            setDeltaSync(res.deltaSync);
          }
          if (res.computedMetrics && res.computedMetrics.length > 0) {
            setLatestComputedMetrics(res.computedMetrics);
          }
          const snap = res.eodMacroSnapshot || res.status?.eodMacroSnapshot;
          if (snap) {
            setEodMacroSnapshot(snap);
            publishEodMacroSnapshot(snap);
          }
          if (Array.isArray(res.corporateAlerts) && res.corporateAlerts.length > 0) {
            setCorporateAlerts(res.corporateAlerts);
          }
          if (Array.isArray(res.nifty500Constituents) && res.nifty500Constituents.length > 0) {
            setNifty500Constituents(res.nifty500Constituents);
          }
          setStatus('ready');
          setProgress(100);
          const syncNote = res.deltaSync && res.deltaSync.syncedCount > 0
            ? ` • Synced ${res.deltaSync.syncedCount} new candles (${res.deltaSync.maxDate})`
            : '';
          setProgressMessage(
            `Database ${APP_DB_VERSION} loaded successfully (${res.status.totalCandles.toLocaleString()} rows, ${res.status.uniqueSymbols} symbols${syncNote})`
          );
          setError(null);
          setHasCachedData(true);

          // Update localStorage version tag after verified write
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem(STORAGE_VERSION_KEY, APP_DB_VERSION);
            }
          } catch (_) {}

          if (pending) {
            pending.resolve(res);
            pendingRequestsRef.current.delete(id);
          }
          break;
        }

        case 'SYNC_DELTAS_RESULT': {
          const res = response as SyncDeltasResultResponse & { eodMacroSnapshot?: EodMacroSnapshot };
          setDbStats(res.status);
          setDeltaSync(res.result);
          if (res.computedMetrics && res.computedMetrics.length > 0) {
            setLatestComputedMetrics(res.computedMetrics);
          }
          const snap = res.eodMacroSnapshot || res.status?.eodMacroSnapshot;
          if (snap) {
            setEodMacroSnapshot(snap);
            publishEodMacroSnapshot(snap);
          }
          if (Array.isArray(res.corporateAlerts) && res.corporateAlerts.length > 0) {
            setCorporateAlerts(res.corporateAlerts);
          }
          if (Array.isArray(res.nifty500Constituents) && res.nifty500Constituents.length > 0) {
            setNifty500Constituents(res.nifty500Constituents);
          }
          if (pending) {
            pending.resolve(res.result);
            pendingRequestsRef.current.delete(id);
          }
          break;
        }

        case 'LATEST_METRICS_RESULT': {
          const res = response as LatestMetricsResultResponse & { eodMacroSnapshot?: EodMacroSnapshot };
          if (res.metrics && res.metrics.length > 0) {
            setLatestComputedMetrics(res.metrics);
          }
          if (res.eodMacroSnapshot) {
            setEodMacroSnapshot(res.eodMacroSnapshot);
            publishEodMacroSnapshot(res.eodMacroSnapshot);
          }
          if (Array.isArray(res.corporateAlerts) && res.corporateAlerts.length > 0) {
            setCorporateAlerts(res.corporateAlerts);
          }
          if (Array.isArray(res.nifty500Constituents) && res.nifty500Constituents.length > 0) {
            setNifty500Constituents(res.nifty500Constituents);
          }
          if (pending) {
            pending.resolve({
              metrics: res.metrics,
              maxDate: res.maxDate,
              totalComputed: res.totalComputed,
            });
            pendingRequestsRef.current.delete(id);
          }
          break;
        }

        case 'STATUS_RESULT': {
          const res = response as StatusResultResponse;
          setDbStats(res.data);
          if (pending) {
            pending.resolve(res.data);
            pendingRequestsRef.current.delete(id);
          }
          break;
        }

        case 'QUERY_RESULT': {
          const res = response as QueryResultResponse;
          // Transform sql.js { columns, values } into standard array of objects
          const rows: any[] = [];
          if (res.results && res.results.length > 0) {
            const firstResult = res.results[0];
            const cols = firstResult.columns;
            for (const valRow of firstResult.values) {
              const obj: Record<string, any> = {};
              cols.forEach((col, idx) => {
                obj[col] = valRow[idx];
              });
              rows.push(obj);
            }
          }

          if (pending) {
            pending.resolve(rows);
            pendingRequestsRef.current.delete(id);
          }
          break;
        }

        case 'BACKTEST_COMPLETE': {
          const res = response as BacktestCompleteResponse;
          if (pending) {
            pending.resolve({
              summary: res.summary,
              executionTimeMs: res.executionTimeMs,
            });
            pendingRequestsRef.current.delete(id);
          }
          break;
        }

        case 'EXPORT_DB_RESULT': {
          const res = response as ExportDbResultResponse;
          if (pending) {
            pending.resolve({
              buffer: res.buffer,
              filename: res.filename,
              sizeBytes: res.sizeBytes,
              maxDate: res.maxDate,
              version: res.version,
            } as ExportedDatabasePayload);
            pendingRequestsRef.current.delete(id);
          }
          break;
        }

        case 'ERROR': {
          const res = response as ErrorResponse;
          console.error('[Worker Error Encountered]:', res.error);
          setError(res.error);
          setStatus('error');
          setProgressMessage(`Error: ${res.error}`);

          if (pending) {
            pending.reject(new Error(res.error));
            pendingRequestsRef.current.delete(id);
          }
          break;
        }

        default:
          break;
      }
    };

    const handleError = (errEvent: ErrorEvent) => {
      console.error('[Worker Global Error]:', errEvent);
      setError(errEvent.message || 'Worker encountered an unexpected error.');
      setStatus('error');
    };

    worker.addEventListener('message', handleMessage);
    worker.addEventListener('error', handleError);

    // Initial cache check
    const checkId = getNextId();
    worker.postMessage({
      id: checkId,
      type: 'CHECK_CACHE',
    } as WorkerRequest);

    return () => {
      worker.removeEventListener('message', handleMessage);
      worker.removeEventListener('error', handleError);
      worker.terminate();
      workerRef.current = null;
      pendingRequestsRef.current.clear();
    };
  }, [getNextId]);

  // Trigger manual warmup or force download
  const startWarmup = useCallback(
    async (forceDownload = false, customVersion?: string, customDownloadUrl?: string) => {
      if (!workerRef.current) return;

      let version = customVersion || latestReleaseVersion || APP_DB_VERSION;
      let downloadUrl = customDownloadUrl || DB_DOWNLOAD_URL;

      if (forceDownload && !customVersion) {
        try {
          const rel = await fetchLatestReleaseMetadata();
          version = rel.version;
          downloadUrl = rel.downloadUrl;
          setLatestReleaseVersion(version);
        } catch (_) {}
      }

      setStatus(forceDownload ? 'downloading' : 'checking');
      setError(null);
      setProgress(0);
      setProgressMessage(
        forceDownload
          ? `Downloading release ${version} from GitHub...`
          : `Warming up SQLite engine (${version})...`
      );

      const warmupId = getNextId();
      workerRef.current.postMessage({
        id: warmupId,
        type: 'WARMUP_DB',
        forceDownload,
        version,
        downloadUrl,
        apiOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
      } as WorkerRequest);
    },
    [getNextId, latestReleaseVersion, fetchLatestReleaseMetadata]
  );

  // Manual cache check trigger
  const checkCache = useCallback(() => {
    if (!workerRef.current) return;
    const checkId = getNextId();
    workerRef.current.postMessage({
      id: checkId,
      type: 'CHECK_CACHE',
    } as WorkerRequest);
  }, [getNextId]);

  // Manual EOD Delta synchronization trigger
  const syncDeltas = useCallback(
    async (force = false): Promise<DeltaSyncResult> => {
      setIsSyncingDeltas(true);
      try {
        const id = getNextId();
        return await sendWorkerMessage({
          id,
          type: 'SYNC_DELTAS',
          version: latestReleaseVersion || APP_DB_VERSION,
          apiOrigin: typeof window !== 'undefined' ? window.location.origin : undefined,
          force,
        });
      } finally {
        setIsSyncingDeltas(false);
      }
    },
    [getNextId, sendWorkerMessage, latestReleaseVersion]
  );

  // Explicitly trigger a universe computation from the SQLite database
  const computeLatestUniverse = useCallback(
    async (): Promise<{ metrics: ComputedStockMetric[]; maxDate: string; totalComputed: number }> => {
      setIsSyncingDeltas(true);
      try {
        const id = getNextId();
        return await sendWorkerMessage({
          id,
          type: 'COMPUTE_LATEST_METRICS',
        });
      } finally {
        setIsSyncingDeltas(false);
      }
    },
    [getNextId, sendWorkerMessage]
  );

  // Complete end-to-end recompute pipeline: Checks release, pulls DB if outdated, applies deltas, recalculates universe
  const recomputeLatestDB = useCallback(
    async (forceRedownload = false) => {
      setIsSyncingDeltas(true);
      try {
        setError(null);
        setProgressMessage('Checking for latest GitHub releases & EOD deltas...');
        const rel = await fetchLatestReleaseMetadata();
        setLatestReleaseVersion(rel.version);

        const storedVersion =
          typeof localStorage !== 'undefined'
            ? localStorage.getItem(STORAGE_VERSION_KEY)
            : null;

        const needsFullDownload =
          forceRedownload ||
          !hasCachedData ||
          storedVersion !== rel.version ||
          dbStats?.version !== rel.version;

        if (needsFullDownload) {
          startWarmup(true, rel.version, rel.downloadUrl);
          return { type: 'download_started', version: rel.version };
        } else {
          const deltaResult = await syncDeltas(true);
          const metricsResult = await computeLatestUniverse();
          return { type: 'recomputed', version: rel.version, deltaResult, metricsResult };
        }
      } catch (err: any) {
        console.error('Recompute latest DB failed:', err);
        setError(err.message || 'Failed to recompute on latest database');
        throw err;
      } finally {
        setIsSyncingDeltas(false);
      }
    },
    [
      fetchLatestReleaseMetadata,
      hasCachedData,
      dbStats,
      startWarmup,
      syncDeltas,
      computeLatestUniverse,
    ]
  );

  // Execute typed SQL query against the WASM database
  const runQuery = useCallback(
    async <T = any>(sql: string, params?: any[]): Promise<T[]> => {
      const id = getNextId();
      return sendWorkerMessage({
        id,
        type: 'EXECUTE_QUERY',
        sql,
        params,
      });
    },
    [getNextId, sendWorkerMessage]
  );

  // Execute authentic Real-Data Quantitative Simulation over 10-year OHLCV in the worker
  const runRealBacktest = useCallback(
    async (config: BacktestConfig): Promise<{ summary: BacktestSummary; executionTimeMs: number }> => {
      const id = getNextId();
      return sendWorkerMessage({
        id,
        type: 'RUN_BACKTEST',
        config,
      });
    },
    [getNextId, sendWorkerMessage]
  );

  // Export the live merged SQLite database (baseline + applied deltas & backfills)
  const exportMergedDatabase = useCallback(
    async (): Promise<ExportedDatabasePayload> => {
      const id = getNextId();
      return sendWorkerMessage({
        id,
        type: 'EXPORT_DB',
      });
    },
    [getNextId, sendWorkerMessage]
  );

  return {
    status,
    progress,
    progressMessage,
    error,
    dbStats,
    deltaSync,
    hasCachedData,
    latestComputedMetrics,
    eodMacroSnapshot,
    corporateAlerts,
    nifty500Constituents,
    latestReleaseVersion,
    isCheckingRelease,
    isSyncingDeltas,
    startWarmup,
    syncDeltas,
    computeLatestUniverse,
    recomputeLatestDB,
    runQuery,
    runRealBacktest,
    exportMergedDatabase,
    checkCache,
  };
}
