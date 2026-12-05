import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  RefreshCw,
  Search,
  AlertTriangle,
  Briefcase,
  TrendingUp,
  Globe,
  CheckCircle2,
  ArrowRight,
  Sparkles,
} from 'lucide-react';
import { CorporateActionAlertItem, StockRecord } from '../types';
import { PortfolioLedgerState } from '../utils/portfolioLedgerManager';
import { formatCorporateActionExLabel } from '../utils/corporateActionsFeed';

interface CorporateActionsViewProps {
  alerts: CorporateActionAlertItem[];
  lastUpdatedAt?: string | null;
  isLoading?: boolean;
  onRefresh?: () => void;
  ledger: PortfolioLedgerState;
  filteredMomentumTickers: Set<string>;
  qualifiedRankMap: Map<string, number>;
  universeStocks: StockRecord[];
  onNavigateToView?: (view: 'ledger' | 'cockpit' | 'universe') => void;
}

type ScopeFilter = 'relevant' | 'portfolio' | 'momentum' | 'nifty500' | 'all';
type TimingFilter = 'upcoming' | 'all';
type ActionTypeFilter = 'ALL' | 'SPLIT' | 'BONUS' | 'DEMERGER' | 'MERGER';

const ACTION_BADGE_CLASS: Record<CorporateActionAlertItem['actionType'], string> = {
  SPLIT: 'bg-amber-100 text-amber-950 border-amber-300',
  BONUS: 'bg-violet-100 text-violet-950 border-violet-300',
  DEMERGER: 'bg-orange-100 text-orange-950 border-orange-300',
  MERGER: 'bg-sky-100 text-sky-950 border-sky-300',
  OTHER: 'bg-slate-100 text-slate-800 border-slate-300',
};

export const CorporateActionsView: React.FC<CorporateActionsViewProps> = ({
  alerts,
  lastUpdatedAt,
  isLoading = false,
  onRefresh,
  ledger,
  filteredMomentumTickers,
  qualifiedRankMap,
  universeStocks,
  onNavigateToView,
}) => {
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('relevant');
  const [timingFilter, setTimingFilter] = useState<TimingFilter>('upcoming');
  const [typeFilter, setTypeFilter] = useState<ActionTypeFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const heldTickers = useMemo(() => {
    const set = new Set<string>();
    for (const h of ledger.holdings) {
      if (h.quantity > 0) {
        set.add(h.ticker.toUpperCase().replace(/\.NS$/i, ''));
      }
    }
    return set;
  }, [ledger.holdings]);

  const nifty500TickerSet = useMemo(() => {
    const set = new Set<string>();
    for (const s of universeStocks) {
      set.add(s.ticker.toUpperCase().replace(/\.NS$/i, ''));
    }
    return set;
  }, [universeStocks]);

  const stockNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of universeStocks) {
      map.set(s.ticker.toUpperCase().replace(/\.NS$/i, ''), s.name);
    }
    return map;
  }, [universeStocks]);

  const stats = useMemo(() => {
    let portfolioUpcoming = 0;
    let momentumUpcoming = 0;
    let nifty500Upcoming = 0;
    let recentAutoAdjusted = 0;

    for (const a of alerts) {
      const sym = a.symbol.toUpperCase();
      const isN500 = a.isNifty500 || nifty500TickerSet.has(sym);
      const isUpcoming = a.timingStatus === 'UPCOMING' || a.timingStatus === 'TODAY';

      if (isUpcoming) {
        if (heldTickers.has(sym)) portfolioUpcoming++;
        if (filteredMomentumTickers.has(sym)) momentumUpcoming++;
        if (isN500) nifty500Upcoming++;
      } else if (
        a.timingStatus === 'RECENT' &&
        isN500 &&
        a.daysUntilEx !== null &&
        a.daysUntilEx !== undefined &&
        a.daysUntilEx >= -14
      ) {
        recentAutoAdjusted++;
      }
    }

    return {
      portfolioUpcoming,
      momentumUpcoming,
      nifty500Upcoming,
      recentAutoAdjusted,
    };
  }, [alerts, heldTickers, filteredMomentumTickers, nifty500TickerSet]);

  const filteredAlerts = useMemo(() => {
    const q = searchQuery.trim().toUpperCase();
    return alerts.filter((a) => {
      const sym = a.symbol.toUpperCase();
      const isHeld = heldTickers.has(sym);
      const isMomentum = filteredMomentumTickers.has(sym);
      const isN500 = Boolean(a.isNifty500 || nifty500TickerSet.has(sym));

      if (timingFilter === 'upcoming') {
        if (a.timingStatus !== 'UPCOMING' && a.timingStatus !== 'TODAY') return false;
      }

      if (scopeFilter === 'portfolio' && !isHeld) return false;
      if (scopeFilter === 'momentum' && !isMomentum) return false;
      if (scopeFilter === 'nifty500' && !isN500) return false;
      if (scopeFilter === 'relevant' && !isHeld && !isMomentum && !isN500 && !a.isMacroInstrument) {
        return false;
      }

      if (typeFilter !== 'ALL' && a.actionType !== typeFilter) return false;

      if (q) {
        const name = (stockNameMap.get(sym) || '').toUpperCase();
        const subj = a.subject.toUpperCase();
        if (!sym.includes(q) && !name.includes(q) && !subj.includes(q)) return false;
      }

      return true;
    });
  }, [
    alerts,
    scopeFilter,
    timingFilter,
    typeFilter,
    searchQuery,
    heldTickers,
    filteredMomentumTickers,
    nifty500TickerSet,
    stockNameMap,
  ]);

  const renderCountdownPill = (a: CorporateActionAlertItem) => {
    if (a.timingStatus === 'TODAY') {
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-rose-100 text-rose-800 border border-rose-300">
          EX-DATE TODAY
        </span>
      );
    }
    if (a.timingStatus === 'UPCOMING' && a.daysUntilEx !== null && a.daysUntilEx !== undefined) {
      return (
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold border ${
            a.daysUntilEx <= 5
              ? 'bg-amber-100 text-amber-900 border-amber-300'
              : 'bg-slate-100 text-slate-700 border-slate-200'
          }`}
        >
          In {a.daysUntilEx} day{a.daysUntilEx === 1 ? '' : 's'}
        </span>
      );
    }
    if (a.timingStatus === 'RECENT' && a.daysUntilEx !== null && a.daysUntilEx !== undefined) {
      const daysAgo = Math.abs(a.daysUntilEx);
      return (
        <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 inline-flex items-center gap-1">
          <CheckCircle2 className="w-3 h-3" />
          <span>{daysAgo}d ago • Adjusted</span>
        </span>
      );
    }
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-slate-100 text-slate-600">
        Scheduled
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* Top Banner */}
      <div className="rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-indigo-950 text-white p-5 sm:p-6 border border-slate-800 shadow-lg">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-400 text-slate-950">
                <CalendarClock className="w-3 h-3" />
                <span>NSE CORPORATE ACTIONS RADAR</span>
              </span>
              {lastUpdatedAt && (
                <span className="text-[11px] font-mono text-slate-400">
                  Feed updated:{' '}
                  {new Date(lastUpdatedAt).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              )}
            </div>
            <h2 className="text-lg sm:text-xl font-black tracking-tight">
              Upcoming Splits, Bonuses, Mergers &amp; Demergers
            </h2>
            <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
              Monitor upcoming corporate actions affecting your{' '}
              <strong className="text-white">Portfolio Holdings</strong>,{' '}
              <strong className="text-white">Filtered Momentum Universe</strong>, and the{' '}
              <strong className="text-white">Nifty 500</strong>. One trading day after each ex-date, the daily sync
              pipeline automatically re-fetches adjusted OHLCV history from Yahoo Finance so 50-EMA breadth and
              momentum ranks stay distortion-free.
            </p>
          </div>

          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              disabled={isLoading}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold bg-white/10 hover:bg-white/20 text-white border border-white/20 transition-colors cursor-pointer shrink-0 self-start md:self-auto"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              <span>{isLoading ? 'Refreshing...' : 'Refresh NSE Feed'}</span>
            </button>
          )}
        </div>
      </div>

      {/* 4 KPI Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => {
            setScopeFilter('portfolio');
            setTimingFilter('upcoming');
          }}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            stats.portfolioUpcoming > 0
              ? 'bg-amber-50/90 border-amber-300 shadow-xs hover:bg-amber-100/70'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-600 font-semibold">
            <span>My Portfolio Holdings</span>
            <Briefcase
              className={`w-4 h-4 ${stats.portfolioUpcoming > 0 ? 'text-amber-700' : 'text-slate-400'}`}
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black font-mono text-slate-950">
              {stats.portfolioUpcoming}
            </span>
            <span className="text-[11px] text-slate-500">upcoming</span>
          </div>
          <div className="mt-1 text-[10px] text-slate-500">
            Actions on stocks currently in your ledger
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setScopeFilter('momentum');
            setTimingFilter('upcoming');
          }}
          className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
            stats.momentumUpcoming > 0
              ? 'bg-violet-50/80 border-violet-300 shadow-xs hover:bg-violet-100/70'
              : 'bg-white border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-600 font-semibold">
            <span>Filtered Momentum</span>
            <TrendingUp
              className={`w-4 h-4 ${stats.momentumUpcoming > 0 ? 'text-violet-700' : 'text-slate-400'}`}
            />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black font-mono text-slate-950">
              {stats.momentumUpcoming}
            </span>
            <span className="text-[11px] text-slate-500">upcoming</span>
          </div>
          <div className="mt-1 text-[10px] text-slate-500">
            Actions on active Momentum Universe picks
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setScopeFilter('nifty500');
            setTimingFilter('upcoming');
          }}
          className="text-left p-4 rounded-2xl border bg-white border-slate-200 hover:border-slate-300 transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-600 font-semibold">
            <span>Nifty 500 Upcoming</span>
            <Globe className="w-4 h-4 text-sky-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black font-mono text-slate-950">
              {stats.nifty500Upcoming}
            </span>
            <span className="text-[11px] text-slate-500">scheduled</span>
          </div>
          <div className="mt-1 text-[10px] text-slate-500">
            Splits, bonuses &amp; demergers across N500
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setScopeFilter('nifty500');
            setTimingFilter('all');
          }}
          className="text-left p-4 rounded-2xl border bg-white border-slate-200 hover:border-slate-300 transition-all cursor-pointer"
        >
          <div className="flex items-center justify-between text-xs text-slate-600 font-semibold">
            <span>Recent Auto-Adjusted</span>
            <Sparkles className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-black font-mono text-emerald-700">
              {stats.recentAutoAdjusted}
            </span>
            <span className="text-[11px] text-slate-500">past 14d</span>
          </div>
          <div className="mt-1 text-[10px] text-slate-500">
            OHLCV refreshed post ex-date via Yahoo
          </div>
        </button>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          {/* Scope Filter Pills */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                { id: 'relevant', label: 'N500 & Portfolio' },
                { id: 'portfolio', label: `My Portfolio (${stats.portfolioUpcoming})` },
                { id: 'momentum', label: `Momentum Universe (${stats.momentumUpcoming})` },
                { id: 'nifty500', label: 'Nifty 500' },
                { id: 'all', label: 'All NSE Equities' },
              ] as Array<{ id: ScopeFilter; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setScopeFilter(opt.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                  scopeFilter === opt.id
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200/70'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Timing & Search */}
          <div className="flex items-center gap-2 flex-wrap">
            <div className="inline-flex rounded-xl bg-slate-100 p-0.5 border border-slate-200">
              <button
                type="button"
                onClick={() => setTimingFilter('upcoming')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  timingFilter === 'upcoming'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Upcoming &amp; Today
              </button>
              <button
                type="button"
                onClick={() => setTimingFilter('all')}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                  timingFilter === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Include Recent
              </button>
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search symbol or action..."
                className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs bg-slate-50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 w-52"
              />
            </div>
          </div>
        </div>

        {/* Action Type Filter */}
        <div className="flex items-center gap-1.5 flex-wrap pt-2 border-t border-slate-100">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mr-1">
            Action Type:
          </span>
          {(['ALL', 'SPLIT', 'BONUS', 'DEMERGER', 'MERGER'] as ActionTypeFilter[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold border transition-colors cursor-pointer ${
                typeFilter === t
                  ? 'bg-amber-100 text-amber-950 border-amber-300'
                  : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* Results Table / Cards */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        {filteredAlerts.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
              <CalendarClock className="w-6 h-6" />
            </div>
            <div className="text-sm font-bold text-slate-900">
              No Corporate Actions Match Current Filters
            </div>
            <p className="text-xs text-slate-500 max-w-md mx-auto">
              {alerts.length === 0
                ? 'No corporate action alerts are currently loaded from NSE / EOD delta feed yet. Click "Refresh NSE Feed" or switch to "All NSE Equities" after the daily sync runs.'
                : 'Try switching scope to "Nifty 500" or "All NSE Equities", or include recent past actions.'}
            </p>
            {onNavigateToView && (
              <div className="pt-1 flex items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => onNavigateToView('ledger')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 cursor-pointer"
                >
                  <span>Back to Portfolio Ledger</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Mobile Cards */}
            <div className="divide-y divide-slate-100 lg:hidden">
              {filteredAlerts.map((a, idx) => {
                const sym = a.symbol.toUpperCase();
                const isHeld = heldTickers.has(sym);
                const isMomentum = filteredMomentumTickers.has(sym);
                const rank = qualifiedRankMap.get(sym);
                const isN500 = Boolean(a.isNifty500 || nifty500TickerSet.has(sym));

                return (
                  <div
                    key={`${sym}-${a.exDateIso || a.exDate || idx}-${idx}`}
                    className={`p-4 space-y-2 ${
                      isHeld
                        ? 'bg-amber-50/50 border-l-4 border-l-amber-500'
                        : isMomentum
                        ? 'bg-violet-50/40 border-l-4 border-l-violet-500'
                        : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono font-black text-sm text-slate-950">{sym}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded border text-[9px] font-mono font-bold ${
                              ACTION_BADGE_CLASS[a.actionType]
                            }`}
                          >
                            {a.actionType}
                          </span>
                          {isHeld && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-600 text-white text-[9px] font-bold">
                              IN PORTFOLIO
                            </span>
                          )}
                          {isMomentum && (
                            <span className="px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9px] font-bold">
                              {rank ? `MOMENTUM #${rank}` : 'MOMENTUM'}
                            </span>
                          )}
                          {isN500 && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[9px] font-mono font-semibold">
                              N500
                            </span>
                          )}
                        </div>
                        {stockNameMap.get(sym) && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {stockNameMap.get(sym)}
                          </div>
                        )}
                      </div>
                      {renderCountdownPill(a)}
                    </div>

                    <p className="text-xs text-slate-700 leading-relaxed">{a.subject}</p>

                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 pt-1">
                      <span>Ex-Date: {a.exDate || formatCorporateActionExLabel(a)}</span>
                      {a.recordDate && <span>Record: {a.recordDate}</span>}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden lg:block overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-500 font-mono text-[11px] uppercase tracking-wider">
                    <th className="py-3 px-4">Stock &amp; Exposure</th>
                    <th className="py-3 px-3">Action Type</th>
                    <th className="py-3 px-3">Ex-Date</th>
                    <th className="py-3 px-3">Record Date</th>
                    <th className="py-3 px-3">NSE Corporate Action Details</th>
                    <th className="py-3 px-4 text-right">Status / Price Sync</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredAlerts.map((a, idx) => {
                    const sym = a.symbol.toUpperCase();
                    const isHeld = heldTickers.has(sym);
                    const isMomentum = filteredMomentumTickers.has(sym);
                    const rank = qualifiedRankMap.get(sym);
                    const isN500 = Boolean(a.isNifty500 || nifty500TickerSet.has(sym));

                    return (
                      <tr
                        key={`${sym}-${a.exDateIso || a.exDate || idx}-${idx}`}
                        className={`hover:bg-slate-50/70 transition-colors ${
                          isHeld
                            ? 'bg-amber-50/45'
                            : isMomentum
                            ? 'bg-violet-50/35'
                            : ''
                        }`}
                      >
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono font-black text-slate-950 text-sm">
                              {sym}
                            </span>
                            {isHeld && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-600 text-white text-[9px] font-bold">
                                <AlertTriangle className="w-2.5 h-2.5" />
                                HELD
                              </span>
                            )}
                            {isMomentum && (
                              <span className="px-1.5 py-0.5 rounded bg-violet-600 text-white text-[9px] font-bold">
                                {rank ? `MOMENTUM #${rank}` : 'MOMENTUM'}
                              </span>
                            )}
                            {isN500 && (
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 text-[9px] font-mono font-semibold border border-slate-200">
                                N500
                              </span>
                            )}
                          </div>
                          {stockNameMap.get(sym) && (
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {stockNameMap.get(sym)}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[10px] font-mono font-bold ${
                              ACTION_BADGE_CLASS[a.actionType]
                            }`}
                          >
                            {a.actionType}
                          </span>
                        </td>
                        <td className="py-3 px-3 font-mono whitespace-nowrap">
                          <div className="font-bold text-slate-900">
                            {a.exDate || formatCorporateActionExLabel(a)}
                          </div>
                          {a.exDateIso && (
                            <div className="text-[10px] text-slate-400">{a.exDateIso}</div>
                          )}
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-600 whitespace-nowrap">
                          {a.recordDate && a.recordDate !== '-' ? a.recordDate : '—'}
                        </td>
                        <td className="py-3 px-3 text-slate-700 max-w-md">{a.subject}</td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {renderCountdownPill(a)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
