import { useState, useEffect, useCallback, useMemo } from 'react';
import { CircuitBreakersConfig, StockRecord } from '../types';

export interface MacroIndicatorState {
  name: string;
  symbol?: string;
  level: number;
  thresholdOrMa: number;
  diffPct?: number;
  status: 'SAFE' | 'TRIGGERED' | 'CALM' | 'SPIKE' | 'HEALTHY' | 'BREAKDOWN';
  statusText: string;
  ruleText: string;
  isTriggered: boolean;
}

export interface BenchmarkIndicatorState extends MacroIndicatorState {
  indexLevel: number;
  sma200: number;
  ema200: number;
  activeMaType: string;
  activeMaLabel: string;
  activeMaValue: number;
  diffPoints: number;
  diffPct: number;
}

export interface MacroCircuitBreakersData {
  timestamp: string;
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

// Fallback baseline when network is offline or in sandbox
const DEFAULT_MACRO_SNAPSHOT = {
  timestamp: new Date().toISOString(),
  regime: 'Defensive Cash Preservation',
  isDefensiveCash: true,
  activeBreakersCount: 1,
  triggeredRules: ['NIFTY 500 (22,840.55) < 200 SMA (23,019.67)'],
  benchmark: {
    name: 'NIFTY 500',
    symbol: '^CRSLDX',
    level: 22840.55,
    ma200: 23100.89,
    dma200: 23019.67,
    maType: '200_DMA',
    diffPct: -0.78,
    status: 'TRIGGERED',
    label: 'Below 200 SMA (-0.78%)',
  },
  vix: {
    name: 'India VIX',
    symbol: '^INDIAVIX',
    level: 11.39,
    threshold: 30,
    status: 'CALM',
    label: 'Normal Volatility (< 30)',
  },
  breadth: {
    name: 'Market Breadth',
    indicator: '50_EMA',
    currentPct: 57.4,
    exitThresholdPct: 40,
    reEntryThresholdPct: 40,
    status: 'HEALTHY',
    label: 'Healthy Participation (≥ 40%)',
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
  universeStocks?: StockRecord[]
): MacroCircuitBreakersData {
  const [rawApiData, setRawApiData] = useState<any>(DEFAULT_MACRO_SNAPSHOT);
  const [isLoading, setIsLoading] = useState<boolean>(false);

  const fetchMacroData = useCallback(async () => {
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
      console.warn('[useMacroCircuitBreakers] Failed fetching live macro breakers:', err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMacroData();
    // Refresh periodically every 3 minutes
    const interval = setInterval(fetchMacroData, 180000);
    return () => clearInterval(interval);
  }, [fetchMacroData]);

  // Compute live breadth if a full representative universe (>= 100 stocks) is passed.
  // Evaluates percentage of constituents above 50 EMA / positive medium-term trend
  const computedBreadthPct = useMemo(() => {
    if (!universeStocks || universeStocks.length < 100) {
      return rawApiData.breadth.currentPct;
    }
    // Across the 500-stock universe, evaluate the percentage of constituents in positive medium-term trend (>50 EMA proxy)
    const healthyCount = universeStocks.filter((s) => {
      const pct52W =
        s.pctFrom52WHigh !== undefined
          ? s.pctFrom52WHigh
          : s.high52w > 0
          ? ((s.cmp - s.high52w) / s.high52w) * 100
          : -20;
      return s.return3M > 0 || pct52W > -15 || s.return1M > 0;
    }).length;
    return Number(((healthyCount / universeStocks.length) * 100).toFixed(1));
  }, [universeStocks, rawApiData.breadth.currentPct]);

  // Dynamically evaluate against strategy circuitBreakers config if provided
  return useMemo(() => {
    const cb = customConfig || CANONICAL_CIRCUIT_BREAKERS_CONFIG;
    const bLevel = rawApiData.benchmark.level;
    const bEma200 = rawApiData.benchmark.ma200 || 23100.89;
    const bSma200 = rawApiData.benchmark.dma200 || 23019.67;

    // Check strategy indicator: does the strategy use 200 DMA (SMA) or 200 EMA?
    const indicator = cb?.benchmarkTrend?.indicator || '200_DMA';
    const isDma =
      indicator === '200_DMA' ||
      indicator === '50_DMA' ||
      indicator.includes('DMA') ||
      indicator.includes('SMA');
    const activeMaValue = isDma ? bSma200 : bEma200;
    const activeMaLabel = isDma ? '200 SMA' : '200 EMA';

    // Benchmark rule (N500 < 200 SMA)
    const bEnabled = cb?.benchmarkTrend?.enabled ?? true;
    const isBenchmarkTriggered = bEnabled && bLevel < activeMaValue;
    const diffPoints = Number((bLevel - activeMaValue).toFixed(2));
    const bDiffPct = Number((((bLevel - activeMaValue) / activeMaValue) * 100).toFixed(2));

    // VIX rule (VIX > 30)
    const vixLevel = rawApiData.vix.level;
    const vixEnabled = cb?.vixSpike?.enabled ?? true;
    const vixThresh = cb?.vixSpike?.threshold ?? 30;
    const isVixTriggered = vixEnabled && vixLevel > vixThresh;

    // Breadth rule (Market Breadth Health: Exit < 40% above 50 EMA, Re-entry >= 40%)
    const breadthLevel = computedBreadthPct;
    const breadthEnabled = cb?.marketBreadth?.enabled ?? true;
    const exitThresh = cb?.marketBreadth?.thresholdPct ?? 40;
    const reEntryThresh = cb?.marketBreadth?.reEntryThresholdPct ?? 40;
    const isBreadthTriggered = breadthEnabled && breadthLevel < exitThresh;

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
      timestamp: rawApiData.timestamp,
      regime: isDefensiveCash ? 'Defensive Cash Preservation' : '100% Equity Regime',
      isDefensiveCash,
      activeBreakersCount: triggeredRules.length,
      triggeredRules,
      isLoading,
      refetch: fetchMacroData,
      benchmark: {
        name: 'Benchmark Trend',
        symbol: 'NIFTY 500',
        level: bLevel,
        thresholdOrMa: activeMaValue,
        indexLevel: bLevel,
        sma200: bSma200,
        ema200: bEma200,
        activeMaType: indicator,
        activeMaLabel: activeMaLabel,
        activeMaValue: activeMaValue,
        diffPoints: diffPoints,
        diffPct: bDiffPct,
        status: isBenchmarkTriggered ? 'TRIGGERED' : 'SAFE',
        statusText: isBenchmarkTriggered ? `Breached (Below ${activeMaLabel})` : `Safe (Above ${activeMaLabel})`,
        ruleText: `NIFTY 500 (${bLevel.toLocaleString('en-IN', { maximumFractionDigits: 1 })}) vs ${activeMaLabel} (${activeMaValue.toLocaleString('en-IN', { maximumFractionDigits: 1 })})`,
        isTriggered: isBenchmarkTriggered,
      },
      vix: {
        name: 'Macro Volatility',
        symbol: 'INDIA VIX',
        level: vixLevel,
        thresholdOrMa: vixThresh,
        status: isVixTriggered ? 'SPIKE' : 'CALM',
        statusText: isVixTriggered ? 'Spike Alert' : 'Calm / Normal',
        ruleText: `India VIX Gate (>${vixThresh})`,
        isTriggered: isVixTriggered,
      },
      breadth: {
        name: 'Market Breadth',
        level: breadthLevel,
        thresholdOrMa: exitThresh,
        status: isBreadthTriggered ? 'BREAKDOWN' : 'HEALTHY',
        statusText: isBreadthTriggered ? 'Breakdown (< 40%)' : 'Healthy Breadth (≥ 40%)',
        ruleText: `% > 50 EMA (Exit <${exitThresh}% | Re-entry ≥${reEntryThresh}%)`,
        isTriggered: isBreadthTriggered,
      },
    };
  }, [customConfig, rawApiData, computedBreadthPct, isLoading, fetchMacroData]);
}
