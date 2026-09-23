import React, { useState } from 'react';
import {
  X,
  Briefcase,
  Plus,
  CheckCircle2,
  ArrowRight,
  Shield,
  ShieldAlert,
  Sliders,
  TrendingUp,
  Sparkles,
  Award,
  Coins,
  RefreshCw,
  Flame,
} from 'lucide-react';
import { SavedStrategy, BacktestConfig } from '../types';
import { getPortfolios } from '../utils/portfolioStrategyManager';
import {
  formatInvestmentMode,
  formatRebalanceCadence,
  format52WProximity,
  formatCircuitBreakers,
  formatDefensiveCash,
} from '../utils/strategyFormatter';

interface ApplyStrategyModalProps {
  isOpen: boolean;
  onClose: () => void;
  strategyData: {
    name: string;
    config: BacktestConfig;
    cagrOrXirr: number;
    isXirr: boolean;
    maxDrawdown: number;
    sharpeRatio: number;
  };
  onApply: (targetMode: 'live' | 'new', newPortfolioName?: string, newPortfolioCapital?: number) => void;
}

export const ApplyStrategyModal: React.FC<ApplyStrategyModalProps> = ({
  isOpen,
  onClose,
  strategyData,
  onApply,
}) => {
  const [targetMode, setTargetMode] = useState<'live' | 'new'>('live');
  const [newPortfolioName, setNewPortfolioName] = useState(
    `${strategyData.name || 'Quant'} Portfolio`
  );
  const [newPortfolioCapital, setNewPortfolioCapital] = useState(1000000);

  if (!isOpen) return null;

  const { config } = strategyData;
  const inv = formatInvestmentMode(config);
  const reb = formatRebalanceCadence(config.rebalanceCadence);
  const prox = format52WProximity(config.enforce52WHigh, config.maxDistance52WHighPct);
  const cb = formatCircuitBreakers(config.circuitBreakers);
  const cash = formatDefensiveCash(config.defensiveAssetType, config.defensiveCashYieldPct);

  const existingPortfolios = getPortfolios();
  const livePortfolio = existingPortfolios.find((p) => p.isLive) || existingPortfolios[0];

  const handleConfirm = () => {
    onApply(
      targetMode,
      targetMode === 'new' ? newPortfolioName : undefined,
      targetMode === 'new' ? newPortfolioCapital : undefined
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-xl w-full max-h-[90vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex items-start justify-between bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-indigo-600 text-white shadow-xs">
              <Briefcase className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 tracking-tight">
                Apply Strategy to Portfolio
              </h2>
              <p className="text-xs text-slate-500">
                Synchronize 100% of tested rules to execution &amp; position sizing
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

        {/* Scrollable Content */}
        <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
          {/* Strategy Snapshot Card */}
          <div className="p-3.5 rounded-xl bg-gradient-to-r from-indigo-50/80 via-white to-purple-50/50 border border-indigo-200/80 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-bold text-indigo-900 uppercase tracking-wider flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
                Strategy DNA &amp; Verified Return
              </span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 border border-indigo-200">
                {config.portfolioSize} Stocks • {reb.shortLabel}
              </span>
            </div>
            <div className="text-sm font-bold text-slate-900">
              {strategyData.name}
            </div>
            <div className="grid grid-cols-3 gap-2 pt-1 border-t border-indigo-100 text-center">
              <div>
                <div className="text-[10px] text-slate-500 font-medium">
                  {strategyData.isXirr ? 'Strategy XIRR' : 'CAGR'}
                </div>
                <div className="text-xs font-mono font-bold text-emerald-600">
                  {strategyData.cagrOrXirr}%
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 font-medium">Max Drawdown</div>
                <div className="text-xs font-mono font-bold text-rose-600">
                  {strategyData.maxDrawdown}%
                </div>
              </div>
              <div>
                <div className="text-[10px] text-slate-500 font-medium">Sharpe Ratio</div>
                <div className="text-xs font-mono font-bold text-slate-800">
                  {strategyData.sharpeRatio}
                </div>
              </div>
            </div>
          </div>

          {/* Destination Selection */}
          <div className="space-y-2">
            <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider">
              Choose Target Portfolio Destination:
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {/* Option 1: Live Portfolio */}
              <button
                type="button"
                onClick={() => setTargetMode('live')}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  targetMode === 'live'
                    ? 'bg-indigo-50/70 border-indigo-500 ring-2 ring-indigo-500/20 shadow-xs'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-bold text-slate-900">
                    <div className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                    <span>Live Primary Portfolio</span>
                  </div>
                  {targetMode === 'live' && (
                    <CheckCircle2 className="w-4 h-4 text-indigo-600" />
                  )}
                </div>
                <p className="text-[11px] text-slate-500 leading-snug">
                  Apply directly to active execution portfolio (<strong className="text-slate-700">{livePortfolio.name}</strong>).
                </p>
                <div className="text-[10px] text-indigo-700 font-medium pt-1 border-t border-slate-100">
                  Current Capital: ₹{(livePortfolio.allocation.totalCapital / 100000).toFixed(1)} Lakhs
                </div>
              </button>

              {/* Option 2: Create New Portfolio */}
              <button
                type="button"
                onClick={() => setTargetMode('new')}
                className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer flex flex-col justify-between gap-2 ${
                  targetMode === 'new'
                    ? 'bg-indigo-50/70 border-indigo-500 ring-2 ring-indigo-500/20 shadow-xs'
                    : 'bg-white border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-bold text-slate-900">
                    <Plus className="w-3.5 h-3.5 text-indigo-600" />
                    <span>Create New Portfolio</span>
                  </div>
                  {targetMode === 'new' && (
                    <CheckCircle2 className="w-4 h-4 text-indigo-600" />
                  )}
                </div>
                <p className="text-[11px] text-slate-500 leading-snug">
                  Spawn a separate portfolio container dedicated to this specific strategy profile.
                </p>
                <div className="text-[10px] text-indigo-700 font-medium pt-1 border-t border-slate-100">
                  Custom name &amp; capital allocation
                </div>
              </button>
            </div>
          </div>

          {/* New Portfolio Details Input (if 'new' selected) */}
          {targetMode === 'new' && (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3 animate-in fade-in">
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Portfolio Name
                </label>
                <input
                  type="text"
                  value={newPortfolioName}
                  onChange={(e) => setNewPortfolioName(e.target.value)}
                  placeholder="e.g. Core Momentum Alpha, Satellite Growth"
                  className="w-full px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Target Capital Outlay (₹)
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    min="50000"
                    step="50000"
                    value={newPortfolioCapital}
                    onChange={(e) => setNewPortfolioCapital(Math.max(10000, Number(e.target.value)))}
                    className="flex-1 px-3 py-1.5 text-xs font-mono font-bold rounded-lg border border-slate-300 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-600"
                  />
                  <span className="text-[11px] text-slate-500 font-mono font-semibold">
                    ₹{(newPortfolioCapital / 100000).toFixed(1)} Lakhs
                  </span>
                </div>
              </div>
            </div>
          )}

          {/* COMPREHENSIVE SETTINGS TO BE SYNCED */}
          <div className="p-3.5 rounded-xl bg-slate-50/90 border border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between border-b border-slate-200/80 pb-2">
              <span className="text-[11px] font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                Parameters Being Deployed to Execution Engine
              </span>
              <span className="text-[10px] text-indigo-700 font-semibold">
                Live Linking Active
              </span>
            </div>

            <div className="space-y-2 text-[11px]">
              {/* Mode */}
              <div className="flex items-center justify-between bg-white p-2 rounded-lg border border-slate-200/70">
                <div className="flex items-center gap-2">
                  <Coins className="w-3.5 h-3.5 text-indigo-600" />
                  <span className="text-slate-600">Investment Mode:</span>
                </div>
                <span className="font-bold text-slate-900">{inv.badge}</span>
              </div>

              {/* Cadence */}
              <div className="flex items-center justify-between bg-white p-2 rounded-lg border border-slate-200/70">
                <div className="flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 text-purple-600" />
                  <span className="text-slate-600">Rebalance Schedule:</span>
                </div>
                <span className="font-bold text-slate-900">{reb.label}</span>
              </div>

              {/* 52W Proximity */}
              <div className="flex items-center justify-between bg-white p-2 rounded-lg border border-slate-200/70">
                <div className="flex items-center gap-2">
                  <Flame className="w-3.5 h-3.5 text-rose-600" />
                  <span className="text-slate-600">52-Week High Filter:</span>
                </div>
                <span className="font-bold text-slate-900">{prox.shortLabel}</span>
              </div>

              {/* Circuit Breakers */}
              <div className="bg-white p-2.5 rounded-lg border border-slate-200/70 space-y-1.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                    <span className="text-slate-600 font-medium">Circuit Breakers:</span>
                  </div>
                  <span className="font-bold text-amber-900 text-[10px] bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-full">
                    {cb.isEnabled ? `${cb.logic} Condition Active` : 'Disabled'}
                  </span>
                </div>

                {cb.isEnabled ? (
                  <div className="text-[10px] text-slate-700 pl-5 space-y-0.5">
                    {cb.conditions.map((cond, idx) => (
                      <div key={idx} className="flex items-center gap-1.5">
                        <span className="w-1 h-1 rounded-full bg-amber-500" />
                        <span>{cond}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[10px] text-slate-500 pl-5">
                    Always 100% invested (no macro cash exits)
                  </div>
                )}
              </div>

              {/* Holdings & Risk */}
              <div className="grid grid-cols-2 gap-2 text-[10px] bg-white p-2 rounded-lg border border-slate-200/70">
                <div>
                  <span className="text-slate-500">Holdings:</span>{' '}
                  <strong className="text-slate-800">{config.portfolioSize} Stocks ({config.weightStrategy?.replace(/_/g, ' ') || 'ATR Parity'})</strong>
                </div>
                <div>
                  <span className="text-slate-500">Stop Loss / Target:</span>{' '}
                  <strong className="text-slate-800">-{config.stopLossPct}% / +{config.targetGainPct}%</strong>
                </div>
                <div>
                  <span className="text-slate-500">Buffer Rank:</span>{' '}
                  <strong className="text-slate-800">Top {config.retentionBufferRank ?? 25} Cutoff</strong>
                </div>
                <div>
                  <span className="text-slate-500">Idle Cash:</span>{' '}
                  <strong className="text-slate-800">{cash.fullText}</strong>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="px-4 py-2 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg shadow-xs inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <span>Confirm &amp; Apply Strategy</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
