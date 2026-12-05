import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Shield,
  Activity,
  Layers,
  ArrowRight,
  Clock,
  Calendar,
  Sparkles,
  Zap,
  Check,
  Info,
  Sliders,
  DollarSign,
  Play,
  Trash2,
  RefreshCw,
  Eye,
  EyeOff,
  AlertTriangle,
  CalendarClock,
} from 'lucide-react';
import {
  PortfolioLedgerState,
  StagingRebalanceOrder,
  loadStagingOrders,
  saveStagingOrders,
  clearStagingOrders,
  loadStagingSnapshotMeta,
  saveStagingSnapshotMeta,
  generateRebalanceOrders,
} from '../utils/portfolioLedgerManager';
import { evaluateUniverseMomentum } from '../utils/quantEngine';
import { CorporateActionAlertItem, EodMacroSnapshot, FilterSettings, StockRecord } from '../types';
import { useMacroCircuitBreakers } from '../hooks/useMacroCircuitBreakers';
import { RebalanceStagingGrid } from './staging/RebalanceStagingGrid';
import { SummaryComparisonGuide } from './SummaryComparisonGuide';
import { CorporateActionBadge } from './CorporateActionBadge';
import { formatCorporateActionExLabel } from '../utils/corporateActionsFeed';

interface StrategyCockpitViewProps {
  ledger: PortfolioLedgerState;
  onUpdateLedger: (updated: PortfolioLedgerState) => void;
  universeStocks: StockRecord[];
  universeFilters?: Partial<FilterSettings>;
  monthlySipAmount?: number;
  onNavigateToLedger?: () => void;
  eodTradeDate?: string;
  isEodDataReady?: boolean;
  eodMacroSnapshot?: EodMacroSnapshot | null;
  corporateActionsMap?: Map<string, CorporateActionAlertItem[]>;
  onNavigateToCorporateActions?: () => void;
}

export const StrategyCockpitView: React.FC<StrategyCockpitViewProps> = ({
  ledger,
  onUpdateLedger,
  universeStocks,
  universeFilters,
  monthlySipAmount = 25000,
  onNavigateToLedger,
  eodTradeDate,
  isEodDataReady = false,
  eodMacroSnapshot,
  corporateActionsMap,
  onNavigateToCorporateActions,
}) => {
  // Fetch finalized EOD macro telemetry & circuit breakers
  const macro = useMacroCircuitBreakers(undefined, universeStocks, eodMacroSnapshot);

  // Additional Capital Prompt State (defaults to No — rebalance existing portfolio only)
  const [investMoreCapital, setInvestMoreCapital] = useState<boolean>(false);
  const [additionalCapitalAmount, setAdditionalCapitalAmount] = useState<number>(monthlySipAmount > 0 ? monthlySipAmount : 25000);
  const [customCapitalInput, setCustomCapitalInput] = useState<string>(String(monthlySipAmount > 0 ? monthlySipAmount : 25000));
  const [showHypotheticalEquities, setShowHypotheticalEquities] = useState<boolean>(false);

  // Reset additional capital choice cleanly when switching portfolios
  useEffect(() => {
    const defaultAmt = monthlySipAmount > 0 ? monthlySipAmount : 25000;
    setInvestMoreCapital(false);
    setAdditionalCapitalAmount(defaultAmt);
    setCustomCapitalInput(String(defaultAmt));
  }, [monthlySipAmount, ledger.portfolioId]);

  // Rebalance Staging Grid orders state (frozen execution snapshot)
  const [stagingOrders, setStagingOrders] = useState<StagingRebalanceOrder[]>([]);
  const [snapshotEodDate, setSnapshotEodDate] = useState<string | undefined>(eodTradeDate);
  const stagingOrdersRef = useRef<StagingRebalanceOrder[]>([]);
  const loadedPortfolioIdRef = useRef<string | null>(null);
  const upgradedBootstrapRef = useRef<Record<string, boolean>>({});
  const [lastCommittedNotice, setLastCommittedNotice] = useState<{
    count: number;
    cashReleased: number;
    cashDeployed: number;
    timestamp: string;
  } | null>(null);

  // Calculate Total Portfolio Value using EOD closes for consistent signal capital base
  const totalPortfolioEquity = useMemo(() => {
    const priceMap = new Map<string, number>();
    universeStocks.forEach((s) => {
      const eodClose = s.lastClose || s.cmp || 0;
      if (eodClose > 0) priceMap.set(s.ticker.toUpperCase(), eodClose);
    });
    const holdingsVal = ledger.holdings.reduce((acc, h) => {
      const eodPrice = priceMap.get(h.ticker.toUpperCase()) || h.lastClosePrice || h.currentPrice || h.avgCostPrice;
      return acc + h.quantity * eodPrice;
    }, 0);
    return holdingsVal + (ledger.availableCash || 0);
  }, [ledger, universeStocks]);

  const isStarterPortfolio = ledger.holdings.length === 0 && totalPortfolioEquity <= 0;
  const activeAdditionalCapital = isStarterPortfolio
    ? additionalCapitalAmount
    : investMoreCapital
    ? additionalCapitalAmount
    : 0;
  const effectiveRebalanceCapital = isStarterPortfolio
    ? additionalCapitalAmount
    : totalPortfolioEquity + activeAdditionalCapital;

  // Canonical multi-timeframe Super-Trend ranking — identical to Momentum Universe tab:
  // Excludes GOLDBEES/LIQUIDBEES, requires Triple Overlap + 52W High gatekeepers on EOD lastClose,
  // sorted descending by compositeMomentumScore so ranks are strictly 1..N.
  const qualifiedEval = useMemo(() => {
    return evaluateUniverseMomentum(universeStocks, universeFilters);
  }, [universeStocks, universeFilters]);
  const qualifiedRankedStocks = qualifiedEval.rankedStocks;

  const upcomingCockpitAlerts = useMemo(() => {
    if (!corporateActionsMap || corporateActionsMap.size === 0) return [];
    const seen = new Set<string>();
    const items: Array<{ ticker: string; alert: CorporateActionAlertItem; context: string }> = [];
    const addIfMatch = (rawTicker: string, context: string) => {
      const key = rawTicker.toUpperCase().replace(/\.NS$/i, '');
      if (seen.has(key)) return;
      const list = corporateActionsMap.get(key);
      if (list && list.length > 0) {
        seen.add(key);
        items.push({ ticker: key, alert: list[0], context });
      }
    };
    for (const h of ledger.holdings) {
      if (h.quantity > 0) addIfMatch(h.ticker, 'Held');
    }
    for (const s of qualifiedRankedStocks) {
      addIfMatch(s.ticker, 'Momentum');
    }
    return items;
  }, [corporateActionsMap, ledger.holdings, qualifiedRankedStocks]);

  // Compute Rank-Decay Target Weights strictly from qualifiedRankedStocks.slice(0, 10):
  // Formula: Wi = 1 / (Rank^0.65) normalized to 100%, capped at 25% single stock maximum
  const targetStockWeights = useMemo(() => {
    const sorted = qualifiedRankedStocks.slice(0, 10);
    if (sorted.length === 0) return [];

    const rawWeights = sorted.map((_, idx) => 1 / Math.pow(idx + 1, 0.65));
    const rawSum = rawWeights.reduce((a, b) => a + b, 0);

    let normWeights = rawWeights.map((w) => (w / rawSum) * 100);

    // Apply 25% single stock maximum allocation cap
    const MAX_CAP = 25.0;
    let excess = 0;
    normWeights = normWeights.map((w) => {
      if (w > MAX_CAP) {
        excess += w - MAX_CAP;
        return MAX_CAP;
      }
      return w;
    });

    if (excess > 0) {
      const nonCappedCount = normWeights.filter((w) => w < MAX_CAP).length;
      if (nonCappedCount > 0) {
        const redistribution = excess / nonCappedCount;
        normWeights = normWeights.map((w) => (w < MAX_CAP ? Math.min(MAX_CAP, w + redistribution) : w));
      }
    }

    return sorted.map((stock, idx) => ({
      stock,
      rank: idx + 1,
      targetWeightPct: Number(normWeights[idx].toFixed(2)),
    }));
  }, [qualifiedRankedStocks]);

  const activeEodAnchorDate = macro.eodTradeDate || eodTradeDate;

  // Helper to generate fresh genuine rebalance orders on explicit demand
  const handleGenerateRebalanceOrders = (
    overrideCapital?: number,
    overrideInvestMore?: boolean,
    overrideDefensive?: boolean
  ) => {
    if (universeStocks.length === 0) return;
    const cap = overrideCapital ?? additionalCapitalAmount;
    const shouldAddCap = overrideInvestMore !== undefined ? overrideInvestMore : investMoreCapital;
    const isDefensive =
      overrideDefensive !== undefined
        ? overrideDefensive
        : macro.isDefensiveCash && !showHypotheticalEquities;

    const orders = generateRebalanceOrders(
      ledger,
      universeStocks,
      targetStockWeights,
      {
        isDefensiveCash: isDefensive,
        additionalCapital: !isStarterPortfolio && shouldAddCap ? cap : 0,
        isFirstWednesdaySIP: false,
        starterCapital: cap,
        universeFilters,
        goldBeesPrice: macro.goldBeesClose,
      }
    );
    stagingOrdersRef.current = orders;
    setStagingOrders(orders);
    saveStagingOrders(orders, ledger.portfolioId);
    const snapDate = activeEodAnchorDate;
    setSnapshotEodDate(snapDate);
    saveStagingSnapshotMeta(
      {
        eodTradeDate: snapDate,
        isEodAnchored: Boolean(isEodDataReady),
        generatedAt: new Date().toISOString(),
      },
      ledger.portfolioId
    );
  };

  const hasExecutedOrdersInBatch = useMemo(() => {
    return stagingOrders.some((o) => o.status === 'Executed');
  }, [stagingOrders]);

  // Toggle simulation mode for analytical research (only recalculates if no fills executed yet)
  const handleToggleHypotheticalSimulation = (enable: boolean) => {
    setShowHypotheticalEquities(enable);
    if (!stagingOrdersRef.current.some((o) => o.status === 'Executed')) {
      handleGenerateRebalanceOrders(undefined, undefined, macro.isDefensiveCash && !enable);
    }
  };

  // Load persisted staging snapshot on mount / portfolio switch, and ONLY auto-generate
  // if no snapshot exists yet (never regenerate when ledger updates after partial fills or intraday cmp ticks).
  useEffect(() => {
    if (universeStocks.length === 0 || (targetStockWeights.length === 0 && !macro.isDefensiveCash)) return;

    const portfolioChanged = loadedPortfolioIdRef.current !== ledger.portfolioId;
    if (portfolioChanged) {
      loadedPortfolioIdRef.current = ledger.portfolioId;
      const persisted = loadStagingOrders(ledger.portfolioId);
      const meta = loadStagingSnapshotMeta(ledger.portfolioId);

      if (persisted && persisted.length > 0) {
        stagingOrdersRef.current = persisted;
        setStagingOrders(persisted);
        setSnapshotEodDate(meta?.eodTradeDate || activeEodAnchorDate);

        // If the persisted batch was created before SQLite EOD finished warming up AND has zero fills,
        // upgrade it once when SQLite EOD becomes ready.
        if (
          isEodDataReady &&
          meta &&
          !meta.isEodAnchored &&
          !persisted.some((o) => o.status === 'Executed') &&
          !upgradedBootstrapRef.current[ledger.portfolioId]
        ) {
          upgradedBootstrapRef.current[ledger.portfolioId] = true;
          handleGenerateRebalanceOrders();
        }
        return;
      }

      // No snapshot persisted yet for this portfolio -> generate initial immutable snapshot
      handleGenerateRebalanceOrders();
      return;
    }

    // Same portfolio: only upgrade an un-executed pre-SQLite bootstrap snapshot once when SQLite EOD arrives
    if (
      isEodDataReady &&
      !upgradedBootstrapRef.current[ledger.portfolioId] &&
      !stagingOrdersRef.current.some((o) => o.status === 'Executed')
    ) {
      const meta = loadStagingSnapshotMeta(ledger.portfolioId);
      if (meta && !meta.isEodAnchored) {
        upgradedBootstrapRef.current[ledger.portfolioId] = true;
        handleGenerateRebalanceOrders();
      }
    }
  }, [ledger.portfolioId, isEodDataReady, universeStocks.length, targetStockWeights.length]);

  // Update staging orders with localStorage persistence
  const handleUpdateStagingOrders = (updated: StagingRebalanceOrder[]) => {
    stagingOrdersRef.current = updated;
    setStagingOrders(updated);
    saveStagingOrders(updated, ledger.portfolioId);
  };

  // Reset and recalculate staging queue
  const handleClearStaging = () => {
    clearStagingOrders(ledger.portfolioId);
    stagingOrdersRef.current = [];
    setStagingOrders([]);
  };

  // Handle Capital Mode toggle (only regenerates if no orders have been executed yet in this batch)
  const handleSetInvestMoreCapital = (enable: boolean) => {
    setInvestMoreCapital(enable);
    if (!stagingOrdersRef.current.some((o) => o.status === 'Executed')) {
      handleGenerateRebalanceOrders(additionalCapitalAmount, enable);
    }
  };

  // Handle Capital Amount change (only regenerates if no orders have been executed yet in this batch)
  const handleApplyCapital = (amount: number) => {
    if (isNaN(amount) || amount <= 0) return;
    setAdditionalCapitalAmount(amount);
    setCustomCapitalInput(String(amount));
    if (!stagingOrdersRef.current.some((o) => o.status === 'Executed')) {
      handleGenerateRebalanceOrders(amount, isStarterPortfolio ? false : investMoreCapital);
    }
  };

  // Calculate Dynamic Cash Rebalance Preview based on SELECTED pending orders
  const cashPreview = useMemo(() => {
    let cashReleased = 0;
    let cashRequired = 0;

    stagingOrders.forEach((o) => {
      if (!o.selected || o.status === 'Executed' || o.status === 'Skipped / Circuit Locked') return;

      const val = Math.abs(o.deltaQty) * o.executionPrice;
      if (o.signalType === 'SELL' || (o.deltaQty < 0 && o.signalType !== 'PARK TO GOLDBEES')) {
        cashReleased += val;
      } else if (o.signalType === 'BUY' || (o.deltaQty > 0 && o.signalType !== 'PARK TO GOLDBEES')) {
        cashRequired += val;
      }
    });

    const netCashFlow = cashReleased - cashRequired;
    const newAvailableCash = ledger.availableCash + activeAdditionalCapital + netCashFlow;

    // Remaining cash routed to GOLDBEES
    const goldOrder = stagingOrders.find(
      (o) =>
        o.signalType === 'PARK TO GOLDBEES' &&
        o.selected &&
        o.status !== 'Executed' &&
        o.status !== 'Skipped / Circuit Locked'
    );
    const goldDeployed = goldOrder ? Math.abs(goldOrder.deltaQty) * goldOrder.executionPrice : 0;
    const projectedPostRebalanceCash = newAvailableCash - goldDeployed;

    return {
      cashReleased,
      cashRequired,
      netCashFlow,
      newAvailableCash,
      goldDeployed,
      projectedPostRebalanceCash,
      finalBuffer: Math.max(0, projectedPostRebalanceCash),
    };
  }, [stagingOrders, ledger.availableCash, activeAdditionalCapital]);

  // Identify any unheld Top 10 target stocks skipped because 1 share exceeded their target slot budget (sized on EOD close)
  const skippedUnaffordableTargets = useMemo(() => {
    if (macro.isDefensiveCash && !showHypotheticalEquities) return [];
    const heldTickers = new Set(ledger.holdings.map((h) => h.ticker.toUpperCase()));
    const stagedTickers = new Set(stagingOrders.map((o) => o.ticker.toUpperCase()));
    return targetStockWeights
      .filter((t) => {
        const upper = t.stock.ticker.toUpperCase();
        if (heldTickers.has(upper) || stagedTickers.has(upper)) return false;
        const eodPrice = t.stock.lastClose || t.stock.cmp || 0;
        const slotCap = effectiveRebalanceCapital * (t.targetWeightPct / 100);
        return eodPrice > 0 && eodPrice > slotCap;
      })
      .map((t) => ({
        ticker: t.stock.ticker,
        rank: t.rank,
        cmp: t.stock.lastClose || t.stock.cmp || 0,
        slotCap: effectiveRebalanceCapital * (t.targetWeightPct / 100),
      }));
  }, [
    macro.isDefensiveCash,
    showHypotheticalEquities,
    ledger.holdings,
    stagingOrders,
    targetStockWeights,
    effectiveRebalanceCapital,
  ]);

  return (
    <div className="space-y-6">
      {/* SUCCESS RECONCILIATION TOAST NOTIFICATION */}
      {lastCommittedNotice && (
        <div className="bg-emerald-950 text-white p-4 rounded-2xl border border-emerald-800 shadow-xl flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-500 text-emerald-950 flex items-center justify-center font-bold">
              <Check className="w-5 h-5" />
            </div>
            <div>
              <div className="font-bold text-sm text-emerald-100">
                Wednesday Rebalance Reconciled &amp; Committed! ({lastCommittedNotice.timestamp})
              </div>
              <div className="text-xs text-emerald-300 mt-0.5">
                Synchronized <strong>{lastCommittedNotice.count} order fills</strong> into Portfolio Ledger • Cash released: ₹
                {lastCommittedNotice.cashReleased.toLocaleString('en-IN', { maximumFractionDigits: 0 })} • Cash deployed: ₹
                {lastCommittedNotice.cashDeployed.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </div>
            </div>
          </div>
          {onNavigateToLedger && (
            <button
              onClick={onNavigateToLedger}
              className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 text-emerald-950 hover:bg-emerald-400 transition-colors shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <span>View Portfolio Ledger</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      {/* 2. REAL-TIME STRATEGY HEALTH & CIRCUIT BREAKERS (HUD) */}
      <div className="bg-slate-950 text-white rounded-2xl border border-slate-800 p-5 shadow-lg overflow-hidden">
        {/* HUD Mission-Control Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b border-slate-800">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold shrink-0 ${
                macro.isDefensiveCash ? 'bg-amber-500/20 text-amber-400 border border-amber-500/40' : 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/40'
              }`}
            >
              <Activity className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-mono font-bold tracking-widest uppercase text-slate-400">
                  Mission Control Telemetry
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-800 text-emerald-400 border border-slate-700 inline-flex items-center gap-1">
                  <Calendar className="w-2.5 h-2.5" />
                  <span>EOD Signal Session: {activeEodAnchorDate || 'Pending SQLite EOD'}</span>
                </span>
              </div>
              <h2 className="text-lg font-black tracking-tight text-white flex items-center gap-2">
                Strategy Health &amp; Circuit Breakers
              </h2>
            </div>
          </div>

          {/* Global Strategy State Banner */}
          <div className="flex items-center gap-2">
            {macro.isDefensiveCash ? (
              <div className="px-3.5 py-1.5 rounded-xl bg-amber-950/80 border border-amber-600/70 text-amber-200 text-xs font-bold flex items-center gap-2 shadow-xs">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
                <span>DEFENSIVE REGIME TRIGGERED (Deploy GOLDBEES)</span>
              </div>
            ) : (
              <div className="px-3.5 py-1.5 rounded-xl bg-emerald-950/80 border border-emerald-600/70 text-emerald-300 text-xs font-bold flex items-center gap-2 shadow-xs">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                <span>ALL SYSTEMS GREEN (Risk-On Regime)</span>
              </div>
            )}
          </div>
        </div>

        {/* 3 Telemetry Gauges */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4">
          {/* India VIX Monitor */}
          <div className="bg-slate-900/90 rounded-xl p-4 border border-slate-800/80 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-mono uppercase font-semibold">India VIX Monitor</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  macro.vix.isTriggered ? 'bg-rose-950 text-rose-300 border border-rose-800' : 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                }`}
              >
                {macro.vix.isTriggered ? 'SPIKE / HALTED' : 'SAFE / NORMAL'}
              </span>
            </div>
            <div className="my-2 flex items-baseline justify-between">
              <div className="text-3xl font-black font-mono text-white">
                {macro.vix.level.toFixed(2)}
              </div>
              <div className="text-xs font-mono text-slate-400">
                Threshold: <strong className="text-slate-200">&gt; 30</strong>
              </div>
            </div>
            {/* Visual Gauge Bar */}
            <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  macro.vix.level > 25 ? (macro.vix.level > 30 ? 'bg-rose-500' : 'bg-amber-400') : 'bg-emerald-400'
                }`}
                style={{ width: `${Math.min(100, (macro.vix.level / 40) * 100)}%` }}
              />
            </div>
            <div className="text-[11px] text-slate-400 mt-2">
              Rule: Halt equity rebalance and convert to safe haven when VIX &gt; 30.
            </div>
          </div>

          {/* Macro Trend Filter (Nifty 500 < 200 SMA) */}
          <div className="bg-slate-900/90 rounded-xl p-4 border border-slate-800/80 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-mono uppercase font-semibold">Macro Trend Filter</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  macro.benchmark.isTriggered ? 'bg-amber-950 text-amber-300 border border-amber-800' : 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                }`}
              >
                {!macro.isEodLocked && macro.benchmark.indexLevel <= 0
                  ? 'SYNCING EOD...'
                  : macro.benchmark.isTriggered
                  ? 'BELOW 200 SMA'
                  : 'BULLISH (> 200 SMA)'}
              </span>
            </div>
            <div className="my-2 flex items-baseline justify-between">
              <div>
                <div className="text-2xl font-black font-mono text-white">
                  {macro.benchmark.indexLevel.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
                </div>
                <div className="text-[11px] font-mono text-slate-400">
                  Nifty 500 Benchmark
                </div>
              </div>
              <div className="text-right font-mono text-xs">
                <div className="text-slate-300">200 SMA: {macro.benchmark.sma200.toLocaleString('en-IN', { maximumFractionDigits: 1 })}</div>
                <div className={`font-bold ${macro.benchmark.diffPct >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                  {macro.benchmark.diffPct >= 0 ? '+' : ''}{macro.benchmark.diffPct.toFixed(2)}%
                </div>
              </div>
            </div>
            <div className="text-[11px] text-slate-400 mt-1">
              Rule: Nifty 500 &lt; 200-day SMA locks strategy in safe haven cash capital preservation regime.
            </div>
          </div>

          {/* Market Breadth Health (< 40% above 50 EMA) */}
          <div className="bg-slate-900/90 rounded-xl p-4 border border-slate-800/80 flex flex-col justify-between">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-mono uppercase font-semibold">Market Breadth Health</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                  macro.breadth.isTriggered
                    ? 'bg-rose-950 text-rose-300 border border-rose-800'
                    : !macro.isEodLocked
                    ? 'bg-slate-800 text-slate-300 border border-slate-700'
                    : 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                }`}
              >
                {!macro.isEodLocked && !macro.breadth.totalCount
                  ? 'SYNCING 50-EMA...'
                  : macro.breadth.isTriggered
                  ? 'DEFENSIVE MODE'
                  : 'ACTIVE RISK-ON'}
              </span>
            </div>
            <div className="my-2 flex items-baseline justify-between">
              <div>
                <div className="text-3xl font-black font-mono text-white">
                  {!macro.isEodLocked && !macro.breadth.totalCount
                    ? '—'
                    : `${macro.breadth.level.toFixed(1)}%`}
                </div>
                {macro.breadth.totalCount ? (
                  <div className="text-[11px] font-mono text-slate-400">
                    {macro.breadth.aboveCount} / {macro.breadth.totalCount} stocks &ge; 50 EMA
                  </div>
                ) : null}
              </div>
              <div className="text-xs font-mono text-slate-400">
                Exit &lt; <strong>40%</strong> • Re-entry &ge; <strong>40%</strong>
              </div>
            </div>
            {/* Visual Breadth Gauge */}
            <div className="w-full bg-slate-800 h-2 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${
                  macro.breadth.level >= 50 ? 'bg-emerald-400' : macro.breadth.level >= 40 ? 'bg-amber-400' : 'bg-rose-500'
                }`}
                style={{ width: `${Math.min(100, macro.breadth.level)}%` }}
              />
            </div>
            <div className="text-[11px] text-slate-400 mt-2">
              Rule: Require broad constituent participation. Exit risk assets when &lt; 40% of stocks exceed 50 EMA.
            </div>
          </div>
        </div>
      </div>

      {/* 1. STRATEGY RULES & QUANT SPECIFICATION MATRIX */}
      <SummaryComparisonGuide defaultOpen={false} />

      {/* 1B. QUALIFIED MOMENTUM UNIVERSE RANKING (MATCHES MOMENTUM UNIVERSE 1..N) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 sm:p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                <Layers className="w-4 h-4 text-emerald-600" />
                <span>Qualified Momentum Universe ({qualifiedRankedStocks.length} Leaders)</span>
              </h3>
              {activeEodAnchorDate && (
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-900 text-emerald-400">
                  EOD Signal Session: {activeEodAnchorDate}
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Hard-filtered on finalized EOD Close (Triple Overlap + 52W High gatekeeper, excluding GOLDBEES/LIQUIDBEES) • Ranks #1–#{Math.max(1, qualifiedRankedStocks.length)} • Top 10 target weights &amp; Top 35 retention buffer.
            </p>
          </div>
          <div className="text-[11px] font-mono text-slate-600 bg-slate-100 px-2.5 py-1 rounded-lg border border-slate-200 shrink-0">
            Top 10 Targets: <strong>{targetStockWeights.length}</strong> / Qualified: <strong>{qualifiedRankedStocks.length}</strong>
          </div>
        </div>

        {upcomingCockpitAlerts.length > 0 && (
          <div className="p-3 rounded-xl bg-amber-50/90 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950">
            <div className="flex items-center gap-2 flex-wrap">
              <CalendarClock className="w-4 h-4 text-amber-700 shrink-0" />
              <span className="font-bold">
                Upcoming Corporate Actions on Portfolio / Qualified Leaders ({upcomingCockpitAlerts.length}):
              </span>
              {upcomingCockpitAlerts.slice(0, 6).map(({ ticker, alert, context }, idx) => (
                <span key={ticker} className="font-mono text-[11px] font-semibold">
                  {idx > 0 ? '• ' : ''}
                  {ticker} [{context}] ({alert.actionType} Ex {formatCorporateActionExLabel(alert)})
                </span>
              ))}
            </div>
            {onNavigateToCorporateActions && (
              <button
                type="button"
                onClick={onNavigateToCorporateActions}
                className="text-[11px] font-bold text-amber-900 hover:text-amber-950 underline shrink-0 self-start sm:self-auto cursor-pointer"
              >
                View All Corp Actions →
              </button>
            )}
          </div>
        )}

        {qualifiedRankedStocks.length === 0 ? (
          <div className="text-xs text-slate-500 py-3 text-center bg-slate-50 rounded-xl border border-slate-100">
            No constituents currently pass all hard Momentum Universe gatekeepers.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-2">
            {qualifiedRankedStocks.map((stock, idx) => {
              const rank = idx + 1;
              const targetEntry = targetStockWeights.find(
                (t) => t.stock.ticker.toUpperCase() === stock.ticker.toUpperCase()
              );
              const isHeld = ledger.holdings.some(
                (h) => h.ticker.toUpperCase() === stock.ticker.toUpperCase()
              );
              const tickerActions = corporateActionsMap?.get(
                stock.ticker.toUpperCase().replace(/\.NS$/i, '')
              );
              const hasUpcomingAction = Boolean(tickerActions && tickerActions.length > 0);
              const eodClose = stock.lastClose || stock.cmp;
              return (
                <div
                  key={stock.ticker}
                  className={`p-2.5 rounded-xl border text-xs flex items-center justify-between gap-2 ${
                    hasUpcomingAction
                      ? 'bg-amber-50/60 border-amber-300 ring-1 ring-amber-200'
                      : rank <= 10
                      ? 'bg-emerald-50/50 border-emerald-200/90'
                      : rank <= 35
                      ? 'bg-slate-50 border-slate-200'
                      : 'bg-amber-50/40 border-amber-200'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-bold">
                        #{rank}
                      </span>
                      <span className="font-bold text-slate-900 truncate">{stock.ticker}</span>
                      {isHeld && (
                        <span className="px-1.5 py-0.2 rounded bg-indigo-100 text-indigo-800 text-[9px] font-bold">
                          HELD
                        </span>
                      )}
                      <CorporateActionBadge alerts={tickerActions} compact />
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono mt-1">
                      EOD ₹{eodClose.toLocaleString('en-IN', { maximumFractionDigits: 1 })} • Score{' '}
                      {(stock.compositeMomentumScore ?? 0).toFixed(1)}
                    </div>
                  </div>
                  <div className="text-right font-mono shrink-0">
                    {targetEntry ? (
                      <div className="text-[11px] font-bold text-emerald-700">
                        {targetEntry.targetWeightPct.toFixed(1)}%
                      </div>
                    ) : (
                      <div className="text-[10px] font-semibold text-slate-500">
                        {rank <= 35 ? 'Buffer' : '> #35'}
                      </div>
                    )}
                    <div className="text-[10px] text-slate-400">
                      {(stock.pctFrom52WHigh ?? 0).toFixed(1)}% 52W
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 2. WEDNESDAY REBALANCE SECTION: CONTEXTUAL RECOMMENDATIONS & STAGING GRID */}
      <div className="space-y-4">
        {/* Contextual Rebalance & Capital Ingestion Toolbar Header */}
        <div className={`rounded-2xl border p-5 sm:p-6 shadow-md space-y-4 text-white ${
          macro.isDefensiveCash
            ? 'bg-linear-to-r from-red-950 via-slate-900 to-amber-950 border-red-800/80'
            : 'bg-linear-to-r from-slate-900 via-slate-800 to-indigo-950 border-slate-800'
        }`}>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-bold shrink-0 ${
                macro.isDefensiveCash
                  ? 'bg-red-500/20 text-red-300 border border-red-500/30'
                  : isStarterPortfolio
                  ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                  : investMoreCapital
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30'
                  : 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
              }`}>
                {macro.isDefensiveCash ? (
                  <Shield className="w-6 h-6 text-red-300" />
                ) : isStarterPortfolio ? (
                  <Sparkles className="w-6 h-6 text-blue-300" />
                ) : (
                  <Clock className="w-6 h-6 text-emerald-300" />
                )}
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                    macro.isDefensiveCash
                      ? 'bg-red-500 text-white animate-pulse'
                      : isStarterPortfolio
                      ? 'bg-blue-400 text-slate-950'
                      : investMoreCapital
                      ? 'bg-emerald-400 text-slate-950'
                      : 'bg-amber-400 text-slate-950'
                  }`}>
                    {macro.isDefensiveCash
                      ? 'MACRO CIRCUIT BREAKER TRIGGERED (DEFENSIVE CASH)'
                      : isStarterPortfolio
                      ? 'STARTER PORTFOLIO SETUP (0 HOLDINGS)'
                      : investMoreCapital
                      ? `REBALANCE + NEW CAPITAL (+₹${additionalCapitalAmount.toLocaleString('en-IN')})`
                      : 'EXISTING PORTFOLIO REBALANCE'}
                  </span>
                  <span className="text-xs font-mono text-slate-300">
                    {isStarterPortfolio
                      ? `Starting Capital: ₹${additionalCapitalAmount.toLocaleString('en-IN')}`
                      : investMoreCapital
                      ? `Portfolio: ₹${Math.round(totalPortfolioEquity).toLocaleString('en-IN')} + ₹${additionalCapitalAmount.toLocaleString('en-IN')} New = ₹${Math.round(effectiveRebalanceCapital).toLocaleString('en-IN')}`
                      : `Portfolio Value: ₹${Math.round(totalPortfolioEquity).toLocaleString('en-IN')}`}
                  </span>
                </div>
                <h3 className="text-lg sm:text-xl font-black text-white mt-1">
                  {macro.isDefensiveCash
                    ? `Defensive Capital Guard: 100% Routed to GOLDBEES (₹${Math.round(effectiveRebalanceCapital).toLocaleString('en-IN')})`
                    : isStarterPortfolio
                    ? 'Starter Momentum Setup: Where to Start'
                    : investMoreCapital
                    ? `Portfolio Rebalance with +₹${additionalCapitalAmount.toLocaleString('en-IN')} New Capital`
                    : 'Systematic Portfolio Rebalance (Existing Portfolio)'}
                </h3>
                <p className="text-xs text-slate-300 mt-1 max-w-3xl leading-relaxed">
                  {macro.isDefensiveCash
                    ? `One or more macro circuit breakers are active (RED). Under the Moneta OS risk protocol, single-stock equity buying is strictly locked out (0.0% single-stock exposure). 100% of your ₹${Math.round(effectiveRebalanceCapital).toLocaleString('en-IN')} capital is routed to GOLDBEES (Gold ETF) to protect capital until benchmark conditions recover.`
                    : isStarterPortfolio
                    ? `Your portfolio value is ₹0 (clean unstarted state). Moneta OS has evaluated the Nifty 500 universe and calculated your optimal starting entry allocation across the Top 10 momentum leaders weighted by the Rank-Decay formula (1 / Rank^0.65) for ₹${additionalCapitalAmount.toLocaleString('en-IN')}.`
                    : investMoreCapital
                    ? `Audits your existing holdings against the Top 35 Retention Buffer and deploys your additional ₹${additionalCapitalAmount.toLocaleString('en-IN')} across the Top 10 momentum leaders using Rank-Decay weights.`
                    : `Audits your existing portfolio against the Top 35 Retention Buffer with zero new capital added — exiting only positions ranked beyond #35 and rebalancing weights within your current ₹${Math.round(totalPortfolioEquity).toLocaleString('en-IN')} equity.`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 self-start md:self-auto shrink-0 flex-wrap">
              {macro.isDefensiveCash && (
                <button
                  onClick={() => handleToggleHypotheticalSimulation(!showHypotheticalEquities)}
                  className={`px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all shadow-xs flex items-center gap-2 cursor-pointer ${
                    showHypotheticalEquities
                      ? 'bg-amber-400 hover:bg-amber-300 text-slate-950 font-black ring-2 ring-amber-300'
                      : 'bg-slate-800 hover:bg-slate-700 text-purple-200 border border-purple-500/40'
                  }`}
                  title="Toggle between recommended GOLDBEES single-row safe-haven and hypothetical stock simulation"
                >
                  {showHypotheticalEquities ? (
                    <>
                      <Shield className="w-3.5 h-3.5 text-slate-950" />
                      <span>Back to Goldbees (Recommended)</span>
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5 text-purple-300" />
                      <span>Simulate Stock Allocation</span>
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Interactive Rebalance Capital Prompt */}
          <div className="pt-3.5 border-t border-slate-800/80 space-y-3 text-xs">
            {!isStarterPortfolio ? (
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <span className="text-slate-200 font-bold flex items-center gap-1.5">
                    <DollarSign className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span>Do you want to invest more money in this rebalance?</span>
                  </span>
                  <div className="inline-flex items-center bg-slate-950/70 p-1 rounded-xl border border-slate-700/80 self-start">
                    <button
                      type="button"
                      onClick={() => handleSetInvestMoreCapital(false)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        !investMoreCapital
                          ? 'bg-amber-400 text-slate-950 shadow-xs'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      No — Rebalance Existing
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetInvestMoreCapital(true)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                        investMoreCapital
                          ? 'bg-emerald-400 text-slate-950 shadow-xs'
                          : 'text-slate-300 hover:text-white'
                      }`}
                    >
                      Yes — Add New Capital
                    </button>
                  </div>
                </div>

                {investMoreCapital && (
                  <div className="flex items-center gap-2.5 flex-wrap bg-slate-950/50 px-3 py-2 rounded-xl border border-emerald-500/30">
                    <span className="text-emerald-300 font-semibold">How much?</span>
                    <div className="flex items-center gap-1.5">
                      {[25000, 50000, 100000].map((amt) => (
                        <button
                          key={amt}
                          type="button"
                          onClick={() => handleApplyCapital(amt)}
                          className={`px-2.5 py-1 rounded-lg font-mono font-bold text-xs transition-colors cursor-pointer ${
                            additionalCapitalAmount === amt
                              ? 'bg-emerald-500 text-slate-950 shadow-xs'
                              : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                          }`}
                        >
                          ₹{(amt / 1000).toFixed(0)}k
                        </button>
                      ))}
                    </div>

                    {/* Custom Amount Input */}
                    <div className="flex items-center gap-1 bg-slate-800/90 px-2 py-0.5 rounded-lg border border-slate-700">
                      <span className="text-slate-400 font-mono">₹</span>
                      <input
                        type="number"
                        min={1}
                        value={customCapitalInput}
                        onChange={(e) => setCustomCapitalInput(e.target.value)}
                        onBlur={() => {
                          const parsed = parseFloat(customCapitalInput);
                          if (!isNaN(parsed) && parsed > 0) {
                            handleApplyCapital(parsed);
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            const parsed = parseFloat(customCapitalInput);
                            if (!isNaN(parsed) && parsed > 0) {
                              handleApplyCapital(parsed);
                            }
                          }
                        }}
                        className="w-24 bg-transparent text-white font-mono text-xs focus:outline-hidden"
                        placeholder="Enter amount"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        const parsed = parseFloat(customCapitalInput);
                        if (!isNaN(parsed) && parsed > 0) {
                          handleApplyCapital(parsed);
                        }
                      }}
                      className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="flex items-center gap-3 flex-wrap">
                <span className="text-slate-200 font-bold flex items-center gap-1.5">
                  <DollarSign className="w-4 h-4 text-emerald-400" />
                  <span>How much starting capital would you like to invest?</span>
                </span>
                <div className="flex items-center gap-1.5">
                  {[25000, 50000, 100000].map((amt) => (
                    <button
                      key={amt}
                      type="button"
                      onClick={() => handleApplyCapital(amt)}
                      className={`px-2.5 py-1 rounded-lg font-mono font-bold text-xs transition-colors cursor-pointer ${
                        additionalCapitalAmount === amt
                          ? 'bg-emerald-500 text-slate-950 shadow-xs'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      ₹{(amt / 1000).toFixed(0)}k
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 bg-slate-800/90 px-2 py-0.5 rounded-lg border border-slate-700">
                  <span className="text-slate-400 font-mono">₹</span>
                  <input
                    type="number"
                    min={1}
                    value={customCapitalInput}
                    onChange={(e) => setCustomCapitalInput(e.target.value)}
                    onBlur={() => {
                      const parsed = parseFloat(customCapitalInput);
                      if (!isNaN(parsed) && parsed > 0) {
                        handleApplyCapital(parsed);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        const parsed = parseFloat(customCapitalInput);
                        if (!isNaN(parsed) && parsed > 0) {
                          handleApplyCapital(parsed);
                        }
                      }
                    }}
                    className="w-24 bg-transparent text-white font-mono text-xs focus:outline-hidden"
                    placeholder="Enter amount"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const parsed = parseFloat(customCapitalInput);
                    if (!isNaN(parsed) && parsed > 0) {
                      handleApplyCapital(parsed);
                    }
                  }}
                  className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors cursor-pointer"
                >
                  Apply
                </button>
              </div>
            )}
          </div>
        </div>

        {/* ACTIVE REBALANCE STAGING GRID */}
        {stagingOrders.length > 0 ? (
          <div className="space-y-3">
            {skippedUnaffordableTargets.length > 0 && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200/90 text-amber-950 text-xs flex items-start gap-2.5">
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Cash-Conserving Budget Guard: </span>
                  {skippedUnaffordableTargets.map((s, idx) => (
                    <span key={s.ticker}>
                      {idx > 0 ? ', ' : ''}
                      <span className="font-mono font-bold">{s.ticker}</span> (Rank #{s.rank}, 1 share = ₹
                      {Math.round(s.cmp).toLocaleString('en-IN')} vs ₹{Math.round(s.slotCap).toLocaleString('en-IN')} slot)
                    </span>
                  ))}{' '}
                  {skippedUnaffordableTargets.length === 1 ? 'was' : 'were'} skipped because a single share exceeds its
                  target allocation. Its weight was redistributed across the remaining affordable Top 10 leaders so buys
                  never exceed available cash + sell proceeds.
                </div>
              </div>
            )}
            <RebalanceStagingGrid
              ledger={ledger}
              onUpdateLedger={onUpdateLedger}
              stagingOrders={stagingOrders}
              onUpdateStagingOrders={handleUpdateStagingOrders}
              universeStocks={universeStocks}
              onResetStaging={() => handleGenerateRebalanceOrders()}
              onNavigateToLedger={onNavigateToLedger}
              cashPreview={cashPreview}
              additionalCapital={activeAdditionalCapital}
              eodTradeDate={activeEodAnchorDate}
              snapshotEodDate={snapshotEodDate}
              corporateActionsMap={corporateActionsMap}
            />
          </div>
        ) : (
          <div className="p-8 text-center bg-white rounded-2xl border border-slate-200/90 shadow-xs space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <Sparkles className="w-6 h-6 text-slate-600" />
            </div>
            <div className="text-sm font-bold text-slate-900">
              No Rebalance Suggestions Staged
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              Click below to evaluate the latest momentum rankings and generate systematic suggestions.
            </p>
            <button
              onClick={() => handleGenerateRebalanceOrders()}
              className="px-5 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition-colors cursor-pointer inline-flex items-center gap-2"
            >
              <Play className="w-3.5 h-3.5 text-emerald-400" />
              <span>Generate Strategy Suggestions</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
