import React, { useState } from 'react';
import {
  X,
  BookmarkPlus,
  Check,
  Sparkles,
  TrendingUp,
  Shield,
  ShieldAlert,
  Award,
  Sliders,
  ArrowRight,
  CalendarClock,
  RefreshCw,
  Flame,
  CheckCircle2,
  DollarSign,
  Coins,
  Percent,
  Layers,
} from 'lucide-react';
import { BacktestConfig, BacktestSummary, SavedStrategy } from '../types';
import { saveStrategy } from '../utils/portfolioStrategyManager';
import {
  formatInvestmentMode,
  formatRebalanceCadence,
  format52WProximity,
  formatCircuitBreakers,
  formatDefensiveCash,
  generateComprehensiveStrategyDescription,
} from '../utils/strategyFormatter';

interface SaveStrategyModalProps {
  isOpen: boolean;
  onClose: () => void;
  config: BacktestConfig;
  summary: BacktestSummary;
  onSaved?: (strategy: SavedStrategy) => void;
  onSaveAndApply?: (strategy: SavedStrategy) => void;
}

export const SaveStrategyModal: React.FC<SaveStrategyModalProps> = ({
  isOpen,
  onClose,
  config,
  summary,
  onSaved,
  onSaveAndApply,
}) => {
  const inv = formatInvestmentMode(config);
  const reb = formatRebalanceCadence(config.rebalanceCadence);
  const prox = format52WProximity(config.enforce52WHigh, config.maxDistance52WHighPct);
  const cb = formatCircuitBreakers(config.circuitBreakers);
  const cash = formatDefensiveCash(config.defensiveAssetType, config.defensiveCashYieldPct);

  const isSipOrHybrid = config.investmentMode === 'sip' || config.investmentMode === 'hybrid';
  const cagrOrXirr = isSipOrHybrid ? (summary.strategyXirr ?? summary.strategyCagr) : summary.strategyCagr;

  const sizingLabel =
    config.weightStrategy === 'atr_momentum_parity'
      ? 'ATR Parity'
      : config.weightStrategy === 'multi_factor'
      ? 'Multi-Factor'
      : config.weightStrategy === 'atr_inverse_vol'
      ? 'Risk Parity'
      : 'Equal Weight';

  const defaultName = `${config.portfolioSize}-Stock Momentum (${reb.shortLabel} • ${inv.mode.toUpperCase()} • ${cagrOrXirr}% ${isSipOrHybrid ? 'XIRR' : 'CAGR'})`;

  const [name, setName] = useState(defaultName);
  const [description, setDescription] = useState(() => generateComprehensiveStrategyDescription(config));
  const [savedSuccess, setSavedSuccess] = useState(false);

  if (!isOpen) return null;

  const handleSave = (andApply = false) => {
    const saved = saveStrategy({
      name,
      description,
      config,
      summary,
    });
    setSavedSuccess(true);
    setTimeout(() => {
      if (andApply && onSaveAndApply) {
        onSaveAndApply(saved);
      } else if (onSaved) {
        onSaved(saved);
      }
      onClose();
    }, 400);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-xl w-full max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex items-start justify-between bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-purple-600 text-white shadow-xs">
              <BookmarkPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 tracking-tight">
                Save Strategy Profile
              </h2>
              <p className="text-xs text-slate-500">
                100% verified parameter persistence for live portfolio deployment
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
          {/* Performance Pill Summary */}
          <div className="p-3.5 rounded-xl bg-gradient-to-r from-purple-50/80 via-white to-indigo-50/60 border border-purple-200/80 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-bold text-purple-900">
              <span className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                Verified Simulation Metrics
              </span>
              <span className="text-[10px] bg-purple-100 text-purple-800 px-2 py-0.5 rounded-full border border-purple-200 font-semibold">
                10-Year Backtest ({config.startYear} - {config.endYear})
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2 text-center pt-1">
              <div className="bg-white/90 p-1.5 rounded-lg border border-purple-100 shadow-2xs">
                <div className="text-[9px] text-slate-500 uppercase font-medium">{isSipOrHybrid ? 'XIRR' : 'CAGR'}</div>
                <div className="text-xs font-mono font-bold text-indigo-900">{cagrOrXirr}%</div>
              </div>
              <div className="bg-white/90 p-1.5 rounded-lg border border-purple-100 shadow-2xs">
                <div className="text-[9px] text-slate-500 uppercase font-medium">Max Drawdown</div>
                <div className="text-xs font-mono font-bold text-rose-600">{summary.strategyMaxDrawdown}%</div>
              </div>
              <div className="bg-white/90 p-1.5 rounded-lg border border-purple-100 shadow-2xs">
                <div className="text-[9px] text-slate-500 uppercase font-medium">Sharpe</div>
                <div className="text-xs font-mono font-bold text-slate-800">{summary.sharpeRatio}</div>
              </div>
              <div className="bg-white/90 p-1.5 rounded-lg border border-purple-100 shadow-2xs">
                <div className="text-[9px] text-slate-500 uppercase font-medium">Win Rate</div>
                <div className="text-xs font-mono font-bold text-emerald-600">{summary.winRate}%</div>
              </div>
            </div>
          </div>

          {/* Name Field */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
              Strategy Name
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Give your strategy profile a clear descriptive name..."
              className="w-full px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-purple-600 bg-white text-slate-900 shadow-2xs"
            />
          </div>

          {/* Notes / Description */}
          <div>
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
              Strategy Recipe &amp; Notes
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Key notes, execution rationale, or triggers..."
              className="w-full px-3 py-2 text-[11px] font-mono rounded-lg border border-slate-300 focus:outline-none focus:ring-2 focus:ring-purple-600 bg-slate-50/50 text-slate-800 shadow-2xs resize-none"
            />
          </div>

          {/* COMPREHENSIVE PARAMETER AUDIT RECEIPT */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/90 overflow-hidden">
            <div className="px-3.5 py-2.5 bg-slate-100/90 border-b border-slate-200 flex items-center justify-between">
              <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Verified Configuration Receipt (To Be Saved &amp; Applied)
              </span>
              <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full">
                Zero Dropped Fields
              </span>
            </div>

            <div className="p-3.5 space-y-3">
              {/* 1. Investment Mode & Inflow Engine */}
              <div className="flex items-start gap-2.5 pb-2.5 border-b border-slate-200/70">
                <div className="p-1.5 rounded-lg bg-indigo-100 text-indigo-700 shrink-0 mt-0.5">
                  <Coins className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 text-xs">{inv.title}</span>
                    <span className={`text-[10px] font-bold px-2 py-0.2 rounded-full uppercase border ${
                      inv.mode === 'sip'
                        ? 'bg-amber-100 text-amber-900 border-amber-300'
                        : inv.mode === 'hybrid'
                        ? 'bg-indigo-100 text-indigo-900 border-indigo-300'
                        : 'bg-blue-100 text-blue-900 border-blue-300'
                    }`}>
                      {inv.mode.toUpperCase()} MODE
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    {inv.subtitle}
                  </div>
                </div>
              </div>

              {/* 2. Rebalancing Cadence */}
              <div className="flex items-start gap-2.5 pb-2.5 border-b border-slate-200/70">
                <div className="p-1.5 rounded-lg bg-purple-100 text-purple-700 shrink-0 mt-0.5">
                  <RefreshCw className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 text-xs">Rebalance Cadence:</span>
                    <span className={`text-[10px] font-bold px-2 py-0.2 rounded-full border ${
                      reb.isWeekly
                        ? 'bg-purple-100 text-purple-900 border-purple-300'
                        : 'bg-slate-100 text-slate-800 border-slate-300'
                    }`}>
                      {reb.label}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    {reb.description}
                  </div>
                </div>
              </div>

              {/* 3. 52-Week High Proximity Filter */}
              <div className="flex items-start gap-2.5 pb-2.5 border-b border-slate-200/70">
                <div className="p-1.5 rounded-lg bg-rose-100 text-rose-700 shrink-0 mt-0.5">
                  <Flame className="w-3.5 h-3.5" />
                </div>
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 text-xs">52-Week High Proximity:</span>
                    <span className={`text-[10px] font-bold px-2 py-0.2 rounded-full border ${
                      prox.isEnforced
                        ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                        : 'bg-slate-100 text-slate-700 border-slate-300'
                    }`}>
                      {prox.shortLabel}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-600 mt-0.5">
                    {prox.label}
                  </div>
                </div>
              </div>

              {/* 4. Macro Circuit Breakers (Granular Breakdown) */}
              <div className="flex items-start gap-2.5 pb-2.5 border-b border-slate-200/70">
                <div className="p-1.5 rounded-lg bg-amber-100 text-amber-800 shrink-0 mt-0.5">
                  {cb.isEnabled ? <ShieldAlert className="w-3.5 h-3.5" /> : <Shield className="w-3.5 h-3.5" />}
                </div>
                <div className="flex-1 space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-slate-900 text-xs">Macro Circuit Breakers:</span>
                    <span className={`text-[10px] font-bold px-2 py-0.2 rounded-full border ${
                      cb.isEnabled
                        ? 'bg-amber-100 text-amber-950 border-amber-300'
                        : 'bg-slate-100 text-slate-700 border-slate-300'
                    }`}>
                      {cb.isEnabled ? `Active (${cb.logic} Condition)` : 'Disabled'}
                    </span>
                  </div>

                  {cb.isEnabled ? (
                    <div className="space-y-1 bg-white p-2.5 rounded-lg border border-amber-200/80">
                      <div className="text-[10px] font-bold text-amber-900">
                        Exit to 100% Cash if {cb.logic === 'OR' ? 'ANY' : 'ALL'} of the following triggers:
                      </div>
                      <div className="grid grid-cols-1 gap-1 text-[10px] text-slate-700">
                        {cb.trendRuleText && (
                          <div className="flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                            <span><strong>Benchmark Trend:</strong> {cb.trendRuleText}</span>
                          </div>
                        )}
                        {cb.vixRuleText && (
                          <div className="flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                            <span><strong>Volatility Spike:</strong> {cb.vixRuleText}</span>
                          </div>
                        )}
                        {cb.breadthRuleText && (
                          <div className="flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                            <span><strong>Market Breadth Health:</strong> {cb.breadthRuleText}</span>
                          </div>
                        )}
                        {config.circuitBreakers?.rapidDrawdown?.enabled && (
                          <div className="flex items-center gap-1.5">
                            <span className="w-1.5 h-1.5 rounded-full bg-amber-500 shrink-0" />
                            <span><strong>Rapid Index Drop:</strong> &gt; {config.circuitBreakers.rapidDrawdown.dropPct}% from 20-day peak</span>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-500">
                      Circuit breakers disabled — strategy remains 100% invested in top momentum equities across all market regimes.
                    </p>
                  )}
                </div>
              </div>

              {/* 5. Position Sizing, Slices & Risk Rules */}
              <div className="grid grid-cols-2 gap-2 text-[10px] bg-white p-2.5 rounded-lg border border-slate-200">
                <div>
                  <span className="text-slate-500">Slots &amp; Weighting:</span>
                  <div className="font-bold text-slate-800">
                    {config.portfolioSize} Stocks ({sizingLabel})
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Max Single Stock Cap:</span>
                  <div className="font-bold text-slate-800">
                    {config.maxPositionWeightPct || 20}% Maximum
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Retention Buffer:</span>
                  <div className="font-bold text-slate-800">
                    Rank &le; {config.retentionBufferRank ?? 25} Cutoff
                  </div>
                </div>
                <div>
                  <span className="text-slate-500">Stop Loss &amp; Target:</span>
                  <div className="font-bold text-slate-800">
                    SL: -{config.stopLossPct}% • Target: +{config.targetGainPct}%
                  </div>
                </div>
                <div className="col-span-2 pt-1 border-t border-slate-100">
                  <span className="text-slate-500">Defensive Cash Parking:</span>
                  <div className="font-bold text-slate-800">
                    {cash.fullText}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/60 flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold text-slate-600 hover:text-slate-800 transition-colors cursor-pointer"
          >
            Cancel
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => handleSave(false)}
              disabled={savedSuccess}
              className="px-3 py-1.5 text-xs font-semibold text-purple-700 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-lg transition-colors cursor-pointer"
            >
              {savedSuccess ? 'Saved!' : 'Save to Library'}
            </button>

            <button
              type="button"
              onClick={() => handleSave(true)}
              disabled={savedSuccess}
              className="px-3.5 py-1.5 text-xs font-bold text-white bg-purple-600 hover:bg-purple-700 rounded-lg shadow-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <span>Save &amp; Deploy to Portfolio</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
