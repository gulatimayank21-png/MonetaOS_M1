import React, { useState, useMemo, useEffect } from 'react';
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
} from 'lucide-react';
import {
  PortfolioLedgerState,
  StagingRebalanceOrder,
  loadStagingOrders,
  saveStagingOrders,
  clearStagingOrders,
  generateRebalanceOrders,
} from '../utils/portfolioLedgerManager';
import { StockRecord } from '../types';
import { useMacroCircuitBreakers } from '../hooks/useMacroCircuitBreakers';
import { RebalanceStagingGrid } from './staging/RebalanceStagingGrid';

interface StrategyCockpitViewProps {
  ledger: PortfolioLedgerState;
  onUpdateLedger: (updated: PortfolioLedgerState) => void;
  universeStocks: StockRecord[];
  monthlySipAmount?: number;
  onNavigateToLedger?: () => void;
}

export const StrategyCockpitView: React.FC<StrategyCockpitViewProps> = ({
  ledger,
  onUpdateLedger,
  universeStocks,
  monthlySipAmount = 25000,
  onNavigateToLedger,
}) => {
  // Fetch real-time macro telemetry & circuit breakers
  const macro = useMacroCircuitBreakers(undefined, universeStocks);

  // Capital & SIP Ingestion State
  const [sipAmount, setSipAmount] = useState<number>(monthlySipAmount);
  const [includeSipTranche, setIncludeSipTranche] = useState<boolean>(true);
  const [customCapitalInput, setCustomCapitalInput] = useState<string>(String(monthlySipAmount));
  const [showHypotheticalEquities, setShowHypotheticalEquities] = useState<boolean>(false);

  // Rebalance Staging Grid orders state
  const [stagingOrders, setStagingOrders] = useState<StagingRebalanceOrder[]>([]);
  const [hasInitializedStaging, setHasInitializedStaging] = useState(false);
  const [lastCommittedNotice, setLastCommittedNotice] = useState<{
    count: number;
    cashReleased: number;
    cashDeployed: number;
    timestamp: string;
  } | null>(null);

  // Date context calculation (Today vs Wednesday vs 1st Wednesday of Month)
  const dateContext = useMemo(() => {
    const now = new Date();
    const currentDay = now.getDay(); // 0 is Sunday, 3 is Wednesday
    const isWed = currentDay === 3;
    const isFirstWed = isWed && now.getDate() <= 7;

    let daysUntilWed = (3 - currentDay + 7) % 7;
    if (daysUntilWed === 0 && !isWed) {
      daysUntilWed = 7;
    }
    const nextWed = new Date(now.getTime() + (daysUntilWed === 0 ? 0 : daysUntilWed) * 24 * 60 * 60 * 1000);
    const dateFormatted = nextWed.toLocaleDateString('en-IN', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    const currentYear = now.getFullYear();
    const currentMonth = now.getMonth();
    const nextFirst = new Date(currentYear, currentMonth + 1, 1);
    const diffMs = nextFirst.getTime() - now.getTime();
    const diffDays = Math.max(1, Math.ceil(diffMs / (1000 * 60 * 60 * 24)));
    const monthName = nextFirst.toLocaleString('en-US', { month: 'short' });

    return {
      isTodayWednesday: isWed,
      isFirstWednesdayOfMonth: isFirstWed,
      daysUntilWednesday: daysUntilWed,
      wednesdayDateFormatted: dateFormatted,
      daysUntilNextFirst: diffDays,
      nextFirstDateStr: `1st ${monthName} ${currentYear}`,
    };
  }, []);

  const sipCountdown = useMemo(() => ({
    days: dateContext.daysUntilNextFirst,
    targetDateStr: dateContext.nextFirstDateStr,
  }), [dateContext]);

  const wednesdayCountdown = useMemo(() => ({
    days: dateContext.daysUntilWednesday,
    dateFormatted: dateContext.wednesdayDateFormatted,
    isTodayWednesday: dateContext.isTodayWednesday,
  }), [dateContext]);

  // Calculate Total Portfolio Value
  const totalPortfolioEquity = useMemo(() => {
    const holdingsVal = ledger.holdings.reduce(
      (acc, h) => acc + h.quantity * (h.currentPrice || h.avgCostPrice),
      0
    );
    return holdingsVal + (ledger.availableCash || 0);
  }, [ledger]);

  const isStarterPortfolio = ledger.holdings.length === 0 && totalPortfolioEquity <= 0;

  // Compute Rank-Decay Target Weights for Top 10 stocks:
  // Formula: Wi = 1 / (Rank^0.65) normalized to 100%, capped at 25% single stock maximum
  const targetStockWeights = useMemo(() => {
    const sorted = [...universeStocks]
      .filter((s) => s.ticker !== 'GOLDBEES')
      .sort((a, b) => {
        const scoreA = a.compositeMomentumScore ?? (a.return1Y + a.return3M);
        const scoreB = b.compositeMomentumScore ?? (b.return1Y + b.return3M);
        return scoreB - scoreA;
      })
      .slice(0, 10);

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
  }, [universeStocks]);

  // Helper to generate fresh genuine rebalance orders on demand or on Wednesday
  const handleGenerateRebalanceOrders = (
    overrideCapital?: number,
    overrideSipMode?: boolean,
    overrideDefensive?: boolean
  ) => {
    if (universeStocks.length === 0) return;
    const cap = overrideCapital ?? sipAmount;
    const sipMode = overrideSipMode !== undefined ? overrideSipMode : includeSipTranche;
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
        additionalCapital: cap,
        isFirstWednesdaySIP: sipMode,
        starterCapital: cap,
      }
    );
    setStagingOrders(orders);
    saveStagingOrders(orders);
  };

  // Toggle simulation mode for analytical research
  const handleToggleHypotheticalSimulation = (enable: boolean) => {
    setShowHypotheticalEquities(enable);
    handleGenerateRebalanceOrders(sipAmount, includeSipTranche, enable ? false : macro.isDefensiveCash);
  };

  // Auto-evaluate & populate recommendations on mount or when universe stocks or macro regime updates
  useEffect(() => {
    if (universeStocks.length === 0) return;

    const shouldBeDefensive = macro.isDefensiveCash && !showHypotheticalEquities;

    if (!hasInitializedStaging) {
      const saved = loadStagingOrders();
      const hasEquityBuys = saved && saved.some((o) => o.assetClass === 'EQUITY' && o.signalType === 'BUY');
      
      // If saved orders contain equity buys during a defensive regime without simulation, regenerate pure GOLDBEES
      if (saved && saved.length > 0 && !(shouldBeDefensive && hasEquityBuys)) {
        setStagingOrders(saved);
      } else {
        handleGenerateRebalanceOrders(sipAmount, includeSipTranche, shouldBeDefensive);
      }
      setHasInitializedStaging(true);
    } else if (shouldBeDefensive) {
      // Ensure that when in defensive mode and not simulating, we don't hold stale equity buys
      const hasEquityBuys = stagingOrders.some((o) => o.assetClass === 'EQUITY' && o.signalType === 'BUY');
      if (hasEquityBuys) {
        handleGenerateRebalanceOrders(sipAmount, includeSipTranche, true);
      }
    }
  }, [universeStocks.length, hasInitializedStaging, macro.isDefensiveCash, showHypotheticalEquities]);

  // Update staging orders with localStorage persistence
  const handleUpdateStagingOrders = (updated: StagingRebalanceOrder[]) => {
    setStagingOrders(updated);
    saveStagingOrders(updated);
  };

  // Reset and recalculate staging queue
  const handleClearStaging = () => {
    clearStagingOrders();
    setStagingOrders([]);
  };

  // Handle Capital Change
  const handleApplyCapital = (amount: number) => {
    setSipAmount(amount);
    setCustomCapitalInput(String(amount));
    handleGenerateRebalanceOrders(amount, includeSipTranche);
  };

  // Calculate Dynamic Cash Rebalance Preview based on SELECTED orders
  const cashPreview = useMemo(() => {
    let cashReleased = 0;
    let cashRequired = 0;

    stagingOrders.forEach((o) => {
      if (!o.selected || o.status === 'Skipped / Circuit Locked') return;

      const val = Math.abs(o.deltaQty) * o.executionPrice;
      if (o.signalType === 'SELL' || (o.deltaQty < 0 && o.signalType !== 'PARK TO GOLDBEES')) {
        cashReleased += val;
      } else if (o.signalType === 'BUY' || (o.deltaQty > 0 && o.signalType !== 'PARK TO GOLDBEES')) {
        cashRequired += val;
      }
    });

    const netCashFlow = cashReleased - cashRequired;
    const newAvailableCash = ledger.availableCash + netCashFlow;

    // Remaining cash routed to GOLDBEES
    const goldOrder = stagingOrders.find((o) => o.signalType === 'PARK TO GOLDBEES' && o.selected);
    const goldDeployed = goldOrder ? Math.abs(goldOrder.deltaQty) * goldOrder.executionPrice : 0;
    const finalBuffer = newAvailableCash - goldDeployed;

    return {
      cashReleased,
      cashRequired,
      netCashFlow,
      newAvailableCash,
      goldDeployed,
      finalBuffer: Math.max(0, finalBuffer),
    };
  }, [stagingOrders, ledger.availableCash]);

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
              <div className="flex items-center gap-2">
                <span className="text-xs font-mono font-bold tracking-widest uppercase text-slate-400">
                  Mission Control Telemetry
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-slate-800 text-slate-300">
                  REAL-TIME MARKET HUD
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
                {macro.benchmark.isTriggered ? 'BELOW 200 SMA' : 'BULLISH (&gt; 200 SMA)'}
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
                  macro.breadth.level < 40 ? 'bg-rose-950 text-rose-300 border border-rose-800' : 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                }`}
              >
                {macro.breadth.level < 40 ? 'DEFENSIVE MODE' : 'ACTIVE RISK-ON'}
              </span>
            </div>
            <div className="my-2 flex items-baseline justify-between">
              <div className="text-3xl font-black font-mono text-white">
                {macro.breadth.level.toFixed(1)}%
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

      {/* 1. STRATEGY ARCHITECTURE & CONFIGURATION MATRIX */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h3 className="text-base font-black text-slate-950 tracking-tight flex items-center gap-2">
              <Sliders className="w-4 h-4 text-emerald-600" />
              <span>Strategy Architecture &amp; Configuration Matrix</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Automated quantitative model rules running on top of Moneta OS execution ledger.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-xl bg-slate-100 text-slate-800 font-mono text-xs font-bold border border-slate-200">
              NON-BROKER QUANT SPEC
            </span>
          </div>
        </div>

        {/* 4 Thematic Telemetry Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Card 1: Capital & Accumulation Engine */}
          <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs text-slate-500 font-mono font-semibold uppercase">
                <span>Accumulation Engine</span>
                <DollarSign className="w-3.5 h-3.5 text-blue-600" />
              </div>
              <div className="mt-2 text-sm font-bold text-slate-900">
                Pure Systematic SIP
              </div>
              <div className="text-xs text-slate-600 space-y-1 mt-1 font-mono">
                <div>Monthly Ingestion: <strong>₹25,000</strong></div>
                <div>Executes: <strong>1st of every month</strong></div>
                <div>Annual Step-Up: <strong>10% compounding</strong></div>
              </div>
            </div>
            {/* Next Ingestion Date countdown badge */}
            <div className="px-2.5 py-1.5 rounded-lg bg-blue-50 border border-blue-200 text-blue-900 text-xs font-semibold flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span>Next SIP: <strong>{sipCountdown.targetDateStr}</strong> ({sipCountdown.days}d left)</span>
            </div>
          </div>

          {/* Card 2: Trade & Execution Guardrails */}
          <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs text-slate-500 font-mono font-semibold uppercase">
                <span>Execution Guardrails</span>
                <Zap className="w-3.5 h-3.5 text-amber-600" />
              </div>
              <div className="mt-2 text-sm font-bold text-slate-900">
                Let Winners Run Philosophy
              </div>
              <div className="text-xs text-slate-600 space-y-1 mt-1 font-mono">
                <div>Stop Loss: <strong>None (Uncapped Trailing)</strong></div>
                <div>Profit Target: <strong>Open / Uncapped</strong></div>
                <div>Cadence: <strong>Weekly on Wednesday</strong></div>
              </div>
            </div>
            {/* Wednesday Rebalance Countdown */}
            <div className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-950 text-xs font-semibold flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0" />
              <span>
                Rebalance: <strong>{wednesdayCountdown.dateFormatted}</strong> ({wednesdayCountdown.days}d)
              </span>
            </div>
          </div>

          {/* Card 3: Portfolio Sizing & Topology */}
          <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs text-slate-500 font-mono font-semibold uppercase">
                <span>Topology &amp; Sizing</span>
                <Layers className="w-3.5 h-3.5 text-emerald-600" />
              </div>
              <div className="mt-2 text-sm font-bold text-slate-900">
                Rank-Decay Tiered Formula
              </div>
              <div className="text-xs text-slate-600 space-y-1 mt-1 font-mono">
                <div>Slots: <strong>10 Stocks</strong></div>
                <div>Single Max Cap: <strong>25% per Stock</strong></div>
                <div>Retention Buffer: <strong>Top 35 Rank</strong></div>
                <div>52W High Proximity: <strong>Within &le; 15%</strong></div>
              </div>
            </div>
            <div className="px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-[11px] font-mono font-bold">
              Formula: W_i = 1 / (Rank^0.65)
            </div>
          </div>

          {/* Card 4: Cash & Defensive Parking */}
          <div className="p-4 rounded-xl bg-slate-50/80 border border-slate-200/80 flex flex-col justify-between space-y-3">
            <div>
              <div className="flex items-center justify-between text-xs text-slate-500 font-mono font-semibold uppercase">
                <span>Defensive Parking</span>
                <Shield className="w-3.5 h-3.5 text-amber-600" />
              </div>
              <div className="mt-2 text-sm font-bold text-slate-900">
                Safe Haven Yield Generation
              </div>
              <div className="text-xs text-slate-600 space-y-1 mt-1 font-mono">
                <div>Instrument: <strong>GOLDBEES.NS</strong></div>
                <div>Policy: <strong>Zero idle cash drag</strong></div>
                <div>Regime: <strong>Safe Haven during Breakers</strong></div>
              </div>
            </div>
            <div className="px-2.5 py-1 rounded-lg bg-amber-100 border border-amber-300 text-amber-950 text-[11px] font-mono font-bold flex items-center justify-between">
              <span>GOLDBEES CMP:</span>
              <span>₹126.50</span>
            </div>
          </div>
        </div>
      </div>

      {/* 3. WEDNESDAY REBALANCE SECTION: CONTEXTUAL RECOMMENDATIONS & STAGING GRID */}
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
                  : dateContext.isFirstWednesdayOfMonth || includeSipTranche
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
                      : dateContext.isFirstWednesdayOfMonth || includeSipTranche
                      ? 'bg-emerald-400 text-slate-950'
                      : 'bg-amber-400 text-slate-950'
                  }`}>
                    {macro.isDefensiveCash
                      ? 'MACRO CIRCUIT BREAKER TRIGGERED (DEFENSIVE CASH)'
                      : isStarterPortfolio
                      ? 'STARTER PORTFOLIO SETUP (0 HOLDINGS)'
                      : dateContext.isFirstWednesdayOfMonth || includeSipTranche
                      ? '1ST WEDNESDAY MONTHLY SIP INGESTION'
                      : 'WEEKLY WEDNESDAY REBALANCE'}
                  </span>
                  <span className="text-xs font-mono text-slate-300">
                    {isStarterPortfolio
                      ? `Target Base: ₹${sipAmount.toLocaleString('en-IN')}`
                      : `Portfolio Value: ₹${Math.round(totalPortfolioEquity).toLocaleString('en-IN')}`}
                  </span>
                </div>
                <h3 className="text-lg sm:text-xl font-black text-white mt-1">
                  {macro.isDefensiveCash
                    ? `Defensive Capital Guard: 100% Inflow Routed to GOLDBEES (₹${sipAmount.toLocaleString('en-IN')})`
                    : isStarterPortfolio
                    ? 'Starter Momentum Setup: Where to Start'
                    : dateContext.isFirstWednesdayOfMonth || includeSipTranche
                    ? `1st Wednesday Rebalance & Monthly SIP Capital Ingestion (+₹${sipAmount.toLocaleString('en-IN')})`
                    : 'Weekly Wednesday Systematic Momentum Rebalance'}
                </h3>
                <p className="text-xs text-slate-300 mt-1 max-w-3xl leading-relaxed">
                  {macro.isDefensiveCash
                    ? `One or more macro circuit breakers are active (RED). Under the Moneta OS risk protocol, single-stock equity buying is strictly locked out (0.0% single-stock exposure). 100% of your ₹${sipAmount.toLocaleString('en-IN')} capital is routed to GOLDBEES (Gold ETF) to protect capital while earning safe-haven yield until benchmark conditions recover.`
                    : isStarterPortfolio
                    ? `Your portfolio value is ₹0 (clean unstarted state). Moneta OS has evaluated the Nifty 500 universe and calculated your optimal starting entry allocation across the Top 10 momentum leaders weighted by the Rank-Decay formula ($W_i = 1 / \\text{Rank}^{0.65}$) for a starter tranche of ₹${sipAmount.toLocaleString('en-IN')}.`
                    : dateContext.isFirstWednesdayOfMonth || includeSipTranche
                    ? `Systematic monthly ingestion cycle: Audits existing holdings against the Top 35 Retention Buffer while systematically allocating the fresh ₹${sipAmount.toLocaleString('en-IN')} monthly SIP capital tranche into the highest-ranked momentum leaders.`
                    : `Systematic weekly rotation cycle: Audits active holdings against the Top 35 Retention Buffer, triggers complete exits for breached stocks, and trims/scales Top 10 momentum leaders.`}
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

          {/* Interactive Capital & Ingestion Controls */}
          <div className="pt-3 border-t border-slate-800/80 flex flex-col md:flex-row md:items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-3 flex-wrap">
              <span className="text-slate-400 font-semibold flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5 text-emerald-400" />
                <span>{isStarterPortfolio ? 'Starter Capital Base:' : 'Monthly SIP Tranche:'}</span>
              </span>
              <div className="flex items-center gap-1.5">
                {[25000, 50000, 100000].map((amt) => (
                  <button
                    key={amt}
                    onClick={() => handleApplyCapital(amt)}
                    className={`px-2.5 py-1 rounded-lg font-mono font-bold text-xs transition-colors cursor-pointer ${
                      sipAmount === amt
                        ? 'bg-emerald-500 text-slate-950 shadow-xs'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    ₹{(amt / 1000).toFixed(0)}k
                  </button>
                ))}
              </div>

              {/* Custom Input */}
              <div className="flex items-center gap-1 bg-slate-800/90 px-2 py-0.5 rounded-lg border border-slate-700">
                <span className="text-slate-400 font-mono">₹</span>
                <input
                  type="number"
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
                  className="w-20 bg-transparent text-white font-mono text-xs focus:outline-hidden"
                  placeholder="Custom"
                />
              </div>
            </div>

            {!isStarterPortfolio && (
              <label className="flex items-center gap-2 cursor-pointer select-none text-slate-300 hover:text-white transition-colors">
                <input
                  type="checkbox"
                  checked={includeSipTranche}
                  onChange={(e) => {
                    setIncludeSipTranche(e.target.checked);
                    handleGenerateRebalanceOrders(sipAmount, e.target.checked);
                  }}
                  className="w-4 h-4 rounded-sm border-slate-700 text-emerald-500 focus:ring-emerald-400 accent-emerald-500 cursor-pointer"
                />
                <span className="font-semibold">
                  Include 1st Wednesday Monthly SIP (+₹{sipAmount.toLocaleString('en-IN')})
                </span>
              </label>
            )}
          </div>
        </div>

        {/* ACTIVE REBALANCE STAGING GRID */}
        {stagingOrders.length > 0 ? (
          <div className="space-y-3">
            <RebalanceStagingGrid
              ledger={ledger}
              onUpdateLedger={onUpdateLedger}
              stagingOrders={stagingOrders}
              onUpdateStagingOrders={handleUpdateStagingOrders}
              universeStocks={universeStocks}
              onResetStaging={() => handleGenerateRebalanceOrders()}
              onNavigateToLedger={onNavigateToLedger}
              cashPreview={cashPreview}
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
