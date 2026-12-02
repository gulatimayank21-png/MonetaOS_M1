import { useState, useEffect, useCallback, useMemo } from 'react';
import { CircuitBreakersConfig, EodMacroSnapshot, StockRecord } from '../types';

let sharedEodMacroSnapshot: EodMacroSnapshot | null = null;
const eodSnapshotListeners = new Set<(snap: EodMacroSnapshot | null) => void>();

/**
 * Publishes the finalized SQLite EOD macro snapshot to all active macro breaker hooks
 * so circuit breaker evaluations remain strictly anchored to EOD close without intraday flicker.
 */
export function publishEodMacroSnapshot(snapshot: EodMacroSnapshot | null): void {
  sharedEodMacroSnapshot = snapshot;
  eodSnapshotListeners.forEach((listener) => listener(snapshot));
}

export function getPublishedEodMacroSnapshot(): EodMacroSnapshot | null {
  return sharedEodMacroSnapshot;
}

export interface MacroIndicatorState {
  name: string;
  symbol?: string;
  level: number;
  thresholdOrMa: number;
  diffPct?: number;
  aboveCount?: number;
  totalCount?: number;
  status: 'SAFE' | 'TRIGGERED' | 'CALM' | 'SPIKE' | 'HEALTHY' | 'BREAKDOWN';
  statusText: string;
  ruleText: string;
  isTriggered: boolean;
}

export interface BenchmarkIndicatorState extends MacroIndicatorState {
  indexLevel: number;
  sma200: number;
  ema200: number;
  ema100?: number;
  activeMaType: string;
  activeMaLabel: string;
  activeMaValue: number;
  diffPoints: number;
  diffPct: number;
}

export interface MacroCircuitBreakersData {
  timestamp: string;
  eodTradeDate?: string;
  isEodLocked: boolean;
  goldBeesClose?: number;
  liquidBeesClose?: number;
  regime: string;
  isDefensiveCash: boolean;
  activeBreakersCount: number;
  benchmark: BenchmarkIndicatorState;
  vix: MacroIndicatorState;
  breadth: MacroIndicatorState;
  triggeredRules: string[];
  isLoading: boolean;
  refetch: () => Promise<void>;
}

// Neutral placeholder used strictly while SQLite EOD macro data is loading
const PENDING_MACRO_SNAPSHOT = {
  timestamp: '',
  regime: 'Syncing EOD Macro Indicators',
  isDefensiveCash: false,
  activeBreakersCount: 0,
  triggeredRules: [] as string[],
  benchmark: {
    name: 'NIFTY 500',
    symbol: '^CRSLDX',
    level: 0,
    ma200: 0,
    dma200: 0,
    maType: '200_DMA',
    diffPct: 0,
    status: 'SAFE',
    label: 'Syncing SQLite EOD...',
  },
  vix: {
    name: 'India VIX',
    symbol: '^INDIAVIX',
    level: 0,
    threshold: 30,
    status: 'CALM',
    label: 'Syncing SQLite EOD...',
  },
  breadth: {
    name: 'Market Breadth',
    indicator: '50_EMA',
    currentPct: null as number | null,
    exitThresholdPct: 40,
    reEntryThresholdPct: 40,
    status: 'HEALTHY',
    label: 'Calculating 50-EMA Breadth...',
  },
};

const CANONICAL_CIRCUIT_BREAKERS_CONFIG: CircuitBreakersConfig = {
  enabled: true,
  logic: 'OR',
  benchmarkTrend: {
    enabled: true,
    index: 'NIFTY500',
    indicator: '200_DMA', // N500 < 200 SMA
  },
  vixSpike: {
    enabled: true,
    threshold: 30, // VIX > 30
  },
  marketBreadth: {
    enabled: true,
    indicator: '50_EMA',
    thresholdPct: 40, // Exit < 40%
    reEntryThresholdPct: 40, // Re-entry >= 40%
  },
  rapidDrawdown: {
    enabled: false,
    dropPct: 6,
  },
};

export function useMacroCircuitBreakers(
  customConfig?: CircuitBreakersConfig,
  _universeStocks?: StockRecord[],
  explicitEodSnapshot?: EodMacroSnapshot | null
): MacroCircuitBreakersData {
  const [rawApiData, setRawApiData] = useState<any>(PENDING_MACRO_SNAPSHOT);
  const [publishedEodSnapshot, setPublishedEodSnapshot] = useState<EodMacroSnapshot | null>(
    () => sharedEodMacroSnapshot
  );
  const [isLoading, setIsLoading] = useState<boolean>(false);

  useEffect(() => {
    const listener = (snap: EodMacroSnapshot | null) => {
      setPublishedEodSnapshot(snap);
    };
    eodSnapshotListeners.add(listener);
    if (sharedEodMacroSnapshot !== publishedEodSnapshot) {
      setPublishedEodSnapshot(sharedEodMacroSnapshot);
    }
    return () => {
      eodSnapshotListeners.delete(listener);
    };
  }, []);

  const activeEodSnapshot = explicitEodSnapshot ?? publishedEodSnapshot;
  const isEodLocked = Boolean(activeEodSnapshot && activeEodSnapshot.eodTradeDate);

  const fetchMacroData = useCallback(async () => {
    if (sharedEodMacroSnapshot || explicitEodSnapshot) {
      return;
    }
    setIsLoading(true);
    try {
      const res = await fetch('/api/macro/circuit-breakers', {
        headers: { Accept: 'application/json' },
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success) {
          setRawApiData(json);
        }
      }
    } catch (err) {
      console.warn('[useMacroCircuitBreakers] Failed fetching fallback macro breakers:', err);
    } finally {
      setIsLoading(false);
    }
  }, [explicitEodSnapshot]);

  useEffect(() => {
    if (isEodLocked) return;
    fetchMacroData();
  }, [fetchMacroData, isEodLocked]);

  // Dynamically evaluate against strategy circuitBreakers config strictly from true SQLite EOD 50-EMA values
  // (no return3M/52W heuristic or hardcoded 57.4% / 62.4% breadth fallback)
  return useMemo(() => {
    const cb = customConfig || CANONICAL_CIRCUIT_BREAKERS_CONFIG;
    const bLevel = activeEodSnapshot ? activeEodSnapshot.nifty500.level : rawApiData.benchmark.level;
    const bEma200 = activeEodSnapshot
      ? activeEodSnapshot.nifty500.ema200
      : rawApiData.benchmark.ma200 || 0;
    const bSma200 = activeEodSnapshot
      ? activeEodSnapshot.nifty500.sma200
      : rawApiData.benchmark.dma200 || 0;
    const bEma100 = activeEodSnapshot ? activeEodSnapshot.nifty500.ema100 : bEma200;

    // Check strategy indicator: 200 SMA (DMA), 200 EMA, or 100 EMA
    const indicator = cb?.benchmarkTrend?.indicator || '200_DMA';
    const is100Ema = indicator === '100_EMA';
    const isDma =
      indicator === '200_DMA' ||
      indicator === '50_DMA' ||
      indicator.includes('DMA') ||
      indicator.includes('SMA');
    const activeMaValue = is100Ema ? bEma100 : isDma ? bSma200 : bEma200;
    const activeMaLabel = is100Ema ? '100 EMA' : isDma ? '200 SMA' : '200 EMA';

    // Benchmark rule (N500 < 200 SMA / 100 EMA)
    const bEnabled = cb?.benchmarkTrend?.enabled ?? true;
    const hasBenchmarkData = bLevel > 0 && activeMaValue > 0;
    const isBenchmarkTriggered = bEnabled && hasBenchmarkData && bLevel < activeMaValue;
    const diffPoints = hasBenchmarkData ? Number((bLevel - activeMaValue).toFixed(2)) : 0;
    const bDiffPct = hasBenchmarkData
      ? Number((((bLevel - activeMaValue) / activeMaValue) * 100).toFixed(2))
      : 0;

    // VIX rule (VIX > 30)
    const vixLevel = activeEodSnapshot ? activeEodSnapshot.indiaVix.level : rawApiData.vix.level;
    const vixEnabled = cb?.vixSpike?.enabled ?? true;
    const vixThresh = cb?.vixSpike?.threshold ?? 30;
    const isVixTriggered = vixEnabled && vixLevel > 0 && vixLevel > vixThresh;

    // Breadth rule: strictly true EOD moving average breadth (50_EMA / 50_DMA / 200_DMA)
    const breadthInd = cb?.marketBreadth?.indicator ?? '50_EMA';
    const apiBreadthPct =
      typeof rawApiData.breadth?.currentPct === 'number' ? rawApiData.breadth.currentPct : null;
    const hasTrueBreadth =
      Boolean(activeEodSnapshot?.breadth && activeEodSnapshot.breadth.totalCount > 30) ||
      apiBreadthPct !== null;

    let breadthLevel = 0;
    if (activeEodSnapshot?.breadth && activeEodSnapshot.breadth.totalCount > 30) {
      if (breadthInd === '50_DMA') {
        breadthLevel = activeEodSnapshot.breadth.pctAbove50Dma ?? activeEodSnapshot.breadth.pctAbove50Ema;
      } else if (breadthInd === '200_DMA') {
        breadthLevel = activeEodSnapshot.breadth.pctAbove200Dma ?? activeEodSnapshot.breadth.pctAbove50Ema;
      } else {
        breadthLevel = activeEodSnapshot.breadth.pctAbove50Ema;
      }
    } else if (apiBreadthPct !== null) {
      breadthLevel = apiBreadthPct;
    }

    const breadthEnabled = cb?.marketBreadth?.enabled ?? true;
    const exitThresh = cb?.marketBreadth?.thresholdPct ?? 40;
    const reEntryThresh = cb?.marketBreadth?.reEntryThresholdPct ?? 40;
    const isBreadthTriggered = breadthEnabled && hasTrueBreadth && breadthLevel < exitThresh;

    const triggeredRules: string[] = [];
    if (isBenchmarkTriggered) {
      triggeredRules.push(
        `NIFTY 500 (${bLevel.toLocaleString('en-IN', { maximumFractionDigits: 1 })}) < ${activeMaLabel} (${activeMaValue.toLocaleString('en-IN', { maximumFractionDigits: 1 })})`
      );
    }
    if (isVixTriggered) triggeredRules.push(`India VIX (${vixLevel}) > ${vixThresh}`);
    if (isBreadthTriggered) triggeredRules.push(`Breadth (${breadthLevel}%) < ${exitThresh}%`);

    const logic = cb?.logic || 'OR';
    const totalEnabled = (bEnabled ? 1 : 0) + (vixEnabled ? 1 : 0) + (breadthEnabled ? 1 : 0);
    const isDefensiveCash =
      totalEnabled > 0 &&
      (logic === 'OR' ? triggeredRules.length > 0 : triggeredRules.length === totalEnabled);

    return {
      timestamp: activeEodSnapshot?.eodTradeDate || rawApiData.timestamp,
      eodTradeDate: activeEodSnapshot?.eodTradeDate,
      isEodLocked,
      goldBeesClose: activeEodSnapshot?.goldBeesClose,
      liquidBeesClose: activeEodSnapshot?.liquidBeesClose,
      regime: !hasTrueBreadth && !isEodLocked
        ? 'Syncing EOD Macro Indicators'
        : isDefensiveCash
        ? 'Defensive Cash Preservation'
        : '100% Equity Regime',
      isDefensiveCash,
      activeBreakersCount: triggeredRules.length,
      triggeredRules,
      isLoading: isLoading || !isEodLocked,
      refetch: fetchMacroData,
      benchmark: {
        name: 'Benchmark Trend',
        symbol: 'NIFTY 500',
        level: bLevel,
        thresholdOrMa: activeMaValue,
        indexLevel: bLevel,
        sma200: bSma200,
        ema200: bEma200,
        ema100: bEma100,
        activeMaType: indicator,
        activeMaLabel: activeMaLabel,
        activeMaValue: activeMaValue,
        diffPoints: diffPoints,
        diffPct: bDiffPct,
        status: isBenchmarkTriggered ? 'TRIGGERED' : 'SAFE',
        statusText: !hasBenchmarkData
          ? 'Syncing SQLite EOD...'
          : isBenchmarkTriggered
          ? `Breached (Below ${activeMaLabel})`
          : `Safe (Above ${activeMaLabel})`,
        ruleText: `NIFTY 500 (${bLevel.toLocaleString('en-IN', { maximumFractionDigits: 1 })}) vs ${activeMaLabel} (${activeMaValue.toLocaleString('en-IN', { maximumFractionDigits: 1 })})`,
        isTriggered: isBenchmarkTriggered,
      },
      vix: {
        name: 'Macro Volatility',
        symbol: 'INDIA VIX',
        level: vixLevel,
        thresholdOrMa: vixThresh,
        status: isVixTriggered ? 'SPIKE' : 'CALM',
        statusText: vixLevel <= 0 ? 'Syncing SQLite EOD...' : isVixTriggered ? 'Spike Alert' : 'Calm / Normal',
        ruleText: `India VIX Gate (>${vixThresh})`,
        isTriggered: isVixTriggered,
      },
      breadth: {
        name: 'Market Breadth',
        level: breadthLevel,
        thresholdOrMa: exitThresh,
        aboveCount: activeEodSnapshot?.breadth?.aboveCount,
        totalCount: activeEodSnapshot?.breadth?.totalCount,
        status: isBreadthTriggered ? 'BREAKDOWN' : 'HEALTHY',
        statusText: !hasTrueBreadth
          ? 'Calculating 50-EMA...'
          : isBreadthTriggered
          ? 'Breakdown (< 40%)'
          : 'Healthy Breadth (≥ 40%)',
        ruleText: `% > ${breadthInd.replace('_', ' ')} (Exit <${exitThresh}% | Re-entry ≥${reEntryThresh}%)`,
        isTriggered: isBreadthTriggered,
      },
    };
  }, [
    customConfig,
    activeEodSnapshot,
    isEodLocked,
    rawApiData,
    isLoading,
    fetchMacroData,
  ]);
}
