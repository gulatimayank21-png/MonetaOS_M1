import React, { useState, useEffect } from 'react';
import {
  X,
  Briefcase,
  Download,
  Shield,
  ArrowRight,
  Check,
  TrendingUp,
  Sparkles,
  Sliders,
  Flame,
  Award,
  BarChart3,
  Percent,
  Bookmark,
  Plus,
  Trash2,
  ExternalLink,
  ChevronDown,
  ChevronUp,
  Play,
  RotateCcw,
  ShieldAlert,
  CheckCircle2,
  Coins,
  RefreshCw,
  AlertTriangle,
  Lock,
  Layers,
  Eye,
  ShieldCheck,
  Info,
} from 'lucide-react';
import { CircuitBreakersCard } from './CircuitBreakersCard';
import { useMacroCircuitBreakers } from '../hooks/useMacroCircuitBreakers';
import {
  StockRecord,
  PortfolioAllocation,
  SectorTailwindInfo,
  PortfolioWeightStrategy,
  UserPortfolio,
  SavedStrategy,
  BacktestConfig,
  DefensiveAssetOption,
} from '../types';
import { buildWeightedPortfolio } from '../utils/quantEngine';
import {
  getPortfolios,
  getActivePortfolio,
  setActivePortfolioId,
  savePortfolio,
  createPortfolio,
  deletePortfolio,
  getSavedStrategies,
  DEFAULT_LIVE_PORTFOLIO_ID,
  mapBacktestWeightToPortfolio,
} from '../utils/portfolioStrategyManager';
import {
  formatInvestmentMode,
  formatRebalanceCadence,
  format52WProximity,
  formatCircuitBreakers,
  formatDefensiveCash,
} from '../utils/strategyFormatter';

interface PortfolioBuilderModalProps {
  isOpen: boolean;
  onClose: () => void;
  winners: StockRecord[];
  allStocks?: StockRecord[];
  sectorTailwinds?: SectorTailwindInfo[];
  onOpenBacktest?: (sl: number, target: number, config?: Partial<BacktestConfig>) => void;
}

export const PortfolioBuilderModal: React.FC<PortfolioBuilderModalProps> = ({
  isOpen,
  onClose,
  winners,
  allStocks,
  sectorTailwinds = [],
  onOpenBacktest,
}) => {
  // Master portfolio state
  const [portfolios, setPortfolios] = useState<UserPortfolio[]>(() => getPortfolios());
  const [activePortfolio, setActivePortfolioState] = useState<UserPortfolio | null>(() => getActivePortfolio());

  const currentPortfolio = activePortfolio || portfolios[0];

  // Configuration for active portfolio
  const [config, setConfig] = useState<PortfolioAllocation>(() => {
    const active = getActivePortfolio();
    return active?.allocation || {
      totalCapital: 1000000,
      topNStocks: Math.min(10, Math.max(1, winners.length)),
      weightStrategy: 'atr_momentum_parity',
      maxPositionWeightPct: 20,
      tailwindBoostPct: 25,
      stopLossPct: 8,
      targetGainPct: 25,
    };
  });

  const [copied, setCopied] = useState(false);

  // New portfolio creation modal / popover
  const [isCreatingPortfolio, setIsCreatingPortfolio] = useState(false);
  const [newPortfolioName, setNewPortfolioName] = useState('');
  const [newPortfolioCapital, setNewPortfolioCapital] = useState(1000000);

  // Load saved strategy modal
  const [isLoadStrategyOpen, setIsLoadStrategyOpen] = useState(false);
  const [savedStrategies, setSavedStrategies] = useState<SavedStrategy[]>(() => getSavedStrategies());
  const [showFullStrategyReceipt, setShowFullStrategyReceipt] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);

  // Allocation view mode: 'defensive' (100% safe haven) vs 'standby_equities' (preview queued stocks)
  const [allocationViewMode, setAllocationViewMode] = useState<'defensive' | 'standby_equities'>('defensive');

  // Live quotes for defensive assets (GOLDBEES, LIQUIDBEES)
  const [defensiveQuotes, setDefensiveQuotes] = useState<{
    goldbees: { cmp: number; lastClose: number; return1Y: number };
    liquidbees: { cmp: number; lastClose: number; return1Y: number };
  }>({
    goldbees: { cmp: 126.48, lastClose: 124.43, return1Y: 35.8 },
    liquidbees: { cmp: 1000.0, lastClose: 1000.0, return1Y: 6.5 },
  });

  // Macro circuit breakers evaluation for the active portfolio
  const macro = useMacroCircuitBreakers(currentPortfolio?.strategyParams?.circuitBreakers, allStocks);

  // Load portfolios from storage when modal opens
  useEffect(() => {
    if (isOpen) {
      const allPortfolios = getPortfolios();
      setPortfolios(allPortfolios);
      const active = getActivePortfolio();
      setActivePortfolioState(active);
      setConfig(active.allocation);
      setSavedStrategies(getSavedStrategies());
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    fetch('/api/live-quote/GOLDBEES.NS')
      .then((r) => r.json())
      .then((res) => {
        if (res.success && res.data?.cmp) {
          setDefensiveQuotes((prev) => ({
            ...prev,
            goldbees: {
              cmp: res.data.cmp,
              lastClose: res.data.lastClose || res.data.cmp,
              return1Y: res.data.return1Y || 35.8,
            },
          }));
        }
      })
      .catch(() => {});

    fetch('/api/live-quote/LIQUIDBEES.NS')
      .then((r) => r.json())
      .then((res) => {
        if (res.success && res.data?.cmp) {
          setDefensiveQuotes((prev) => ({
            ...prev,
            liquidbees: {
              cmp: res.data.cmp,
              lastClose: res.data.lastClose || res.data.cmp,
              return1Y: res.data.return1Y || 6.5,
            },
          }));
        }
      })
      .catch(() => {});
  }, [isOpen]);

  // Helper to switch active portfolio
  const handleSelectPortfolio = (portfolioId: string) => {
    setActivePortfolioId(portfolioId);
    const selected = portfolios.find((p) => p.id === portfolioId);
    if (selected) {
      setActivePortfolioState(selected);
      setConfig(selected.allocation);
    }
  };

  // Helper to update config and persist to active portfolio
  const handleUpdateConfig = (newConfig: PortfolioAllocation) => {
    setConfig(newConfig);
    if (currentPortfolio) {
      const updated: UserPortfolio = {
        ...currentPortfolio,
        allocation: newConfig,
        updatedAt: new Date().toISOString(),
      };
      savePortfolio(updated);
      setActivePortfolioState(updated);
      setPortfolios(getPortfolios());
    }
  };

  // Helper to create a new portfolio
  const handleCreateNewPortfolio = () => {
    if (!newPortfolioName.trim()) return;
    const created = createPortfolio(newPortfolioName, newPortfolioCapital, config);
    setPortfolios(getPortfolios());
    setActivePortfolioState(created);
    setConfig(created.allocation);
    setIsCreatingPortfolio(false);
    setNewPortfolioName('');
  };

  // Helper to delete current custom portfolio
  const handleDeleteCurrentPortfolio = () => {
    if (!currentPortfolio || currentPortfolio.isLive || currentPortfolio.id === DEFAULT_LIVE_PORTFOLIO_ID) {
      return;
    }
    setIsDeleteConfirmOpen(true);
  };

  const confirmDeleteCurrentPortfolio = () => {
    if (!currentPortfolio || currentPortfolio.isLive || currentPortfolio.id === DEFAULT_LIVE_PORTFOLIO_ID) {
      return;
    }
    deletePortfolio(currentPortfolio.id);
    const remaining = getPortfolios();
    setPortfolios(remaining);
    const nextActive = getActivePortfolio();
    setActivePortfolioState(nextActive);
    setConfig(nextActive.allocation);
    setIsDeleteConfirmOpen(false);
  };

  // Helper to apply a saved strategy to current active portfolio
  const handleApplySavedStrategy = (strategy: SavedStrategy) => {
    if (!currentPortfolio) return;
    const newWeight = mapBacktestWeightToPortfolio(strategy.config.weightStrategy);
    const updatedAllocation: PortfolioAllocation = {
      ...currentPortfolio.allocation,
      topNStocks: strategy.config.portfolioSize,
      weightStrategy: newWeight,
      maxPositionWeightPct: strategy.config.maxPositionWeightPct || 20,
      stopLossPct: strategy.config.stopLossPct,
      targetGainPct: strategy.config.targetGainPct,
    };

    const updatedPortfolio: UserPortfolio = {
      ...currentPortfolio,
      appliedStrategyId: strategy.id,
      appliedStrategyName: strategy.name,
      allocation: updatedAllocation,
      strategyParams: {
        investmentMode: strategy.config.investmentMode ?? 'lumpsum',
        initialCapital: strategy.config.initialCapital,
        sipMonthlyAmount: strategy.config.sipMonthlyAmount,
        sipDayOfMonth: strategy.config.sipDayOfMonth,
        sipAnnualStepUpPct: strategy.config.sipAnnualStepUpPct,
        rebalanceCadence: strategy.config.rebalanceCadence ?? 'first_day_monthly',
        enforce52WHigh: strategy.config.enforce52WHigh ?? true,
        maxDistance52WHighPct: strategy.config.maxDistance52WHighPct ?? 15,
        retentionBufferRank: strategy.config.retentionBufferRank ?? 25,
        stopLossMode: strategy.config.stopLossMode ?? 'static',
        trailingRule: strategy.config.trailingRule ?? 'static',
        defensiveAssetType: strategy.config.defensiveAssetType ?? 'liquid_fund',
        defensiveCashYieldPct: strategy.config.defensiveCashYieldPct ?? 6.5,
        circuitBreakers: strategy.config.circuitBreakers
          ? JSON.parse(JSON.stringify(strategy.config.circuitBreakers))
          : undefined,
        weightStrategy: strategy.config.weightStrategy,
      },
      notes: `Applied Strategy "${strategy.name}" (${strategy.metrics.isXirr ? 'XIRR' : 'CAGR'}: ${strategy.metrics.cagrOrXirr}%, Max DD: ${strategy.metrics.maxDrawdown}%).`,
      updatedAt: new Date().toISOString(),
    };

    savePortfolio(updatedPortfolio);
    setActivePortfolioState(updatedPortfolio);
    setConfig(updatedAllocation);
    setPortfolios(getPortfolios());
    setIsLoadStrategyOpen(false);
  };

  // Unlink strategy tag
  const handleUnlinkStrategy = () => {
    if (!currentPortfolio) return;
    const updated: UserPortfolio = {
      ...currentPortfolio,
      appliedStrategyId: undefined,
      appliedStrategyName: undefined,
      strategyParams: undefined,
      updatedAt: new Date().toISOString(),
    };
    savePortfolio(updated);
    setActivePortfolioState(updated);
    setPortfolios(getPortfolios());
  };

  const isCircuitBreakersEnabled = currentPortfolio?.strategyParams?.circuitBreakers?.enabled !== false;
  const isCircuitBreakerActive = isCircuitBreakersEnabled && macro.isDefensiveCash;

  // Active defensive asset configuration
  const activeDefensiveType = (currentPortfolio?.strategyParams?.defensiveAssetType || 'gold_etf') as DefensiveAssetOption;

  // Helper to switch defensive asset type for current portfolio
  const handleChangeDefensiveAsset = (type: DefensiveAssetOption) => {
    if (!currentPortfolio) return;
    const yieldPct = type === 'gold_etf' ? 12.0 : type === 'cash_zero' ? 0.0 : 6.5;
    const updated: UserPortfolio = {
      ...currentPortfolio,
      strategyParams: {
        ...(currentPortfolio.strategyParams || {
          investmentMode: 'sip',
          initialCapital: config.totalCapital,
          sipMonthlyAmount: 25000,
          sipDayOfMonth: 1,
          sipAnnualStepUpPct: 10,
          portfolioSize: 10,
          maxPositionWeightPct: 25,
          rebalanceCadence: 'weekly_wednesday',
          enforce52WHigh: true,
          maxDistance52WHighPct: 15,
          retentionBufferRank: 35,
          stopLossMode: 'none',
          trailingRule: 'none',
          circuitBreakers: {
            enabled: true,
            logic: 'OR',
            benchmarkTrend: { enabled: true, index: 'NIFTY500', indicator: '200_DMA' },
            vixSpike: { enabled: true, threshold: 30 },
            marketBreadth: { enabled: true, indicator: '50_EMA', thresholdPct: 40, reEntryThresholdPct: 40 },
            rapidDrawdown: { enabled: false, dropPct: 6 },
          },
          weightStrategy: config.weightStrategy || 'rank_decay',
        }),
        defensiveAssetType: type,
        defensiveCashYieldPct: yieldPct,
      },
      updatedAt: new Date().toISOString(),
    };
    savePortfolio(updated);
    setActivePortfolioState(updated);
    setPortfolios(getPortfolios());
  };

  // Defensive asset financial calculations
  const isGold = activeDefensiveType === 'gold_etf';
  const isLiquid = activeDefensiveType === 'liquid_fund';
  const isFd = activeDefensiveType === 'fixed_deposit';
  const isCash = activeDefensiveType === 'cash_zero';

  const defensiveTicker = isGold ? 'GOLDBEES' : isLiquid ? 'LIQUIDBEES' : isFd ? 'BANK_FD' : 'LIQUID_CASH';
  const defensiveName = isGold
    ? 'Nippon India ETF Gold BeES (Gold ETF)'
    : isLiquid
    ? 'Nippon India ETF Liquid BeES (Liquid Fund)'
    : isFd
    ? 'Scheduled Commercial Bank Sweep Fixed Deposit'
    : 'Liquid Trading Ledger Cash Balance';
  const defensiveCategory = isGold
    ? 'Physical Domestic Gold ETF (Real NAV / Safe Haven)'
    : isLiquid
    ? 'Overnight & Liquid Arbitrage Fund'
    : isFd
    ? 'Bank Term Deposit @ 6.5% p.a.'
    : 'Pure Zero-Yield Liquid Cash';

  const defensiveCMP = isGold
    ? defensiveQuotes.goldbees.cmp
    : isLiquid
    ? defensiveQuotes.liquidbees.cmp
    : 1.0;

  const defensiveUnits = isGold || isLiquid
    ? Math.floor(config.totalCapital / defensiveCMP)
    : config.totalCapital;

  const defensiveInvested = isGold || isLiquid
    ? defensiveUnits * defensiveCMP
    : config.totalCapital;

  const defensiveCashBuffer = Math.max(0, config.totalCapital - defensiveInvested);

  const defensiveYieldText = isGold
    ? `+${defensiveQuotes.goldbees.return1Y}% (1Y Gold Return)`
    : isLiquid
    ? `~${currentPortfolio?.strategyParams?.defensiveCashYieldPct ?? 6.5}% p.a. (Liquid Yield)`
    : isFd
    ? `~${currentPortfolio?.strategyParams?.defensiveCashYieldPct ?? 6.5}% p.a. (FD Rate)`
    : '0.0% (Pure Cash)';

  const { positions, totalInvested, remainingCash, strategySummary } = buildWeightedPortfolio(
    winners,
    config,
    sectorTailwinds
  );

  const highAlphaCount = positions.filter((p) => p.convictionTier === 'High Alpha').length;
  const coreCount = positions.filter((p) => p.convictionTier === 'Core Momentum').length;

  // Stop Loss & Target applicability evaluation
  const isStopLossNotApplicable =
    currentPortfolio?.strategyParams?.stopLossMode === 'none' ||
    !config.stopLossPct ||
    config.stopLossPct <= 0;

  const isTargetNotApplicable =
    !config.targetGainPct ||
    config.targetGainPct <= 0 ||
    config.targetGainPct >= 999;

  const hideStopLossTargetCard = isStopLossNotApplicable && isTargetNotApplicable;

  // Active rebalancing and buffer mandate for the portfolio
  const activeCadence = currentPortfolio?.strategyParams?.rebalanceCadence ?? 'first_day_monthly';
  const formattedCadence = formatRebalanceCadence(activeCadence);
  const retentionBufferRank = currentPortfolio?.strategyParams?.retentionBufferRank ?? 25;

  const downloadCSV = () => {
    if (isCircuitBreakerActive && allocationViewMode === 'defensive') {
      const headers = [
        'Ticker,Symbol,Asset_Name,Category,Regime_Reason,Target_Weight_Pct,CMP_INR,Shares_Quantity,Total_Invested_INR,Cash_Buffer_INR,Yield_Or_1Y_Return'
      ];
      const row = `"${defensiveTicker}","${isGold ? 'GOLDBEES.NS' : isLiquid ? 'LIQUIDBEES.NS' : 'CASH'}","${defensiveName}","${defensiveCategory}","${macro.triggeredRules.join('; ') || 'NIFTY 500 < 200 SMA (Defensive Cash Active)'}",100.0,${defensiveCMP.toFixed(2)},${defensiveUnits},${defensiveInvested.toFixed(2)},${defensiveCashBuffer.toFixed(2)},"${defensiveYieldText}"`;
      const csvContent = 'data:text/csv;charset=utf-8,' + [headers, row].join('\n');
      const encodedUri = encodeURI(csvContent);
      const link = document.createElement('a');
      link.setAttribute('href', encodedUri);
      link.setAttribute(
        'download',
        `${(currentPortfolio?.name || 'portfolio').replace(/\s+/g, '_').toLowerCase()}_DEFENSIVE_${defensiveTicker}_${new Date().toISOString().slice(0, 10)}.csv`
      );
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      return;
    }

    const headers = [
      'Rank,Ticker,Symbol,Company,Sector,Composite_Score,Conviction_Tier,Tailwind_Boost,Weight_Pct,Allocated_INR,Shares,Actual_Invested_INR,StopLoss_INR,Target_INR',
    ];
    const rows = positions.map(
      (p, idx) =>
        `${idx + 1},"${p.stock.ticker}","${p.stock.symbol}","${p.stock.name}","${p.stock.sector}",${p.stock.compositeMomentumScore || 0},"${p.convictionTier || 'Core'}","${p.hasTailwindBoost ? 'YES (+25%)' : 'NO'}",${p.weightPct},${p.allocatedAmount},${p.shares},${p.investedAmount},${p.stopLossPrice},${p.targetPrice}`
    );
    const csvContent = 'data:text/csv;charset=utf-8,' + [headers, ...rows].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute(
      'download',
      `${(currentPortfolio?.name || 'portfolio').replace(/\s+/g, '_').toLowerCase()}_${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const copyOrderBasket = () => {
    if (isCircuitBreakerActive && allocationViewMode === 'defensive') {
      const text = `[MONETA DEFENSIVE EXECUTION BASKET - 100% CAPITAL ALLOCATION]
Portfolio: ${currentPortfolio?.name || 'M1-Portfolio'}
Triggered Breaker: ${macro.triggeredRules.join('; ') || 'NIFTY 500 < 200 SMA'}
Market Regime: DEFENSIVE CAPITAL PRESERVATION (0.0% Single-Stock Equity Exposure)
Action: BUY ${defensiveTicker}
Instrument: ${defensiveTicker} (${defensiveName})
CMP: ₹${defensiveCMP.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
Order Quantity: ${defensiveUnits.toLocaleString('en-IN')} units
Total Capital Outlay: ₹${defensiveInvested.toLocaleString('en-IN', { maximumFractionDigits: 0 })} (100.0% Allocation)
Unallocated Cash Buffer: ₹${defensiveCashBuffer.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
Quantitative Mandate: Systematic stock deployment is locked out to prevent severe portfolio drawdown while NIFTY 500 is below 200 SMA. Capital is safely parked in ${defensiveTicker}. Positions will systematically rotate back to momentum equities on scheduled rebalance dates once benchmark clears 200 SMA.`;
      navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      return;
    }

    const text = positions
      .map(
        (p, idx) =>
          `#${idx + 1} ${p.stock.ticker}: ${p.shares} shares (~₹${p.investedAmount.toLocaleString('en-IN')}, ${p.weightPct}% weight${p.hasTailwindBoost ? ' • Tailwind Boosted' : ''})`
      )
      .join('\n');
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const getStrategyLabel = (s?: PortfolioWeightStrategy) => {
    switch (s) {
      case 'atr_momentum_parity':
        return 'ATR-Adjusted Momentum (Score / ATR% Volatility Parity ★)';
      case 'atr_inverse_vol':
        return 'ATR Inverse Volatility (Pure Risk Parity)';
      case 'multi_factor':
        return 'Multi-Factor Conviction (Score × Rank Decay × Tailwind Boost)';
      case 'composite_score':
        return 'Composite Score Weighted (Score Proportional)';
      case 'rank_decay':
        return 'Rank-Decay Tiered (Exponential Lead Decile)';
      case 'tailwind_tilted':
        return 'Tailwind-Dominant (Overweight Tailwind Sectors)';
      case 'equal_weight':
      default:
        return 'Equal Weight (1/N Baseline)';
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-5xl w-full max-h-[92vh] overflow-y-auto flex flex-col">
        {/* Header with Portfolio Selector Bar */}
        <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/70 rounded-t-2xl space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-xl bg-indigo-600 text-white shadow-xs">
                <Briefcase className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                    Portfolio Allocator &amp; Execution Hub
                  </h2>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                    Step 5 Dynamic Sizing
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Size positions dynamically based on Composite Momentum Scores, Volatility Parity, and Sector Tailwinds.
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer self-start sm:self-center"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Portfolio Switcher & Strategy Library Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 pt-2 border-t border-slate-200/80">
            {/* Portfolio Dropdown Selector */}
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                Portfolio:
              </span>
              <div className="relative">
                <select
                  value={currentPortfolio?.id || DEFAULT_LIVE_PORTFOLIO_ID}
                  onChange={(e) => handleSelectPortfolio(e.target.value)}
                  className="pl-3 pr-8 py-1.5 text-xs font-bold rounded-lg border border-slate-300 bg-white text-slate-900 shadow-2xs focus:outline-none focus:ring-2 focus:ring-indigo-600 cursor-pointer"
                >
                  {portfolios.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.isLive ? `🟢 ${p.name} (LIVE)` : `📁 ${p.name}`}
                    </option>
                  ))}
                </select>
              </div>

              {/* Create New Portfolio Button */}
              <button
                type="button"
                onClick={() => setIsCreatingPortfolio(true)}
                className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-50 transition-colors inline-flex items-center gap-1 shadow-2xs cursor-pointer"
                title="Create a new named portfolio instance"
              >
                <Plus className="w-3.5 h-3.5 text-indigo-600" />
                <span className="hidden sm:inline">New Portfolio</span>
              </button>

              {/* Delete Custom Portfolio Button */}
              {currentPortfolio && !currentPortfolio.isLive && (
                <button
                  type="button"
                  onClick={handleDeleteCurrentPortfolio}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                  title="Delete this custom portfolio"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>

            {/* Load Strategy Action */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSavedStrategies(getSavedStrategies());
                  setIsLoadStrategyOpen(true);
                }}
                className="px-3 py-1.5 rounded-lg text-xs font-bold bg-white border border-purple-300 text-purple-800 hover:bg-purple-50 transition-colors inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
              >
                <Bookmark className="w-3.5 h-3.5 text-purple-600" />
                <span>Load Saved Strategy</span>
                {savedStrategies.length > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-purple-100 text-purple-900 font-mono text-[10px]">
                    {savedStrategies.length}
                  </span>
                )}
              </button>

              {onOpenBacktest && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBacktest(config.stopLossPct, config.targetGainPct);
                  }}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-indigo-50 border border-indigo-200 text-indigo-700 hover:bg-indigo-100 transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                  title="Run 10-year backtest simulation"
                >
                  <Play className="w-3.5 h-3.5 fill-current text-indigo-600" />
                  <span className="hidden sm:inline">Backtest Engine</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Modal Body */}
        <div className="p-5 space-y-4">
          {/* APPLIED STRATEGY PROFILE BANNER (if strategy attached) */}
          {currentPortfolio?.appliedStrategyName && (() => {
            const strategyConfigForFormatting: BacktestConfig = {
              startYear: 2018,
              endYear: 2026,
              portfolioSize: currentPortfolio.allocation.topNStocks,
              stopLossPct: currentPortfolio.allocation.stopLossPct,
              targetGainPct: currentPortfolio.allocation.targetGainPct,
              investmentMode: currentPortfolio.strategyParams?.investmentMode ?? 'lumpsum',
              initialCapital: currentPortfolio.strategyParams?.initialCapital ?? currentPortfolio.allocation.totalCapital,
              sipMonthlyAmount: currentPortfolio.strategyParams?.sipMonthlyAmount,
              sipDayOfMonth: currentPortfolio.strategyParams?.sipDayOfMonth,
              sipAnnualStepUpPct: currentPortfolio.strategyParams?.sipAnnualStepUpPct,
              rebalanceCadence: currentPortfolio.strategyParams?.rebalanceCadence ?? 'first_day_monthly',
              enforce52WHigh: currentPortfolio.strategyParams?.enforce52WHigh ?? true,
              maxDistance52WHighPct: currentPortfolio.strategyParams?.maxDistance52WHighPct ?? 15,
              retentionBufferRank: currentPortfolio.strategyParams?.retentionBufferRank ?? 25,
              stopLossMode: currentPortfolio.strategyParams?.stopLossMode ?? 'static',
              trailingRule: currentPortfolio.strategyParams?.trailingRule ?? 'static',
              defensiveAssetType: currentPortfolio.strategyParams?.defensiveAssetType ?? 'liquid_fund',
              defensiveCashYieldPct: currentPortfolio.strategyParams?.defensiveCashYieldPct ?? 6.5,
              circuitBreakers: currentPortfolio.strategyParams?.circuitBreakers,
              weightStrategy: currentPortfolio.strategyParams?.weightStrategy,
            };

            const appliedInv = formatInvestmentMode(strategyConfigForFormatting);
            const appliedReb = formatRebalanceCadence(strategyConfigForFormatting.rebalanceCadence);
            const appliedProx = format52WProximity(strategyConfigForFormatting.enforce52WHigh, strategyConfigForFormatting.maxDistance52WHighPct);
            const appliedCb = formatCircuitBreakers(strategyConfigForFormatting.circuitBreakers);
            const appliedCash = formatDefensiveCash(strategyConfigForFormatting.defensiveAssetType, strategyConfigForFormatting.defensiveCashYieldPct);

            return (
              <div className="p-4 rounded-xl bg-gradient-to-r from-purple-50/90 via-indigo-50/50 to-white border border-purple-200/90 shadow-2xs space-y-2.5 animate-in fade-in">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-purple-100 pb-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="p-2 rounded-lg bg-purple-600 text-white shadow-xs shrink-0">
                      <Sparkles className="w-4 h-4" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-purple-900 bg-purple-100 px-2 py-0.5 rounded-full border border-purple-200">
                          Active Strategy Profile
                        </span>
                        <h3 className="font-bold text-xs sm:text-sm text-slate-900">
                          {currentPortfolio.appliedStrategyName}
                        </h3>
                      </div>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        Systematic rules actively controlling position sizing, exits, and cash protection
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() => setShowFullStrategyReceipt(!showFullStrategyReceipt)}
                      className="text-[11px] font-semibold text-indigo-700 bg-white hover:bg-indigo-50 px-2.5 py-1 rounded-lg border border-indigo-200 transition-colors cursor-pointer flex items-center gap-1"
                    >
                      <span>{showFullStrategyReceipt ? 'Hide Recipe' : 'Audit Recipe'}</span>
                      {showFullStrategyReceipt ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                    </button>
                    <button
                      type="button"
                      onClick={handleUnlinkStrategy}
                      className="text-[11px] font-semibold text-slate-500 hover:text-slate-700 px-2 py-1 rounded hover:bg-slate-100 transition-colors cursor-pointer"
                      title="Unlink strategy reference while keeping allocation numbers"
                    >
                      Unlink
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsLoadStrategyOpen(true);
                      }}
                      className="px-2.5 py-1 text-xs font-bold text-purple-700 bg-purple-100/80 hover:bg-purple-200 border border-purple-300 rounded-lg transition-colors cursor-pointer"
                    >
                      Change Strategy
                    </button>
                  </div>
                </div>

                {/* Badges Grid for All Strategy Settings */}
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {/* Mode Badge */}
                  <span className={`px-2.5 py-0.5 rounded-full font-bold border flex items-center gap-1.5 ${
                    appliedInv.mode === 'sip'
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : appliedInv.mode === 'hybrid'
                      ? 'bg-indigo-100 text-indigo-900 border-indigo-300'
                      : 'bg-blue-100 text-blue-900 border-blue-300'
                  }`}>
                    <Coins className="w-3 h-3" />
                    <span>{appliedInv.badge}</span>
                  </span>

                  {/* Rebalance Cadence */}
                  <span className={`px-2.5 py-0.5 rounded-full font-bold border flex items-center gap-1.5 ${
                    appliedReb.isWeekly
                      ? 'bg-purple-100 text-purple-900 border-purple-300'
                      : 'bg-slate-100 text-slate-800 border-slate-300'
                  }`}>
                    <RefreshCw className="w-3 h-3" />
                    <span>{appliedReb.shortLabel}</span>
                  </span>

                  {/* 52W Proximity */}
                  <span className={`px-2.5 py-0.5 rounded-full font-bold border flex items-center gap-1.5 ${
                    appliedProx.isEnforced
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : 'bg-slate-100 text-slate-700 border-slate-300'
                  }`}>
                    <Flame className="w-3 h-3" />
                    <span>{appliedProx.shortLabel}</span>
                  </span>

                  {/* Circuit Breakers Badge */}
                  <span className={`px-2.5 py-0.5 rounded-full font-bold border flex items-center gap-1.5 ${
                    appliedCb.isEnabled
                      ? 'bg-amber-100 text-amber-950 border-amber-300'
                      : 'bg-slate-100 text-slate-700 border-slate-300'
                  }`}>
                    {appliedCb.isEnabled ? <ShieldAlert className="w-3 h-3 text-amber-700" /> : <Shield className="w-3 h-3" />}
                    <span>Circuit Breakers: {appliedCb.shortBadge}</span>
                  </span>

                  {/* Buffer Rank */}
                  <span className="bg-white px-2.5 py-0.5 rounded-full border border-slate-200 text-slate-700 font-medium">
                    Retention: <strong>Top {strategyConfigForFormatting.retentionBufferRank} Cutoff</strong>
                  </span>

                  {/* Cash Yield */}
                  <span className="bg-white px-2.5 py-0.5 rounded-full border border-slate-200 text-slate-700 font-medium">
                    Idle Cash: <strong>{appliedCash.fullText}</strong>
                  </span>
                </div>

                {/* Expandable Recipe Drawer */}
                {showFullStrategyReceipt && (
                  <div className="mt-2.5 pt-2.5 border-t border-purple-200/80 bg-white/90 p-3 rounded-lg border border-purple-200/70 text-[11px] space-y-2 animate-in fade-in">
                    <div className="font-bold text-slate-900 flex items-center gap-1.5 text-xs">
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                      <span>Full Verified Strategy Execution Blueprint:</span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-700">
                      <div>
                        <strong>Inflow &amp; Capital:</strong> {appliedInv.title} ({appliedInv.subtitle})
                      </div>
                      <div>
                        <strong>Review Schedule:</strong> {appliedReb.label} - {appliedReb.description}
                      </div>
                      <div>
                        <strong>52-Week High Rule:</strong> {appliedProx.label}
                      </div>
                      <div>
                        <strong>Cash Parking:</strong> {appliedCash.fullText}
                      </div>
                    </div>

                    {appliedCb.isEnabled && (
                      <div className="pt-2 border-t border-slate-100">
                        <div className="font-semibold text-amber-900 mb-1 flex items-center gap-1">
                          <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                          <span>Active Circuit Breakers ({appliedCb.logic} Logic Trigger - Exits to 100% Cash):</span>
                        </div>
                        <ul className="pl-5 space-y-0.5">
                          {appliedCb.conditions.map((cond, cIdx) => (
                            <li key={cIdx} className="text-slate-700 flex items-center gap-1.5">
                              <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                              <span>{cond}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}

          {/* Sizing Strategy & Risk Configuration Bar */}
          <div className="bg-slate-50/80 p-4 rounded-xl border border-slate-200 space-y-3.5">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-2.5">
              <div className="flex items-center gap-2">
                <Sliders className="w-4 h-4 text-indigo-600" />
                <span className="text-xs font-bold text-slate-900">
                  Portfolio Weighting &amp; Capital Parameters
                </span>
              </div>
              <span className="text-[11px] text-indigo-700 font-medium font-mono">
                {getStrategyLabel(config.weightStrategy)}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
              {/* Strategy Selector */}
              <div className="lg:col-span-2">
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Weighting Strategy
                </label>
                <select
                  value={config.weightStrategy || 'atr_momentum_parity'}
                  onChange={(e) =>
                    handleUpdateConfig({
                      ...config,
                      weightStrategy: e.target.value as PortfolioWeightStrategy,
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-600 bg-white text-slate-900 shadow-2xs"
                >
                  <option value="atr_momentum_parity">
                    ★ ATR-Adjusted Momentum (Score / ATR% Volatility Parity)
                  </option>
                  <option value="multi_factor">
                    Multi-Factor Conviction (Score × Rank × Tailwind)
                  </option>
                  <option value="atr_inverse_vol">
                    ATR Inverse Volatility (Pure Risk Parity)
                  </option>
                  <option value="composite_score">
                    Composite Score Proportional (Score³)
                  </option>
                  <option value="rank_decay">
                    Rank-Decay Tiered (Top Heavy)
                  </option>
                  <option value="tailwind_tilted">
                    Tailwind-Dominant (Heavy Sector Overweight)
                  </option>
                  <option value="equal_weight">
                    Equal Weight (1/N Baseline)
                  </option>
                </select>
                <div className="text-[10px] text-slate-500 mt-1">
                  {config.weightStrategy === 'atr_momentum_parity' &&
                    '★ Sizes by Momentum Score divided by 14-day ATR%. Allocates higher capital to smooth compounders and scales down high-whipsaw stocks.'}
                  {config.weightStrategy === 'atr_inverse_vol' &&
                    'Equalizes portfolio risk contribution across high-beta and low-beta stocks using inverse ATR%.'}
                  {config.weightStrategy === 'multi_factor' &&
                    'Allocates higher capital to top scores & rewards confirmed Tailwind sectors with single-stock risk caps.'}
                  {config.weightStrategy === 'composite_score' &&
                    'Sizes positions strictly by composite score spread.'}
                  {config.weightStrategy === 'rank_decay' &&
                    'Decays capital allocation exponentially down the ranking ladder.'}
                  {config.weightStrategy === 'tailwind_tilted' &&
                    'Allocates up to 2x more capital to constituents in institutional tailwind sectors.'}
                  {config.weightStrategy === 'equal_weight' &&
                    'Simple naive 1/N allocation across all selected winners.'}
                </div>
              </div>

              {/* Total Capital */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Total Capital (₹)
                </label>
                <input
                  type="number"
                  min="50000"
                  step="50000"
                  value={config.totalCapital}
                  onChange={(e) =>
                    handleUpdateConfig({
                      ...config,
                      totalCapital: Math.max(10000, Number(e.target.value)),
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs font-mono font-bold rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-600 bg-white"
                />
                <div className="text-[10px] text-slate-500 mt-1">
                  ₹{(config.totalCapital / 100000).toFixed(1)} Lakhs
                </div>
              </div>

              {/* Portfolio Size */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Holdings Count (Top N)
                </label>
                <select
                  value={config.topNStocks}
                  onChange={(e) =>
                    handleUpdateConfig({ ...config, topNStocks: Number(e.target.value) })
                  }
                  className="w-full px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-600 bg-white"
                >
                  {[5, 8, 10, 12, 15, 20].map((n) => (
                    <option key={n} value={n} disabled={n > winners.length}>
                      Top {n} Stocks ({n <= winners.length ? `${n} selected` : 'Not enough winners'})
                    </option>
                  ))}
                </select>
                <div className="text-[10px] text-slate-500 mt-1">
                  {winners.length} winners available
                </div>
              </div>

              {/* Single Stock Cap */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Max Position Cap
                </label>
                <select
                  value={config.maxPositionWeightPct || 20}
                  onChange={(e) =>
                    handleUpdateConfig({
                      ...config,
                      maxPositionWeightPct: Number(e.target.value),
                    })
                  }
                  className="w-full px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-600 bg-white"
                >
                  <option value={15}>15% Max per Stock</option>
                  <option value={20}>20% Max per Stock</option>
                  <option value={25}>25% Max per Stock</option>
                  <option value={30}>30% Max per Stock</option>
                  <option value={100}>No Limit (Unconstrained)</option>
                </select>
                <div className="text-[10px] text-slate-500 mt-1">
                  Prevents idiosyncratic risk
                </div>
              </div>

              {/* Stop Loss & Target Policy */}
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 uppercase tracking-wider mb-1">
                  Exit &amp; Stop Loss Policy
                </label>
                <select
                  value={
                    hideStopLossTargetCard
                      ? 'none'
                      : `${config.stopLossPct}_${config.targetGainPct}`
                  }
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === 'none') {
                      handleUpdateConfig({
                        ...config,
                        stopLossPct: 0,
                        targetGainPct: 0,
                      });
                    } else if (val === '15_0') {
                      handleUpdateConfig({
                        ...config,
                        stopLossPct: 15,
                        targetGainPct: 0,
                      });
                    } else if (val === '8_25') {
                      handleUpdateConfig({
                        ...config,
                        stopLossPct: 8,
                        targetGainPct: 25,
                      });
                    } else if (val === '10_30') {
                      handleUpdateConfig({
                        ...config,
                        stopLossPct: 10,
                        targetGainPct: 30,
                      });
                    } else if (val === '12_35') {
                      handleUpdateConfig({
                        ...config,
                        stopLossPct: 12,
                        targetGainPct: 35,
                      });
                    }
                  }}
                  className="w-full px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-indigo-600 bg-white"
                >
                  <option value="none">Not Applicable (Rank Buffer Exit)</option>
                  <option value="8_25">Active: -8% Stop / +25% Target</option>
                  <option value="10_30">Active: -10% Stop / +30% Target</option>
                  <option value="12_35">Active: -12% Stop / +35% Target</option>
                  <option value="15_0">Active: -15% Stop / No Target</option>
                </select>
                <div className="text-[10px] text-slate-500 mt-1">
                  {hideStopLossTargetCard ? 'Card hidden (Not applicable)' : 'Fixed SL & Target triggers'}
                </div>
              </div>
            </div>
          </div>

          {/* Capital & Conviction Strategy Cards */}
          {isCircuitBreakerActive && allocationViewMode === 'defensive' ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {/* Card 1: Defensive Outlay */}
              <div className="p-3.5 rounded-xl bg-slate-900 text-white flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-400 font-medium">Defensive Outlay</span>
                  <span className="text-[11px] text-amber-400 font-mono font-bold">
                    100% in {defensiveTicker}
                  </span>
                </div>
                <div className="mt-2">
                  <div className="text-xl font-mono font-bold text-white">
                    ₹{defensiveInvested.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                    Cash Buffer: ₹{defensiveCashBuffer.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </div>
                </div>
              </div>

              {/* Card 2: Safe Haven Position */}
              <div className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 font-medium">Safe Haven Holding</span>
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-600" />
                </div>
                <div className="mt-2">
                  <div className="text-xl font-mono font-bold text-slate-900">
                    1 Defensive Position
                  </div>
                  <div className="text-[10px] text-amber-800 font-semibold mt-0.5 font-mono">
                    {defensiveUnits.toLocaleString('en-IN')} units @ ₹{defensiveCMP.toFixed(2)}
                  </div>
                </div>
              </div>

              {/* Card 3: Equity Exposure */}
              <div className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 font-medium">Single-Stock Exposure</span>
                  <Shield className="w-3.5 h-3.5 text-rose-500" />
                </div>
                <div className="mt-2">
                  <div className="text-xl font-mono font-bold text-emerald-600">
                    0.0% Equity
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Drawdown Shield Active (₹0 in Stocks)
                  </div>
                </div>
              </div>

              {/* Card 4: Circuit Breaker Status */}
              <CircuitBreakersCard
                customConfig={currentPortfolio?.strategyParams?.circuitBreakers}
                universeStocks={allStocks}
              />
            </div>
          ) : (
            <div
              className={`grid grid-cols-1 sm:grid-cols-2 ${
                hideStopLossTargetCard ? 'lg:grid-cols-4' : 'lg:grid-cols-3 xl:grid-cols-5'
              } gap-3`}
            >
              <div className="p-3.5 rounded-xl bg-slate-900 text-white flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-400 font-medium">Invested Outlay</span>
                  <span className="text-[11px] text-emerald-400 font-mono font-bold">
                    {((totalInvested / config.totalCapital) * 100).toFixed(1)}% Deployed
                  </span>
                </div>
                <div className="mt-2">
                  <div className="text-xl font-mono font-bold text-white">
                    ₹{totalInvested.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </div>
                  <div className="text-[10px] text-slate-400 mt-0.5 font-mono">
                    Cash Reserve: ₹{remainingCash.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 font-medium">Holdings &amp; Tiers</span>
                  <Award className="w-3.5 h-3.5 text-indigo-600" />
                </div>
                <div className="mt-2">
                  <div className="text-xl font-mono font-bold text-slate-900">
                    {positions.length} Active Positions
                  </div>
                  <div className="text-[10px] text-indigo-600 font-medium mt-0.5">
                    High Alpha: {highAlphaCount} | Core: {coreCount}
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-500 font-medium">Weight Spread</span>
                  <Percent className="w-3.5 h-3.5 text-indigo-600" />
                </div>
                <div className="mt-2">
                  <div className="text-xl font-mono font-bold text-slate-900">
                    {strategySummary.topPositionWeight}%{' '}
                    <span className="text-xs font-normal text-slate-500">
                      &rarr; {strategySummary.lowestPositionWeight}%
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">
                    Top Stock: {positions[0]?.stock.ticker || 'N/A'}
                  </div>
                </div>
              </div>

              {/* Conditionally rendered only if Stop Loss or Target is applicable */}
              {!hideStopLossTargetCard && (
                <div className="p-3.5 rounded-xl bg-white border border-slate-200 flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-500 font-medium">Stop Loss &amp; Target</span>
                    <Shield className="w-3.5 h-3.5 text-rose-500" />
                  </div>
                  <div className="mt-2">
                    <div className="text-xl font-mono font-bold text-rose-600">
                      {isStopLossNotApplicable ? 'N/A' : `-${config.stopLossPct}%`}{' '}
                      <span className="text-xs font-bold text-emerald-600">
                        / {isTargetNotApplicable ? 'N/A' : `+${config.targetGainPct}%`}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">
                      {!isStopLossNotApplicable && !isTargetNotApplicable && config.stopLossPct > 0
                        ? `Payoff Ratio: ${(config.targetGainPct / config.stopLossPct).toFixed(1)}:1`
                        : 'Exit Policy: Systematic Rebalance'}
                    </div>
                  </div>
                </div>
              )}

              {/* Permanent Circuit Breakers Card - Visible at all times */}
              <CircuitBreakersCard
                customConfig={currentPortfolio?.strategyParams?.circuitBreakers}
                universeStocks={allStocks}
              />
            </div>
          )}

          {/* Defensive Regime Banner & View Switcher (Visible when Circuit Breaker is active) */}
          {isCircuitBreakerActive && (
            <div className="p-4 rounded-xl bg-gradient-to-r from-amber-500/10 via-amber-50 to-orange-50/60 border-2 border-amber-300 shadow-xs space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-xl bg-amber-500 text-white shadow-xs shrink-0 mt-0.5">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-black text-amber-950 uppercase tracking-wider">
                        Macro Circuit Breaker Triggered: Defensive Cash Preservation Active
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 border border-rose-300 text-[10px] font-bold">
                        100% Capital Directed to {defensiveTicker}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold">
                        0% Equity Exposure
                      </span>
                    </div>
                    <p className="text-xs text-amber-900/90 mt-1 leading-relaxed">
                      <strong>Regime Trigger:</strong> {macro.triggeredRules.join(', ') || 'NIFTY 500 < 200 SMA (Systemic Market Correction)'}.
                      Under quantitative momentum discipline, single-stock buying is halted during broad benchmark breakdown to eliminate severe portfolio drawdown. 
                      Total capital (₹{config.totalCapital.toLocaleString('en-IN')}) is systematically routed into <strong>{defensiveName}</strong>.
                    </p>
                  </div>
                </div>
              </div>

              {/* Controls: Quick Defensive Asset Switcher & View Switcher */}
              <div className="pt-2.5 border-t border-amber-200/80 flex flex-col md:flex-row md:items-center justify-between gap-2.5 text-xs">
                {/* Defensive Asset Selector */}
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-bold text-slate-700">Defensive Asset:</span>
                  <div className="inline-flex rounded-lg p-0.5 bg-amber-100/70 border border-amber-200">
                    <button
                      type="button"
                      onClick={() => handleChangeDefensiveAsset('gold_etf')}
                      className={`px-2.5 py-1 rounded-md font-bold text-[11px] transition-all cursor-pointer ${
                        isGold ? 'bg-amber-600 text-white shadow-xs' : 'text-amber-900 hover:text-amber-950'
                      }`}
                    >
                      🪙 Gold ETF (GOLDBEES) ★
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChangeDefensiveAsset('liquid_fund')}
                      className={`px-2.5 py-1 rounded-md font-bold text-[11px] transition-all cursor-pointer ${
                        isLiquid ? 'bg-indigo-600 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      💧 Liquid ETF (LIQUIDBEES)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChangeDefensiveAsset('fixed_deposit')}
                      className={`px-2.5 py-1 rounded-md font-bold text-[11px] transition-all cursor-pointer ${
                        isFd ? 'bg-emerald-600 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      🏦 Fixed Deposit (6.5%)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleChangeDefensiveAsset('cash_zero')}
                      className={`px-2.5 py-1 rounded-md font-bold text-[11px] transition-all cursor-pointer ${
                        isCash ? 'bg-slate-800 text-white shadow-xs' : 'text-slate-700 hover:text-slate-900'
                      }`}
                    >
                      💵 Pure Cash (0%)
                    </button>
                  </div>
                </div>

                {/* View Switcher: Active Defensive Order vs Standby Equity Watchlist */}
                <div className="inline-flex rounded-lg p-0.5 bg-slate-200/80 border border-slate-300 shrink-0">
                  <button
                    type="button"
                    onClick={() => setAllocationViewMode('defensive')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md font-bold text-[11px] transition-all cursor-pointer ${
                      allocationViewMode === 'defensive'
                        ? 'bg-white text-indigo-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    <span>Active Defensive Order (100% {defensiveTicker})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllocationViewMode('standby_equities')}
                    className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md font-bold text-[11px] transition-all cursor-pointer ${
                      allocationViewMode === 'standby_equities'
                        ? 'bg-white text-indigo-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5 text-amber-600" />
                    <span>Standby Equity Watchlist ({positions.length} Stocks)</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Standby Notice (Visible only when in standby equity mode during circuit breaker) */}
          {isCircuitBreakerActive && allocationViewMode === 'standby_equities' && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 text-xs">
              <div className="flex items-center gap-2 text-amber-900 font-medium">
                <Eye className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  <strong>STANDBY EQUITY WATCHLIST ONLY:</strong> The {positions.length} momentum stocks below are currently on standby because the macro circuit breaker is triggered ({macro.triggeredRules.join(', ') || 'NIFTY 500 < 200 SMA'}). <strong>Do not execute single stock buys today.</strong> The current active execution order remains 100% in {defensiveTicker}.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAllocationViewMode('defensive')}
                className="px-2.5 py-1 bg-white border border-amber-300 rounded-md font-bold text-[11px] text-amber-900 hover:bg-amber-100 shrink-0 cursor-pointer"
              >
                &larr; Switch Back to Active Defensive Order
              </button>
            </div>
          )}

          {/* Allocation Table: Either 100% Defensive Safe Haven OR Standby Equities */}
          {isCircuitBreakerActive && allocationViewMode === 'defensive' ? (
            <div className="bg-white rounded-xl border-2 border-amber-300 overflow-hidden shadow-xs">
              <div className="p-3.5 border-b border-amber-200 flex items-center justify-between bg-amber-50/60">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-amber-600" />
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    Active Execution Order: 100% Defensive Safe Haven Allocation ({defensiveTicker})
                  </h3>
                </div>
                <span className="text-[10px] text-amber-800 font-bold px-2 py-0.5 bg-amber-100 rounded-full border border-amber-200">
                  Macro Lockout: 0% Equity Outlay
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-[10px] font-bold text-slate-600 uppercase border-b border-slate-200">
                    <tr>
                      <th className="py-2.5 px-3">#</th>
                      <th className="py-2.5 px-3">Instrument</th>
                      <th className="py-2.5 px-3">Category</th>
                      <th className="py-2.5 px-3 text-right">Live CMP</th>
                      <th className="py-2.5 px-3 text-right">Target Weight</th>
                      <th className="py-2.5 px-3 text-right">Order Units</th>
                      <th className="py-2.5 px-3 text-right">Allocated INR</th>
                      <th className="py-2.5 px-3 text-right">Return / Yield</th>
                      <th className="py-2.5 px-3 text-center">Execution Mandate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    <tr className="bg-amber-50/20 hover:bg-amber-50/40 transition-colors">
                      <td className="py-3 px-3 font-mono font-bold text-slate-400">1</td>
                      <td className="py-3 px-3">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-black text-sm text-slate-900">{defensiveTicker}</span>
                          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-200">
                            {isGold ? 'Gold ETF' : isLiquid ? 'Liquid ETF' : 'Defensive'}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{defensiveName}</div>
                      </td>
                      <td className="py-3 px-3 text-slate-600 font-medium">{defensiveCategory}</td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                        ₹{defensiveCMP.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-black text-amber-700">100.0%</td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                        {defensiveUnits.toLocaleString('en-IN')} units
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">
                        ₹{defensiveInvested.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                        {defensiveCashBuffer > 0 && (
                          <span className="block text-[9px] text-slate-400">
                            (+₹{defensiveCashBuffer.toLocaleString('en-IN', { maximumFractionDigits: 0 })} buffer)
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold text-emerald-600">
                        {defensiveYieldText}
                      </td>
                      <td className="py-3 px-3 text-center">
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-300 font-bold text-[10px]">
                          <ShieldAlert className="w-3 h-3 text-amber-600" />
                          <span>ACTIVE BUY ORDER</span>
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Institutional Rationale Box */}
              <div className="p-3.5 bg-slate-50 border-t border-slate-200 text-xs space-y-1.5">
                <div className="font-bold text-slate-900 flex items-center gap-1.5">
                  <Info className="w-4 h-4 text-indigo-600" />
                  <span>Why does the strategy allocate ₹{config.totalCapital.toLocaleString('en-IN')} to {defensiveTicker} instead of single stocks right now?</span>
                </div>
                <p className="text-slate-600 text-[11px] leading-relaxed">
                  Cross-sectional momentum relies heavily on a healthy broad market trend. When the benchmark (NIFTY 500) trades below its 200-day moving average, stock market breadth deteriorates and long breakout strategies suffer statistically heavy drawdowns.
                  By systematically rotating 100% of capital into <strong>{defensiveName}</strong>, your portfolio eliminates stock market beta and protects capital from systematic corrections while earning safe-haven compounding.
                  Single-stock momentum entries will automatically resume on scheduled rebalances once NIFTY 500 reclaims its 200 SMA.
                </p>
                <div className="pt-1 flex items-center justify-between">
                  <span className="text-[10px] text-slate-500 font-medium">
                    Want to preview the momentum stocks queued for re-entry once the index clears 200 SMA?
                  </span>
                  <button
                    type="button"
                    onClick={() => setAllocationViewMode('standby_equities')}
                    className="text-[11px] font-bold text-indigo-600 hover:text-indigo-800 underline cursor-pointer"
                  >
                    View Standby Equity Watchlist ({positions.length} stocks) &rarr;
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden shadow-2xs">
              <div className="p-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-indigo-600" />
                  <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                    {isCircuitBreakerActive ? 'Standby Equity Watchlist (Queued for Post-Breaker Recovery)' : 'Target Portfolio Weights & Exact Share Quantities'}
                  </h3>
                </div>
                <span className="text-[10px] text-slate-500 font-mono">
                  Prices based on Last EOD Close
                </span>
              </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-50 text-[10px] font-bold text-slate-600 uppercase border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">Stock</th>
                    <th className="py-2.5 px-3 text-right">Score</th>
                    <th className="py-2.5 px-3 text-center">Conviction</th>
                    <th className="py-2.5 px-3 text-right">CMP</th>
                    <th className="py-2.5 px-3 text-right">Weight</th>
                    <th className="py-2.5 px-3 text-right">Shares</th>
                    <th className="py-2.5 px-3 text-right">Invested</th>
                    <th className="py-2.5 px-3 text-right">
                      {isStopLossNotApplicable ? 'Stop Loss' : `Stop Loss (-${config.stopLossPct}%)`}
                    </th>
                    <th className="py-2.5 px-3 text-right">
                      {isTargetNotApplicable ? 'Target Gain' : `Target (+${config.targetGainPct}%)`}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {positions.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400">
                        No stocks matched the portfolio criteria. Please adjust filters or top N count.
                      </td>
                    </tr>
                  ) : (
                    positions.map((pos, idx) => (
                      <tr key={pos.stock.ticker} className="hover:bg-indigo-50/20 transition-colors">
                        <td className="py-2.5 px-3 font-mono text-slate-400 font-bold">{idx + 1}</td>
                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-1.5">
                            <span className="font-bold text-slate-900">{pos.stock.ticker}</span>
                            {pos.hasTailwindBoost && (
                              <span
                                className="text-[9px] font-bold text-purple-700 bg-purple-100 border border-purple-200 px-1.5 py-0.5 rounded shrink-0"
                                title="Institutional Sector Tailwind (+25% capital weight boost)"
                              >
                                Tailwind +25%
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                          {pos.stock.compositeMomentumScore || 85}
                        </td>
                        <td className="py-2.5 px-3 text-center">
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              pos.convictionTier === 'High Alpha'
                                ? 'bg-indigo-100 text-indigo-800 border border-indigo-200'
                                : pos.convictionTier === 'Core Momentum'
                                ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                                : 'bg-slate-100 text-slate-700 border border-slate-200'
                            }`}
                          >
                            {pos.convictionTier}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-800">
                          ₹{(pos.stock.lastClose || pos.stock.cmp).toFixed(1)}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="flex flex-col items-end gap-1">
                            <span className="font-mono font-bold text-indigo-900 text-xs">
                              {pos.weightPct}%
                            </span>
                            <div className="w-16 h-1.5 bg-slate-100 rounded-full overflow-hidden border border-slate-200">
                              <div
                                className="h-full bg-indigo-600 rounded-full"
                                style={{
                                  width: `${Math.min(
                                    100,
                                    (pos.weightPct / (strategySummary.topPositionWeight || 1)) * 100
                                  )}%`,
                                }}
                              />
                            </div>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900 bg-indigo-50/40">
                          {pos.shares}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-900">
                          ₹{pos.investedAmount.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-rose-600 font-semibold">
                          {isStopLossNotApplicable ? (
                            <span className="text-slate-400 font-normal text-[11px]">N/A (Buffer)</span>
                          ) : (
                            `₹${pos.stopLossPrice}`
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-emerald-600 font-semibold">
                          {isTargetNotApplicable ? (
                            <span className="text-slate-400 font-normal text-[11px]">N/A (Trend Run)</span>
                          ) : (
                            `₹${pos.targetPrice}`
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="p-4 border-t border-slate-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 bg-slate-50/60 rounded-b-2xl">
          <div className="text-xs text-slate-600 max-w-2xl">
            <span className="font-semibold text-slate-900">Rebalancing Mandate:</span>{' '}
            <span>
              Scheduled execution on <strong className="text-slate-800 font-semibold">{formattedCadence.label}</strong>.
              {isCircuitBreakerActive ? (
                <> Macro Circuit Breaker is currently <strong className="text-rose-700 font-semibold">TRIGGERED ({macro.triggeredRules[0] || 'NIFTY 500 < 200 SMA'})</strong>, enforcing 100% Defensive Allocation in <strong className="text-amber-800 font-semibold">{defensiveTicker} ({defensiveName})</strong>. Single-stock equity buying will systematically resume on rebalance dates once the benchmark index re-crosses above the 200 SMA.</>
              ) : (
                <> Existing holdings are retained within the <strong className="text-slate-800 font-semibold">Top {retentionBufferRank} buffer</strong> (hysteresis) to minimize turnover friction; positions are systematically exited on rebalance dates only when slipping beyond Rank #{retentionBufferRank} or when macro circuit breakers trigger defensive cash.</>
              )}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={copyOrderBasket}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : null}
              <span>{copied ? 'Copied Basket!' : isCircuitBreakerActive && allocationViewMode === 'defensive' ? `Copy ${defensiveTicker} Order` : 'Copy Order Text'}</span>
            </button>

            <button
              onClick={downloadCSV}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg shadow-xs transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{isCircuitBreakerActive && allocationViewMode === 'defensive' ? `Download ${defensiveTicker} CSV` : 'Download Allocation CSV'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* POPUP: Create New Portfolio */}
      {isCreatingPortfolio && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-3 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl max-w-sm w-full p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-slate-100 pb-2">
              <h3 className="font-bold text-sm text-slate-900">Create New Portfolio</h3>
              <button
                onClick={() => setIsCreatingPortfolio(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-2 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Portfolio Name</label>
                <input
                  type="text"
                  value={newPortfolioName}
                  onChange={(e) => setNewPortfolioName(e.target.value)}
                  placeholder="e.g. Core Growth 10, Satellite Alpha"
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-600 focus:outline-none"
                  autoFocus
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Capital (₹)</label>
                <input
                  type="number"
                  step="50000"
                  value={newPortfolioCapital}
                  onChange={(e) => setNewPortfolioCapital(Number(e.target.value))}
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg focus:ring-2 focus:ring-indigo-600 focus:outline-none font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsCreatingPortfolio(false)}
                className="px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateNewPortfolio}
                disabled={!newPortfolioName.trim()}
                className="px-3 py-1.5 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg disabled:opacity-50"
              >
                Create
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POPUP: Load Saved Strategy Picker */}
      {isLoadStrategyOpen && (
        <div className="fixed inset-0 z-60 flex items-center justify-center p-3 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full max-h-[80vh] overflow-hidden flex flex-col">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
              <div className="flex items-center gap-2">
                <Bookmark className="w-4 h-4 text-purple-600" />
                <h3 className="font-bold text-sm text-slate-900">
                  Select a Saved Strategy to Apply
                </h3>
              </div>
              <button
                onClick={() => setIsLoadStrategyOpen(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5 flex-1">
              {savedStrategies.length === 0 ? (
                <div className="py-8 text-center text-slate-400 text-xs">
                  No saved strategies found. Run a backtest in the Backtest Simulator and click &quot;Save Strategy&quot; first!
                </div>
              ) : (
                savedStrategies.map((strat) => (
                  <div
                    key={strat.id}
                    onClick={() => handleApplySavedStrategy(strat)}
                    className="p-3 rounded-xl border border-slate-200 hover:border-purple-400 hover:bg-purple-50/20 transition-all cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-xs text-slate-900">{strat.name}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-800">
                        {strat.config.portfolioSize} Stocks
                      </span>
                    </div>
                    {strat.description && (
                      <p className="text-[11px] text-slate-500 line-clamp-1">{strat.description}</p>
                    )}
                    <div className="flex items-center gap-3 text-[10px] text-slate-600 pt-1 border-t border-slate-100">
                      <span>
                        {strat.metrics.isXirr ? 'XIRR' : 'CAGR'}:{' '}
                        <strong className="text-emerald-700">{strat.metrics.cagrOrXirr}%</strong>
                      </span>
                      <span>
                        Max DD: <strong className="text-rose-700">{strat.metrics.maxDrawdown}%</strong>
                      </span>
                      <span>
                        Sharpe: <strong>{strat.metrics.sharpeRatio}</strong>
                      </span>
                      <span>
                        Sizing: <strong>{strat.config.weightStrategy?.replace(/_/g, ' ') || 'ATR Parity'}</strong>
                      </span>
                    </div>
                  </div>
                ))
              )}
            </div>

            <div className="p-3 border-t border-slate-100 bg-slate-50/50 flex justify-end">
              <button
                type="button"
                onClick={() => setIsLoadStrategyOpen(false)}
                className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM DELETE CUSTOM PORTFOLIO MODAL */}
      {isDeleteConfirmOpen && currentPortfolio && (
        <div className="fixed inset-0 z-60 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-5 text-slate-900 space-y-4">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto">
              <Trash2 className="w-5 h-5 text-rose-600" />
            </div>
            <div className="text-center space-y-1">
              <h4 className="font-bold text-sm text-slate-900">Delete Portfolio?</h4>
              <p className="text-xs text-slate-500">
                Are you sure you want to delete portfolio "{currentPortfolio.name}"?
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsDeleteConfirmOpen(false)}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteCurrentPortfolio}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
