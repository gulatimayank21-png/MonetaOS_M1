import React from 'react';
import { ShieldCheck, ShieldAlert, Activity, TrendingUp, BarChart2 } from 'lucide-react';
import { useMacroCircuitBreakers } from '../hooks/useMacroCircuitBreakers';
import { CircuitBreakersConfig, EodMacroSnapshot, StockRecord } from '../types';

interface CircuitBreakersCardProps {
  customConfig?: CircuitBreakersConfig;
  universeStocks?: StockRecord[];
  eodMacroSnapshot?: EodMacroSnapshot | null;
  variant?: 'card' | 'banner';
  className?: string;
  id?: string;
}

export const CircuitBreakersCard: React.FC<CircuitBreakersCardProps> = ({
  customConfig,
  universeStocks,
  eodMacroSnapshot,
  variant = 'card',
  className = '',
  id = 'macro-circuit-breakers-card',
}) => {
  const macro = useMacroCircuitBreakers(customConfig, universeStocks, eodMacroSnapshot);

  const isAllClear = !macro.isDefensiveCash;

  if (variant === 'banner') {
    return (
      <div
        id={id}
        className={`p-3.5 sm:p-4 rounded-2xl border transition-all duration-200 ${
          isAllClear
            ? 'bg-gradient-to-r from-emerald-50/60 via-teal-50/30 to-white border-emerald-200/90 shadow-2xs'
            : 'bg-gradient-to-r from-rose-50/90 via-amber-50/50 to-white border-rose-300 shadow-xs'
        } ${className}`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Left Title & Status */}
          <div className="flex items-center gap-3">
            <div
              className={`p-2.5 rounded-xl text-white shadow-xs shrink-0 ${
                isAllClear ? 'bg-emerald-600' : 'bg-rose-600'
              }`}
            >
              {isAllClear ? <ShieldCheck className="w-5 h-5" /> : <ShieldAlert className="w-5 h-5" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-xs sm:text-sm font-bold text-slate-900 tracking-tight">
                  Macro Circuit Breakers Status
                </h3>
                <span
                  className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full border ${
                    isAllClear
                      ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                      : 'bg-rose-100 text-rose-900 border-rose-300 animate-pulse'
                  }`}
                >
                  {isAllClear ? 'All Breakers Clear (100% Equity)' : `${macro.activeBreakersCount} Breaker Triggered (Cash Defense)`}
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Evaluates Benchmark {macro.benchmark.activeMaLabel || '200 SMA'}, India VIX Spike, and Nifty 500 Market Breadth{' '}
                {macro.isEodLocked && macro.eodTradeDate
                  ? `strictly from finalized EOD session (${macro.eodTradeDate}).`
                  : 'anchored to finalized EOD close.'}
              </p>
            </div>
          </div>

          {/* Right 3 Micro Metrics */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3 shrink-0">
            {/* Breaker 1: Benchmark Trend with both Index and 200 SMA values */}
            <div
              className={`px-3 py-2 rounded-xl border flex flex-col justify-between ${
                macro.benchmark.isTriggered ? 'bg-rose-50/80 border-rose-200' : 'bg-white/90 border-slate-200/80'
              }`}
            >
              <div className="flex items-center justify-between text-[10px] text-slate-500">
                <span className="font-semibold flex items-center gap-1">
                  <TrendingUp className="w-3 h-3 text-indigo-600" />
                  N500 vs {macro.benchmark.activeMaLabel || '200 SMA'}
                </span>
                <span
                  className={`font-bold px-1.5 py-0.2 rounded text-[9px] ${
                    macro.benchmark.isTriggered ? 'bg-rose-200/70 text-rose-800' : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {macro.benchmark.isTriggered ? 'Below 200 SMA' : 'Above 200 SMA'}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between font-mono">
                <div className="flex flex-col">
                  <span className="text-[9px] text-slate-400 font-sans uppercase">N500 Index</span>
                  <span className="text-xs sm:text-sm font-bold text-slate-900">
                    {macro.benchmark.level.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
                  </span>
                </div>
                <div className="flex flex-col items-end">
                  <span className="text-[9px] text-slate-400 font-sans uppercase">200 SMA (DMA)</span>
                  <span className="text-xs sm:text-sm font-bold text-slate-700">
                    {macro.benchmark.sma200.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
                  </span>
                </div>
              </div>
              <div className="mt-0.5 pt-0.5 border-t border-slate-100/80 flex items-center justify-between text-[9.5px] font-mono">
                <span className={macro.benchmark.isTriggered ? 'text-rose-600 font-semibold' : 'text-emerald-600'}>
                  Gap: {macro.benchmark.diffPoints > 0 ? '+' : ''}{macro.benchmark.diffPoints.toFixed(1)} pts ({macro.benchmark.diffPct > 0 ? '+' : ''}{macro.benchmark.diffPct.toFixed(2)}%)
                </span>
                <span className="text-slate-400">
                  EMA: {macro.benchmark.ema200.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </span>
              </div>
            </div>

            {/* Breaker 2: India VIX */}
            <div className="px-3 py-2 rounded-xl bg-white/90 border border-slate-200/80 flex flex-col justify-between">
              <div className="flex items-center justify-between text-[10px] text-slate-500">
                <span className="font-semibold flex items-center gap-1">
                  <Activity className="w-3 h-3 text-amber-600" />
                  India VIX Spike
                </span>
                <span
                  className={`font-bold px-1.5 py-0.2 rounded text-[9px] ${
                    macro.vix.isTriggered ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {macro.vix.isTriggered ? 'Spike Alert' : 'Normal (< 30)'}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-xs sm:text-sm font-mono font-bold text-slate-900">
                  {macro.vix.level.toFixed(2)}
                </span>
                <span className="text-[10px] text-slate-500 font-mono">
                  Gate: &gt; {macro.vix.thresholdOrMa}
                </span>
              </div>
              <div className="mt-0.5 text-[9.5px] text-slate-400 font-sans">
                Status: {macro.vix.isTriggered ? 'Breached (Defensive)' : 'Clear (Low Volatility)'}
              </div>
            </div>

            {/* Breaker 3: Market Breadth */}
            <div className="px-3 py-2 rounded-xl bg-white/90 border border-slate-200/80 flex flex-col justify-between">
              <div className="flex items-center justify-between text-[10px] text-slate-500">
                <span className="font-semibold flex items-center gap-1">
                  <BarChart2 className="w-3 h-3 text-teal-600" />
                  N500 Breadth (&gt;50 EMA)
                </span>
                <span
                  className={`font-bold px-1.5 py-0.2 rounded text-[9px] ${
                    macro.breadth.isTriggered
                      ? 'bg-rose-100 text-rose-700'
                      : !macro.isEodLocked
                      ? 'bg-slate-100 text-slate-600'
                      : 'bg-emerald-100 text-emerald-700'
                  }`}
                >
                  {!macro.isEodLocked && !macro.breadth.totalCount
                    ? 'Syncing 50-EMA...'
                    : macro.breadth.isTriggered
                    ? 'Breakdown (< 40%)'
                    : 'Healthy (Pass ≥ 40%)'}
                </span>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-xs sm:text-sm font-mono font-bold text-slate-900">
                  {!macro.isEodLocked && !macro.breadth.totalCount
                    ? '—'
                    : `${macro.breadth.level.toFixed(1)}%`}
                </span>
                <span className="text-[10px] text-slate-500 font-mono">
                  {macro.breadth.totalCount
                    ? `${macro.breadth.aboveCount}/${macro.breadth.totalCount} • Gate: ≥ ${macro.breadth.thresholdOrMa}%`
                    : `Gate: ≥ ${macro.breadth.thresholdOrMa}%`}
                </span>
              </div>
              <div className="mt-0.5 text-[9.5px] text-slate-400 font-sans">
                Rule: Exit &lt;{macro.breadth.thresholdOrMa}% | Re-entry &ge;{macro.breadth.thresholdOrMa}%
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Variant === 'card' (Fits in PortfolioBuilder modal cards grid)
  return (
    <div
      id={id}
      className={`p-3 rounded-xl border flex flex-col justify-between transition-all duration-200 ${
        isAllClear
          ? 'bg-white border-slate-200 hover:border-slate-300'
          : 'bg-rose-50/70 border-rose-300'
      } ${className}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between">
        <span className="text-[11px] text-slate-600 font-semibold flex items-center gap-1.5">
          <span>Macro Circuit Breakers</span>
          <span
            className={`text-[9px] font-bold px-1.5 py-0.2 rounded-full border ${
              isAllClear
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-rose-100 text-rose-800 border-rose-200'
            }`}
          >
            {isAllClear ? 'All Clear' : `${macro.activeBreakersCount} Triggered`}
          </span>
        </span>
        {isAllClear ? (
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
        ) : (
          <ShieldAlert className="w-3.5 h-3.5 text-rose-600" />
        )}
      </div>

      {/* 3 Breaker Indicators Detailed Display */}
      <div className="mt-2 space-y-1.5 text-[10.5px]">
        {/* 1. NIFTY 500 vs 200 SMA / DMA - Show both values explicitly */}
        <div
          className={`p-1.5 rounded-lg border ${
            macro.benchmark.isTriggered ? 'bg-white/90 border-rose-200' : 'bg-slate-50/70 border-slate-200/70'
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1 text-slate-700 font-medium text-[10px]">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  macro.benchmark.isTriggered ? 'bg-rose-500 animate-pulse' : 'bg-emerald-500'
                }`}
              />
              <span>N500 vs {macro.benchmark.activeMaLabel || '200 SMA'}:</span>
            </div>
            <span
              className={`text-[9px] font-bold px-1.5 py-0.2 rounded ${
                macro.benchmark.isTriggered ? 'bg-rose-100 text-rose-700' : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              {macro.benchmark.isTriggered ? 'FAILING (Below)' : 'PASS (Above)'}
            </span>
          </div>
          <div className="mt-1 flex items-baseline justify-between font-mono text-[11px]">
            <span className="text-slate-900 font-bold">
              Index: {macro.benchmark.level.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
            </span>
            <span className="text-slate-700 font-medium">
              200 SMA: {macro.benchmark.sma200.toLocaleString('en-IN', { maximumFractionDigits: 1 })}
            </span>
          </div>
          <div className="flex items-center justify-between text-[9.5px] text-slate-500 font-mono mt-0.5">
            <span className={macro.benchmark.isTriggered ? 'text-rose-600 font-semibold' : 'text-emerald-600 font-semibold'}>
              Gap: {macro.benchmark.diffPoints > 0 ? '+' : ''}{macro.benchmark.diffPoints.toFixed(1)} pts ({macro.benchmark.diffPct > 0 ? '+' : ''}{macro.benchmark.diffPct.toFixed(2)}%)
            </span>
            <span className="text-slate-400">
              EMA: {macro.benchmark.ema200.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </span>
          </div>
        </div>

        {/* 2. India VIX */}
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1 text-slate-600">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                macro.vix.isTriggered ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
            />
            <span>India VIX:</span>
          </div>
          <div className="font-mono text-slate-800 font-semibold">
            {macro.vix.level.toFixed(1)}{' '}
            <span className="text-[9px] text-slate-500 font-normal">
              / Gate &gt;{macro.vix.thresholdOrMa}
            </span>
            <span
              className={`text-[9px] font-bold ml-1 ${
                macro.vix.isTriggered ? 'text-rose-600' : 'text-emerald-600'
              }`}
            >
              {macro.vix.isTriggered ? '(SPIKE)' : '(PASS)'}
            </span>
          </div>
        </div>

        {/* 3. Market Breadth */}
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-1 text-slate-600">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                macro.breadth.isTriggered ? 'bg-rose-500' : 'bg-emerald-500'
              }`}
            />
            <span>Breadth (&gt;50 EMA):</span>
          </div>
          <div className="font-mono text-slate-800 font-semibold">
            {macro.breadth.level.toFixed(1)}%{' '}
            <span className="text-[9px] text-slate-500 font-normal">
              / Gate &ge;{macro.breadth.thresholdOrMa}%
            </span>
            <span
              className={`text-[9px] font-bold ml-1 ${
                macro.breadth.isTriggered ? 'text-rose-600' : 'text-emerald-600'
              }`}
            >
              {macro.breadth.isTriggered ? '(BREACH)' : '(PASS)'}
            </span>
          </div>
        </div>
      </div>

      {/* Footer / Regime Status */}
      <div className="mt-2 pt-1.5 border-t border-slate-200/80 flex items-center justify-between text-[10px]">
        <span className="text-slate-500">Regime Status:</span>
        <span
          className={`font-semibold ${
            isAllClear ? 'text-emerald-700' : 'text-rose-700'
          }`}
        >
          {isAllClear ? '100% Equity Active' : 'Defensive Cash Guard Active'}
        </span>
      </div>
    </div>
  );
};
