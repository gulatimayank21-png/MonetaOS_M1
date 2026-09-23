import React, { useState, useEffect } from 'react';
import {
  X,
  Bookmark,
  Trash2,
  Play,
  Briefcase,
  Sparkles,
  Award,
  Shield,
  ShieldAlert,
  TrendingUp,
  Clock,
  CheckCircle2,
  ArrowRight,
  Plus,
  Coins,
  RefreshCw,
  Flame,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { SavedStrategy, BacktestConfig } from '../types';
import { getSavedStrategies, deleteStrategy } from '../utils/portfolioStrategyManager';
import {
  formatInvestmentMode,
  formatRebalanceCadence,
  format52WProximity,
  formatCircuitBreakers,
  formatDefensiveCash,
} from '../utils/strategyFormatter';

interface SavedStrategiesListModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLoadStrategy: (strategy: SavedStrategy) => void;
  onApplyStrategy: (strategy: SavedStrategy) => void;
}

export const SavedStrategiesListModal: React.FC<SavedStrategiesListModalProps> = ({
  isOpen,
  onClose,
  onLoadStrategy,
  onApplyStrategy,
}) => {
  const [strategies, setStrategies] = useState<SavedStrategy[]>([]);
  const [expandedStrategyId, setExpandedStrategyId] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setStrategies(getSavedStrategies());
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    deleteStrategy(id);
    setStrategies(getSavedStrategies());
  };

  const toggleExpand = (id: string) => {
    setExpandedStrategyId((prev) => (prev === id ? null : id));
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-2xl w-full max-h-[88vh] overflow-hidden flex flex-col">
        {/* Header */}
        <div className="p-5 border-b border-slate-100 flex items-start justify-between bg-slate-50/70 shrink-0">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-purple-600 text-white shadow-xs">
              <Bookmark className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 tracking-tight">
                Saved Strategy Profiles Library
              </h2>
              <p className="text-xs text-slate-500">
                Manage, inspect, and deploy backtested momentum strategy profiles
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

        {/* List Content */}
        <div className="p-5 overflow-y-auto space-y-3.5 flex-1">
          {strategies.length === 0 ? (
            <div className="py-12 text-center text-slate-500 space-y-2">
              <Bookmark className="w-8 h-8 mx-auto text-slate-300" />
              <div className="font-bold text-sm text-slate-700">No Saved Strategies Yet</div>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Run a simulation in the Backtest Simulator and click <strong>&quot;Save Strategy&quot;</strong> to persist your quantitative parameters here.
              </p>
            </div>
          ) : (
            strategies.map((strat) => {
              const inv = formatInvestmentMode(strat.config);
              const reb = formatRebalanceCadence(strat.config.rebalanceCadence);
              const prox = format52WProximity(strat.config.enforce52WHigh, strat.config.maxDistance52WHighPct);
              const cb = formatCircuitBreakers(strat.config.circuitBreakers);
              const cash = formatDefensiveCash(strat.config.defensiveAssetType, strat.config.defensiveCashYieldPct);
              const isExpanded = expandedStrategyId === strat.id;

              return (
                <div
                  key={strat.id}
                  className="p-4 rounded-xl border border-slate-200 hover:border-purple-300 hover:shadow-xs transition-all bg-white space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <h3 className="font-bold text-sm text-slate-900">{strat.name}</h3>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                          {strat.config.portfolioSize} Stocks
                        </span>
                        {/* Investment Mode Badge */}
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          inv.mode === 'sip'
                            ? 'bg-amber-100 text-amber-900 border-amber-300'
                            : inv.mode === 'hybrid'
                            ? 'bg-indigo-100 text-indigo-900 border-indigo-300'
                            : 'bg-blue-100 text-blue-900 border-blue-300'
                        }`}>
                          {inv.badge}
                        </span>
                        {/* Cadence Badge */}
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          reb.isWeekly
                            ? 'bg-purple-100 text-purple-900 border-purple-300'
                            : 'bg-slate-100 text-slate-700 border-slate-300'
                        }`}>
                          {reb.shortLabel}
                        </span>
                        {/* 52W Proximity Badge */}
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                          prox.isEnforced
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}>
                          {prox.shortLabel}
                        </span>
                      </div>

                      {strat.description && (
                        <p className="text-xs text-slate-500 leading-snug whitespace-pre-line line-clamp-2">
                          {strat.description}
                        </p>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={(e) => handleDelete(strat.id, e)}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer shrink-0"
                      title="Delete strategy"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Metrics Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-100">
                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                      <div className="text-[10px] text-slate-500 font-medium">
                        {strat.metrics.isXirr ? 'XIRR' : 'CAGR'}
                      </div>
                      <div className="text-sm font-mono font-bold text-indigo-900">
                        {strat.metrics.cagrOrXirr}%
                      </div>
                    </div>

                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                      <div className="text-[10px] text-slate-500 font-medium">Max Drawdown</div>
                      <div className="text-sm font-mono font-bold text-rose-600">
                        {strat.metrics.maxDrawdown}%
                      </div>
                    </div>

                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                      <div className="text-[10px] text-slate-500 font-medium">Sharpe Ratio</div>
                      <div className="text-sm font-mono font-bold text-slate-800">
                        {strat.metrics.sharpeRatio}
                      </div>
                    </div>

                    <div className="bg-slate-50 p-2 rounded-lg border border-slate-100">
                      <div className="text-[10px] text-slate-500 font-medium">Win Rate</div>
                      <div className="text-sm font-mono font-bold text-emerald-600">
                        {strat.metrics.winRate}%
                      </div>
                    </div>
                  </div>

                  {/* Circuit Breakers & Sizing Summary Strip */}
                  <div className="bg-slate-50/80 p-2.5 rounded-lg border border-slate-200/70 space-y-1.5 text-[10px]">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-1.5 font-bold text-slate-800">
                        {cb.isEnabled ? (
                          <ShieldAlert className="w-3.5 h-3.5 text-amber-600" />
                        ) : (
                          <Shield className="w-3.5 h-3.5 text-slate-400" />
                        )}
                        <span>Circuit Breakers:</span>
                        <span className={`px-1.5 py-0.2 rounded font-semibold ${
                          cb.isEnabled ? 'bg-amber-100 text-amber-900' : 'bg-slate-200 text-slate-700'
                        }`}>
                          {cb.shortBadge}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => toggleExpand(strat.id)}
                        className="text-[10px] text-indigo-600 hover:text-indigo-800 font-medium flex items-center gap-0.5 cursor-pointer"
                      >
                        <span>{isExpanded ? 'Hide Details' : 'View Full Recipe'}</span>
                        {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </button>
                    </div>

                    {/* Sizing Tags */}
                    <div className="flex flex-wrap items-center gap-1.5 text-slate-600 pt-0.5">
                      <span className="bg-white px-2 py-0.5 rounded border border-slate-200">
                        Sizing: <strong>{strat.config.weightStrategy?.replace(/_/g, ' ') || 'Equal Weight'}</strong>
                      </span>
                      <span className="bg-white px-2 py-0.5 rounded border border-slate-200">
                        SL: <strong>-{strat.config.stopLossPct}%</strong> / Target: <strong>+{strat.config.targetGainPct}%</strong>
                      </span>
                      <span className="bg-white px-2 py-0.5 rounded border border-slate-200">
                        Retention: <strong>Rank &le; {strat.config.retentionBufferRank ?? 25}</strong>
                      </span>
                      <span className="bg-white px-2 py-0.5 rounded border border-slate-200">
                        Cash: <strong>{cash.fullText}</strong>
                      </span>
                    </div>

                    {/* Expandable Recipe Breakdown */}
                    {isExpanded && (
                      <div className="mt-2 pt-2 border-t border-slate-200/80 space-y-1.5 text-[10px] text-slate-700 bg-white p-2.5 rounded-lg border border-slate-200 animate-in fade-in">
                        <div className="font-bold text-slate-900 flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                          Detailed Quantitative Parameters:
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 pl-4">
                          <div>• Inflow: <strong>{inv.title}</strong> ({inv.subtitle})</div>
                          <div>• Cadence: <strong>{reb.label}</strong></div>
                          <div>• 52W Proximity: <strong>{prox.label}</strong></div>
                          <div>• Idle Cash Parking: <strong>{cash.fullText}</strong></div>
                        </div>

                        {cb.isEnabled && (
                          <div className="mt-1 pt-1 border-t border-slate-100">
                            <div className="font-semibold text-amber-900 mb-0.5">Active Circuit Breaker Conditions ({cb.logic} Logic):</div>
                            <ul className="pl-4 space-y-0.5">
                              {cb.conditions.map((cond, cIdx) => (
                                <li key={cIdx} className="text-slate-600 flex items-center gap-1.5">
                                  <span className="w-1 h-1 rounded-full bg-amber-500" />
                                  <span>{cond}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Actions */}
                  <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                    <span className="text-[10px] text-slate-400 font-mono">
                      Saved: {new Date(strat.createdAt).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}
                    </span>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          onLoadStrategy(strat);
                          onClose();
                        }}
                        className="px-2.5 py-1 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                        title="Load all parameters into Backtest Simulator"
                      >
                        <Play className="w-3 h-3 fill-current" />
                        <span>Load in Backtester</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          onApplyStrategy(strat);
                          onClose();
                        }}
                        className="px-3 py-1 text-xs font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-lg inline-flex items-center gap-1 shadow-2xs transition-colors cursor-pointer"
                        title="Apply strategy to live or new portfolio"
                      >
                        <Briefcase className="w-3 h-3" />
                        <span>Apply to Portfolio</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex items-center justify-between shrink-0">
          <span className="text-xs text-slate-500 font-medium">
            {strategies.length} Strategy Profile{strategies.length === 1 ? '' : 's'} Stored
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
