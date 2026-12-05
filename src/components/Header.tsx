import React, { useState, useRef, useEffect } from 'react';
import {
  TrendingUp,
  Briefcase,
  SlidersHorizontal,
  Code2,
  Upload,
  ChevronDown,
  Sparkles,
  RefreshCw,
  ShieldCheck,
  Globe,
  AlertCircle,
  Database,
  Bookmark,
  CalendarClock,
} from 'lucide-react';
import { NSEIndexKey, NightlySyncStatus } from '../types';
import { Layers, Activity, Compass, PieChart } from 'lucide-react';

interface HeaderProps {
  selectedIndex?: NSEIndexKey;
  stockCount?: number;
  activeView?: 'ledger' | 'cockpit' | 'universe' | 'corporate_actions';
  onChangeView?: (view: 'ledger' | 'cockpit' | 'universe' | 'corporate_actions') => void;
  holdingsCount?: number;
  corporateActionAlertCount?: number;
  hasPortfolioOrMomentumActionAlert?: boolean;
  portfolioSwitcher?: React.ReactNode;
  onOpenPortfolio?: () => void;
  onOpenRebalance: () => void;
  onOpenBacktest: () => void;
  onOpenSavedStrategies?: () => void;
  onOpenPythonCode: () => void;
  onOpenUpload: () => void;
  onOpenAuditModal: () => void;
  onOpenDatabaseUpload?: () => void;
  onForceSyncExchange?: () => void;
  isSyncingLive?: boolean;
  isUniverseLoading?: boolean;
  isPortfolioLoading?: boolean;
  winnerCount: number;
}

const DEFAULT_SYNC_STATUS: NightlySyncStatus = {
  lastSuccessfulSync: '2026-09-12T08:04:57.811Z',
  lastActualNSESync: '2026-09-12T08:04:57.811Z',
  lastAttempt: '2026-09-12T08:04:57.811Z',
  status: 'success',
  syncMode: 'live_nse_direct',
  errorMessage: null,
  scheduledCron: 'Daily at 00:00 IST (Official NSE Archive EOD Batch)',
  source: 'Official National Stock Exchange of India (archives.nseindia.com)',
  updatedIndices: ['nifty500', 'nifty50', 'niftynext50', 'niftymidcap150', 'niftysmallcap250'],
  stockCounts: {
    nifty500: 500,
    nifty50: 50,
    niftynext50: 50,
    niftymidcap150: 150,
    niftysmallcap250: 250,
  },
};

export const Header: React.FC<HeaderProps> = ({
  activeView = 'ledger',
  onChangeView,
  holdingsCount,
  portfolioSwitcher,
  onOpenPortfolio,
  onOpenRebalance,
  onOpenBacktest,
  onOpenSavedStrategies,
  onOpenPythonCode,
  onOpenUpload,
  onOpenAuditModal,
  onOpenDatabaseUpload,
  onForceSyncExchange,
  isSyncingLive,
  isUniverseLoading = false,
  isPortfolioLoading = false,
  winnerCount,
  corporateActionAlertCount = 0,
  hasPortfolioOrMomentumActionAlert = false,
}) => {
  const [isToolsOpen, setIsToolsOpen] = useState(false);
  const [syncStatus, setSyncStatus] = useState<NightlySyncStatus>(DEFAULT_SYNC_STATUS);
  const toolsMenuRef = useRef<HTMLDivElement>(null);

  // Poll sync status
  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const res = await fetch('/api/universe/sync-status', {
          headers: { Accept: 'application/json' },
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const json = await res.json();
          if (json.success && json.status) {
            setSyncStatus(json.status);
          }
        }
      } catch (err) {
        console.warn('Could not refresh sync status:', err);
      }
    };

    fetchStatus();
    const interval = setInterval(fetchStatus, 30000);
    return () => clearInterval(interval);
  }, [isSyncingLive]);

  // Close tools dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setIsToolsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const formatShortTime = (isoString?: string) => {
    if (!isoString) return 'Just now';
    try {
      const d = new Date(isoString);
      return d.toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return 'Just now';
    }
  };

  const isFailed = syncStatus?.status === 'failed';

  return (
    <header className="border-b border-slate-200/90 bg-white/95 backdrop-blur-md sticky top-0 z-30 shadow-xs">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-3 sm:py-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 sm:gap-4">
        {/* Top Header Row on Mobile: Brand on left, Tools & Telemetry on right */}
        <div className="flex items-center justify-between w-full lg:w-auto min-w-0">
          {/* Brand & Prominent Identity */}
          <div className="flex items-center gap-2.5 sm:gap-3.5 min-w-0">
            <div className="w-10 h-10 sm:w-14 sm:h-14 rounded-2xl bg-gradient-to-br from-slate-950 via-slate-900 to-slate-800 text-white flex items-center justify-center shadow-md sm:shadow-lg ring-1 ring-slate-700/60 shrink-0 relative group">
              <TrendingUp className="w-5 h-5 sm:w-7 sm:h-7 text-emerald-400 transition-transform group-hover:scale-110" />
              <span className="absolute -top-1 -right-1 flex h-2.5 w-2.5 sm:h-3 sm:w-3">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 sm:h-3 sm:w-3 bg-emerald-500 ring-2 ring-white"></span>
              </span>
            </div>

            <div className="min-w-0">
              <div className="flex items-baseline gap-1.5 sm:gap-2">
                <span className="text-xl sm:text-3xl font-black tracking-tight text-slate-950 font-sans">
                  MONETA
                </span>
                <span className="px-1.5 sm:px-2 py-0.5 rounded-md sm:rounded-lg bg-slate-950 text-emerald-400 text-[10px] sm:text-sm font-black tracking-wider font-mono shadow-xs border border-slate-800">
                  OS
                </span>
              </div>
            </div>
          </div>

          {/* Right Controls on Mobile (Telemetry Pill & Strategy Tools) */}
          <div className="flex items-center gap-1.5 sm:gap-2 lg:hidden shrink-0">
            <div
              className="flex items-center gap-1.5 bg-slate-50 hover:bg-slate-100 px-2 py-1 rounded-xl border border-slate-200 text-[10px] sm:text-xs transition-colors shadow-2xs"
              title={`EOD Ingestion Cadence: 6:30 PM IST • Last synced: ${formatShortTime(syncStatus?.lastSuccessfulSync)}`}
            >
              <span className="flex h-1.5 w-1.5 relative shrink-0">
                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${isFailed ? 'bg-amber-400' : 'bg-emerald-400'} opacity-75`}></span>
                <span className={`relative inline-flex rounded-full h-1.5 w-1.5 ${isFailed ? 'bg-amber-500' : 'bg-emerald-500'}`}></span>
              </span>
              <span className="font-mono text-slate-900 font-bold">6:30 PM</span>
            </div>

            <button
              id="btn-tools-menu-mobile"
              onClick={() => setIsToolsOpen((prev) => !prev)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 shadow-xs cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-600" />
              <span>Tools</span>
            </button>
          </div>
        </div>

        {/* Shared Global Navigation Tabs (Full-width 3-tab segment on mobile, standard on desktop) */}
        {onChangeView && (
          <nav className="flex items-center p-1 bg-slate-100/90 rounded-2xl border border-slate-200/80 shadow-xs w-full lg:w-auto max-w-full min-w-0">
            <button
              id="nav-portfolio-ledger"
              onClick={() => onChangeView('ledger')}
              className={`flex-1 min-w-0 lg:flex-initial flex items-center justify-center gap-1 sm:gap-2 px-1.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeView === 'ledger'
                  ? 'bg-white text-slate-950 shadow-sm ring-1 ring-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <Briefcase className={`w-3.5 h-3.5 shrink-0 ${activeView === 'ledger' ? 'text-emerald-600' : 'text-slate-500'}`} />
              <div className="flex flex-col items-start leading-[1.15] min-w-0 text-left">
                <span className="text-[10px] font-bold sm:hidden tracking-tight">Portfolio</span>
                <span className="text-[10px] font-bold sm:hidden tracking-tight">Ledger</span>
                <span className="hidden sm:inline text-xs font-bold">Portfolio Ledger</span>
              </div>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[9px] sm:text-[10px] font-mono font-bold shrink-0 inline-flex items-center justify-center min-w-[20px] ${
                  activeView === 'ledger' ? 'bg-slate-900 text-white' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {isPortfolioLoading ? (
                  <RefreshCw className={`w-2.5 h-2.5 animate-spin ${activeView === 'ledger' ? 'text-emerald-400' : 'text-slate-600'}`} />
                ) : (
                  holdingsCount ?? 11
                )}
              </span>
            </button>

            <button
              id="nav-strategy-cockpit"
              onClick={() => onChangeView('cockpit')}
              className={`flex-1 min-w-0 lg:flex-initial flex items-center justify-center gap-1 sm:gap-2 px-1.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeView === 'cockpit'
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <Activity className={`w-3.5 h-3.5 shrink-0 ${activeView === 'cockpit' ? 'text-emerald-400' : 'text-slate-500'}`} />
              <div className="flex flex-col items-start leading-[1.15] min-w-0 text-left">
                <span className="text-[10px] font-bold sm:hidden tracking-tight">Strategy</span>
                <span className="text-[10px] font-bold sm:hidden tracking-tight">Cockpit</span>
                <span className="hidden sm:inline text-xs font-bold">Strategy Cockpit</span>
              </div>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[9px] sm:text-[10px] font-mono font-bold shrink-0 ${
                  activeView === 'cockpit' ? 'bg-emerald-950 text-emerald-300' : 'bg-slate-200 text-slate-700'
                }`}
              >
                Wed
              </span>
            </button>

            <button
              id="nav-momentum-universe"
              onClick={() => onChangeView('universe')}
              className={`flex-1 min-w-0 lg:flex-initial flex items-center justify-center gap-1 sm:gap-2 px-1.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeView === 'universe'
                  ? 'bg-white text-slate-950 shadow-sm ring-1 ring-slate-200/80'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
            >
              <TrendingUp className={`w-3.5 h-3.5 shrink-0 ${activeView === 'universe' ? 'text-emerald-600' : 'text-slate-500'}`} />
              <div className="flex flex-col items-start leading-[1.15] min-w-0 text-left">
                <span className="text-[10px] font-bold sm:hidden tracking-tight">Momentum</span>
                <span className="text-[10px] font-bold sm:hidden tracking-tight">Universe</span>
                <span className="hidden sm:inline text-xs font-bold">Momentum Universe</span>
              </div>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[9px] sm:text-[10px] font-mono font-bold shrink-0 inline-flex items-center justify-center min-w-[20px] ${
                  activeView === 'universe' ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-200 text-slate-700'
                }`}
              >
                {isUniverseLoading ? (
                  <RefreshCw className="w-2.5 h-2.5 animate-spin text-emerald-700" />
                ) : (
                  winnerCount
                )}
              </span>
            </button>

            <button
              id="nav-corporate-actions"
              onClick={() => onChangeView('corporate_actions')}
              className={`flex-1 min-w-0 lg:flex-initial flex items-center justify-center gap-1 sm:gap-2 px-1.5 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                activeView === 'corporate_actions'
                  ? 'bg-amber-50 text-amber-950 shadow-sm ring-1 ring-amber-300'
                  : hasPortfolioOrMomentumActionAlert
                  ? 'text-amber-900 bg-amber-50/70 hover:bg-amber-100/70'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-white/50'
              }`}
              title="View upcoming splits, bonuses, mergers & demergers"
            >
              <CalendarClock
                className={`w-3.5 h-3.5 shrink-0 ${
                  activeView === 'corporate_actions' || hasPortfolioOrMomentumActionAlert
                    ? 'text-amber-600'
                    : 'text-slate-500'
                }`}
              />
              <div className="flex flex-col items-start leading-[1.15] min-w-0 text-left">
                <span className="text-[10px] font-bold sm:hidden tracking-tight">Corp</span>
                <span className="text-[10px] font-bold sm:hidden tracking-tight">Actions</span>
                <span className="hidden sm:inline text-xs font-bold">Corp Actions</span>
              </div>
              <span
                className={`px-1.5 py-0.2 rounded-full text-[9px] sm:text-[10px] font-mono font-bold shrink-0 inline-flex items-center justify-center min-w-[20px] ${
                  hasPortfolioOrMomentumActionAlert
                    ? 'bg-amber-500 text-white'
                    : activeView === 'corporate_actions'
                    ? 'bg-amber-200 text-amber-950'
                    : 'bg-slate-200 text-slate-700'
                }`}
              >
                {corporateActionAlertCount}
              </span>
            </button>
          </nav>
        )}

        {/* Top-Right Stack (Desktop): Telemetry Pill on top, Tools Dropdown right below */}
        <div className="hidden lg:flex flex-col items-end justify-center gap-1.5 shrink-0">
          {/* Top Row: Condensed Auto-Refreshed Data Status Pill */}
          <div
            className="flex items-center gap-2 bg-slate-50/90 hover:bg-slate-100 px-2.5 py-1 rounded-xl border border-slate-200/80 text-xs transition-colors shadow-2xs"
            title={`EOD Ingestion Cadence: 6:30 PM IST • Last synced: ${formatShortTime(syncStatus?.lastSuccessfulSync)}`}
          >
            <span className="flex h-2 w-2 relative shrink-0">
              <span className={`animate-ping absolute inline-flex h-full w-full rounded-full ${isFailed ? 'bg-amber-400' : 'bg-emerald-400'} opacity-75`}></span>
              <span className={`relative inline-flex rounded-full h-2 w-2 ${isFailed ? 'bg-amber-500' : 'bg-emerald-500'}`}></span>
            </span>

            <div className="flex items-center gap-1.5 text-[11px]">
              <span className="text-slate-500 font-medium">EOD Sync</span>
              <span className="font-mono text-slate-900 font-bold">6:30 PM IST</span>
            </div>
          </div>

          {/* Bottom Row: Strategy Tools Dropdown */}
          <div className="relative" ref={toolsMenuRef}>
            <button
              id="btn-tools-menu"
              onClick={() => setIsToolsOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl text-xs font-semibold bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 shadow-xs transition-colors cursor-pointer"
              title="Strategy utilities, multi-account manager, cross-source audits, and quantitative tools"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-600" />
              <span>Tools</span>
              <ChevronDown className={`w-3.5 h-3.5 text-slate-500 transition-transform ${isToolsOpen ? 'rotate-180' : ''}`} />
            </button>

            {isToolsOpen && (
              <div className="absolute right-0 mt-1.5 w-80 bg-white rounded-2xl shadow-2xl border border-slate-200 py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100 overflow-hidden">
                {/* Multi-Portfolio & Cloud Firestore Section */}
                {portfolioSwitcher && (
                  <div className="p-1.5">
                    {portfolioSwitcher}
                  </div>
                )}

                <div className="my-1 border-t border-slate-100" />
                <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Quant & Strategy Tools
                </div>

                <button
                  id="btn-open-backtest"
                  onClick={() => {
                    setIsToolsOpen(false);
                    onOpenBacktest();
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-900 flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <TrendingUp className="w-4 h-4 text-indigo-600 shrink-0" />
                  <div>
                    <div className="font-semibold text-slate-900">10-Year Backtest</div>
                    <div className="text-[10px] text-slate-500">Historical performance & metrics</div>
                  </div>
                </button>

                <button
                  id="btn-saved-strategies"
                  onClick={() => {
                    setIsToolsOpen(false);
                    if (onOpenSavedStrategies) onOpenSavedStrategies();
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-purple-50 hover:text-purple-900 flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Bookmark className="w-4 h-4 text-purple-600 shrink-0" />
                  <div>
                    <div className="font-semibold text-slate-900">Saved Strategies</div>
                    <div className="text-[10px] text-slate-500">View, backtest & deploy strategy setups</div>
                  </div>
                </button>

                <button
                  id="btn-rebalance-check"
                  onClick={() => {
                    setIsToolsOpen(false);
                    onOpenRebalance();
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-amber-50 hover:text-amber-900 flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="w-4 h-4 text-amber-600 shrink-0" />
                  <div>
                    <div className="font-semibold text-slate-900">Rebalance Simulator</div>
                    <div className="text-[10px] text-slate-500">Monthly rules & turnover checks</div>
                  </div>
                </button>

                <button
                  id="btn-open-audit-modal"
                  onClick={() => {
                    setIsToolsOpen(false);
                    onOpenAuditModal();
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-950 flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div>
                    <div className="font-semibold text-slate-900">Cross-Source CMP Audit</div>
                    <div className="text-[10px] text-slate-500">Cross-verify prices vs secondary feeds</div>
                  </div>
                </button>

                <div className="my-1 border-t border-slate-100" />
                <div className="px-3 py-1 text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                  Developer & Data
                </div>

                <button
                  id="btn-upload-db"
                  onClick={() => {
                    setIsToolsOpen(false);
                    if (onOpenDatabaseUpload) onOpenDatabaseUpload();
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-950 flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Database className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div>
                    <div className="font-semibold text-slate-900 flex items-center gap-1.5">
                      <span>10-Year DB (.db / .zip)</span>
                      <span className="text-[9px] font-mono px-1 py-0.2 rounded bg-emerald-100 text-emerald-800 font-bold">
                        Angel One
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500">Stream 40MB+ DB directly to server</div>
                  </div>
                </button>

                <button
                  id="btn-python-export"
                  onClick={() => {
                    setIsToolsOpen(false);
                    onOpenPythonCode();
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-blue-50 hover:text-blue-900 flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Code2 className="w-4 h-4 text-blue-600 shrink-0" />
                  <div>
                    <div className="font-semibold text-slate-900">Python / Streamlit Code</div>
                    <div className="text-[10px] text-slate-500">Export quant algorithm scripts</div>
                  </div>
                </button>

                <button
                  id="btn-upload-csv"
                  onClick={() => {
                    setIsToolsOpen(false);
                    onOpenUpload();
                  }}
                  className="w-full text-left px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 flex items-center gap-2.5 transition-colors cursor-pointer"
                >
                  <Upload className="w-4 h-4 text-slate-500 shrink-0" />
                  <div>
                    <div className="font-semibold text-slate-900">Custom Universe CSV</div>
                    <div className="text-[10px] text-slate-500">Upload official NSE index list</div>
                  </div>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
};


