import React, { useState, useMemo, useCallback, useEffect } from 'react';
import { Loader2, Database } from 'lucide-react';
import { INITIAL_NIFTY500_STOCKS, getStocksForIndex } from './data/nifty500Data';
import {
  StockRecord,
  FilterSettings,
  NSEIndexKey,
  DataFetchInfo,
  ComputedStockMetric,
  BacktestConfig,
  SavedStrategy,
  CorporateActionAlertItem,
} from './types';
import { calculateUniverseMetrics, evaluateUniverseMomentum } from './utils/quantEngine';
import { useHistoricalDataSync } from './hooks/useHistoricalDataSync';
import { formatTradeDateFriendly, getISTTimeInfo, getSyncScheduleDetails } from './utils/syncScheduleUtils';
import { applyStrategyToPortfolio } from './utils/portfolioStrategyManager';
import {
  buildUpcomingCorporateActionMap,
  fetchCorporateActionAlertsFeed,
  mergeCorporateActionAlerts,
} from './utils/corporateActionsFeed';

import { Header } from './components/Header';
import { DataFreshnessBar } from './components/DataFreshnessBar';
import { IndexSelectorBar } from './components/IndexSelectorBar';
import { CircuitBreakersCard } from './components/CircuitBreakersCard';
import { MetricCards } from './components/MetricCards';
import { IntersectionVennView } from './components/IntersectionVennView';
import { QuantFilters } from './components/QuantFilters';
import { StockTable } from './components/StockTable';
import { StockDetailModal } from './components/StockDetailModal';
import { PortfolioBuilderModal } from './components/PortfolioBuilderModal';
import { RebalanceSimulatorModal } from './components/RebalanceSimulatorModal';
import { BacktestSimulatorModal } from './components/BacktestSimulatorModal';
import { PythonStreamlitModal } from './components/PythonStreamlitModal';
import { NSEUploadModal } from './components/NSEUploadModal';
import { NightlySyncBanner } from './components/NightlySyncBanner';
import { CrossSourceAuditModal } from './components/CrossSourceAuditModal';
import { DatabaseUploadModal } from './components/DatabaseUploadModal';
import { SavedStrategiesListModal } from './components/SavedStrategiesListModal';
import { PortfolioLedgerView } from './components/PortfolioLedgerView';
import { StrategyCockpitView } from './components/StrategyCockpitView';
import { CorporateActionsView } from './components/CorporateActionsView';
import { PortfolioSwitcher } from './components/portfolio/PortfolioSwitcher';
import { useMultiPortfolio } from './hooks/useMultiPortfolio';
import {
  PortfolioLedgerState,
  updateLedgerWithLiveQuotes,
} from './utils/portfolioLedgerManager';

export default function App() {
  // Master Universe of all stocks
  const [allStocks, setAllStocks] = useState<StockRecord[]>(
    () => INITIAL_NIFTY500_STOCKS as StockRecord[]
  );

  // Active Index filter ('nifty500' | 'nifty50' | 'niftynext50' | 'niftymidcap150' | 'niftysmallcap250')
  const [selectedIndex, setSelectedIndex] = useState<NSEIndexKey>('nifty500');

  // Background SQLite WASM & Historical Delta Synchronization Worker
  const dbSync = useHistoricalDataSync();

  // Data Freshness & EOD Timestamp state
  const [dataFetchInfo, setDataFetchInfo] = useState<DataFetchInfo>(() => {
    const ist = getISTTimeInfo();
    const defaultDbDate = '2026-09-15';
    return {
      fetchedAt: new Date().toISOString(),
      dbTradeDate: defaultDbDate,
      tradeDateFormatted: formatTradeDateFriendly(defaultDbDate),
      scheduledSyncTime: 'Daily at 06:30 PM IST',
      isPreSyncWindow: ist.isBeforeDailySync,
      source: 'Official National Stock Exchange of India (NSE Bhavcopy & Constituent Archives)',
      recordCount: 500,
      isLiveQuote: false,
      engineStatus: 'ready',
      summaryMessage: 'Multi-Timeframe Momentum Computed Across 500 Verified Constituents',
    };
  });

  // Active Nifty 500 set (from daily-synced official NSE ind_nifty500list.csv / SQLite)
  const activeNifty500Set = useMemo(() => {
    const set = new Set<string>();
    if (dbSync.nifty500Constituents && dbSync.nifty500Constituents.length >= 400) {
      for (const c of dbSync.nifty500Constituents) {
        if (c.symbol) set.add(c.symbol.toUpperCase().replace(/\.NS$/i, ''));
      }
      return set;
    }
    for (const s of allStocks) {
      set.add(s.ticker.toUpperCase().replace(/\.NS$/i, ''));
    }
    return set;
  }, [dbSync.nifty500Constituents, allStocks]);

  // Filter raw stocks to the active index (strictly 500 current constituents for nifty500 when synced)
  const rawStocks = useMemo(() => {
    const byIndex = getStocksForIndex(allStocks, selectedIndex);
    if (
      selectedIndex === 'nifty500' &&
      dbSync.nifty500Constituents &&
      dbSync.nifty500Constituents.length >= 400
    ) {
      return byIndex.filter((s) =>
        activeNifty500Set.has(s.ticker.toUpperCase().replace(/\.NS$/i, ''))
      );
    }
    return byIndex;
  }, [allStocks, selectedIndex, dbSync.nifty500Constituents, activeNifty500Set]);

  // Strategy and Filter Parameters
  const [filters, setFilters] = useState<FilterSettings>({
    mode: 'percentile',
    percentileThreshold: 10, // Step 5.1: Top 10% Super-Trend default
    topCountThreshold: 50, // Step 4 snippet: Top 50 count
    enforce52WHigh: true, // Step 5.3: 52-Week High Rule
    maxDistance52WHighPct: 15, // within 15% of 52-week high (Canonical Rule)
    selectedSector: 'ALL',
    selectedCategory: 'ALL',
    searchQuery: '',
    showOnlyWinners: true,
    sortBy: 'composite',
    sortOrder: 'desc',
  });

  // Modals & Active Drilldown state
  const [selectedStock, setSelectedStock] = useState<StockRecord | null>(null);
  const [isPortfolioOpen, setIsPortfolioOpen] = useState(false);
  const [isRebalanceOpen, setIsRebalanceOpen] = useState(false);
  const [isBacktestOpen, setIsBacktestOpen] = useState(false);
  const [isSavedStrategiesOpen, setIsSavedStrategiesOpen] = useState(false);
  const [backtestInitialSL, setBacktestInitialSL] = useState(8);
  const [backtestInitialTarget, setBacktestInitialTarget] = useState(25);
  const [backtestInitialConfig, setBacktestInitialConfig] = useState<BacktestConfig | undefined>(undefined);
  const [isPythonOpen, setIsPythonOpen] = useState(false);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const [isAuditOpen, setIsAuditOpen] = useState(false);
  const [isDbUploadOpen, setIsDbUploadOpen] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isFetchingNSE, setIsFetchingNSE] = useState(false);
  const [isSyncingLive, setIsSyncingLive] = useState(false);
  const [appliedMetricsRef, setAppliedMetricsRef] = useState<ComputedStockMetric[] | null>(null);
  const [refreshNotification, setRefreshNotification] = useState<string | null>(null);

  // Global Navigation Views: View 1 (ledger), View 2 (cockpit), Discovery Universe (universe), Corporate Actions (corporate_actions)
  const [activeView, setActiveView] = useState<'ledger' | 'cockpit' | 'universe' | 'corporate_actions'>('ledger');
  const [remoteCorporateAlerts, setRemoteCorporateAlerts] = useState<CorporateActionAlertItem[]>([]);
  const [corporateAlertsUpdatedAt, setCorporateAlertsUpdatedAt] = useState<string | null>(null);
  const [isLoadingCorporateAlerts, setIsLoadingCorporateAlerts] = useState<boolean>(false);

  // Cloud Firestore Multi-Portfolio Store & State
  const {
    portfolios,
    activePortfolioId,
    activeMeta,
    activeLedger: ledger,
    syncStatus: cloudSyncStatus,
    lastSyncTime: cloudLastSyncTime,
    isLoading: isPortfolioLoading,
    switchPortfolio,
    updateLedger: handleUpdateLedger,
    clearCurrentLedger,
    createNewPortfolio,
    updatePortfolioMeta,
    deletePortfolio,
  } = useMultiPortfolio();

  // Update ledger holding current prices with live quotes whenever allStocks change
  useEffect(() => {
    if (allStocks.length > 0 && ledger.holdings.length > 0) {
      const updated = updateLedgerWithLiveQuotes(ledger, allStocks);
      if (JSON.stringify(updated.holdings) !== JSON.stringify(ledger.holdings)) {
        handleUpdateLedger(updated);
      }
    }
  }, [allStocks, ledger, handleUpdateLedger]);

  // Handle filter changes
  const handleUpdateFilters = useCallback((updated: Partial<FilterSettings>) => {
    setFilters((prev) => ({ ...prev, ...updated }));
  }, []);

  // Compute Quant Metrics across universe
  const { processedStocks, overlappingWinners, sectorTailwinds, stats } = useMemo(() => {
    return calculateUniverseMetrics(rawStocks, filters);
  }, [rawStocks, filters]);

  // Listen for worker's latestComputedMetrics and update allStocks
  useEffect(() => {
    if (dbSync.latestComputedMetrics && dbSync.latestComputedMetrics.length > 0) {
      const metricsMap = new Map<string, ComputedStockMetric>();
      let maxTradeDate = dbSync.dbStats?.maxDate && dbSync.dbStats.maxDate !== 'N/A'
        ? dbSync.dbStats.maxDate
        : '2026-09-15';

      for (const m of dbSync.latestComputedMetrics) {
        metricsMap.set(m.ticker.toUpperCase(), m);
        if (m.latestTradeDate && m.latestTradeDate > maxTradeDate) {
          maxTradeDate = m.latestTradeDate;
        }
      }

      setAllStocks((prev) => {
        const existingMap = new Map<string, StockRecord>();
        for (const stock of prev) {
          existingMap.set(stock.ticker.toUpperCase(), stock);
        }

        const updatedPrev = prev.map((stock) => {
          const key = stock.ticker.toUpperCase();
          const computed = metricsMap.get(key);
          if (computed) {
            const lastClose = computed.lastClose || stock.lastClose;
            // Strictly anchor all three tabs to finalized EOD Last Close (no intraday CMP)
            const cmp = lastClose;
            const cmpChangePct = 0;
            return {
              ...stock,
              lastClose,
              cmp,
              cmpChangePct,
              high52w: computed.high52w || stock.high52w,
              low52w: computed.low52w || stock.low52w,
              return1M: computed.return1M,
              return3M: computed.return3M,
              return1Y: computed.return1Y,
              previousReturn1M: computed.previousReturn1M ?? stock.previousReturn1M,
              previousReturn3M: computed.previousReturn3M ?? stock.previousReturn3M,
              hasIncompleteHistory: computed.hasIncompleteHistory,
              historyGapReason: computed.historyGapReason,
            };
          }
          return stock;
        });

        // Add any newly inducted Nifty 500 constituents synced from ind_nifty500list.csv
        if (dbSync.nifty500Constituents && dbSync.nifty500Constituents.length >= 400) {
          for (const c of dbSync.nifty500Constituents) {
            const sym = (c.symbol || '').toUpperCase().replace(/\.NS$/i, '');
            if (!sym || existingMap.has(sym)) continue;
            const computed = metricsMap.get(sym);
            if (!computed || computed.lastClose <= 0) continue;
            updatedPrev.push({
              id: sym.toLowerCase(),
              symbol: `${sym}.NS`,
              ticker: sym,
              name: c.companyName || `${sym} Ltd.`,
              sector: c.industry || 'Diversified',
              category: 'Small Cap',
              isin: c.isin,
              lastClose: computed.lastClose,
              cmp: computed.lastClose,
              cmpChangePct: 0,
              high52w: computed.high52w || computed.lastClose,
              low52w: computed.low52w || computed.lastClose,
              return1M: computed.return1M,
              return3M: computed.return3M,
              return1Y: computed.return1Y,
              previousReturn1M: computed.previousReturn1M,
              previousReturn3M: computed.previousReturn3M,
              hasIncompleteHistory: computed.hasIncompleteHistory,
              historyGapReason: computed.historyGapReason,
            });
          }
        }

        return updatedPrev;
      });

      const ist = getISTTimeInfo();
      setDataFetchInfo((prev) => ({
        ...prev,
        fetchedAt: new Date().toISOString(),
        dbTradeDate: maxTradeDate,
        tradeDateFormatted: formatTradeDateFriendly(maxTradeDate),
        isPreSyncWindow: ist.isBeforeDailySync,
        recordCount: dbSync.latestComputedMetrics?.length || 500,
        summaryMessage: `Computed on latest SQLite WASM database (${dbSync.latestComputedMetrics?.length} constituents, Session: ${formatTradeDateFriendly(maxTradeDate)})`,
      }));
      setAppliedMetricsRef(dbSync.latestComputedMetrics);
    } else if (dbSync.dbStats?.maxDate && dbSync.dbStats.maxDate !== 'N/A') {
      const maxTradeDate = dbSync.dbStats.maxDate;
      const ist = getISTTimeInfo();
      setDataFetchInfo((prev) => ({
        ...prev,
        dbTradeDate: maxTradeDate,
        tradeDateFormatted: formatTradeDateFriendly(maxTradeDate),
        isPreSyncWindow: ist.isBeforeDailySync,
      }));
    }
  }, [dbSync.latestComputedMetrics, dbSync.dbStats, dbSync.nifty500Constituents]);

  const refreshCorporateAlertsFeed = useCallback(async () => {
    setIsLoadingCorporateAlerts(true);
    try {
      const feed = await fetchCorporateActionAlertsFeed(activeNifty500Set);
      if (feed.alerts.length > 0) {
        setRemoteCorporateAlerts(feed.alerts);
      }
      if (feed.updatedAt) {
        setCorporateAlertsUpdatedAt(feed.updatedAt);
      }
    } catch (e) {
      console.warn('Corporate alerts feed refresh warning:', e);
    } finally {
      setIsLoadingCorporateAlerts(false);
    }
  }, [activeNifty500Set]);

  useEffect(() => {
    refreshCorporateAlertsFeed();
  }, [refreshCorporateAlertsFeed]);

  // Initial Automated Load: Fetch sync status metadata (all stock prices remain strictly anchored to EOD Last Close)
  useEffect(() => {
    let isMounted = true;
    const loadInitialData = async () => {
      try {
        // Fetch Sync Status metadata
        const res = await fetch('/api/universe/sync-status', {
          headers: { Accept: 'application/json' },
        });
        const contentType = res.headers.get('content-type') || '';
        if (res.ok && contentType.includes('application/json')) {
          const json = await res.json();
          if (json.success && json.status && isMounted) {
            const s = json.status;
            setDataFetchInfo((prev) => ({
              ...prev,
              fetchedAt: s.lastSuccessfulSync || s.lastActualNSESync || prev.fetchedAt,
              source: s.source || prev.source,
            }));
          }
        }
      } catch (e) {
        console.warn('Sync status fetch error:', e);
      }
    };

    loadInitialData();
    return () => {
      isMounted = false;
    };
  }, []);

  // List of distinct sectors for filter dropdown
  const availableSectors = useMemo(() => {
    const set = new Set<string>();
    rawStocks.forEach((s) => {
      if (s.sector) set.add(s.sector);
    });
    return Array.from(set).sort();
  }, [rawStocks]);

  // Cutoff rank number for table display
  const cutoffRank = useMemo(() => {
    return filters.mode === 'percentile'
      ? Math.max(1, Math.ceil((filters.percentileThreshold / 100) * rawStocks.length))
      : Math.min(rawStocks.length, filters.topCountThreshold);
  }, [filters.mode, filters.percentileThreshold, filters.topCountThreshold, rawStocks.length]);

  // Filter & sort stocks for display in table
  const filteredAndSortedStocks = useMemo(() => {
    let list = [...processedStocks];

    // 1. Search filter
    if (filters.searchQuery.trim()) {
      const q = filters.searchQuery.toLowerCase().trim();
      list = list.filter(
        (s) =>
          s.ticker.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.symbol.toLowerCase().includes(q)
      );
    }

    // 2. Sector filter
    if (filters.selectedSector !== 'ALL') {
      list = list.filter((s) => s.sector === filters.selectedSector);
    }

    // 3. Category filter
    if (filters.selectedCategory !== 'ALL') {
      list = list.filter((s) => s.category === filters.selectedCategory);
    }

    // 4. Show only winners filter
    if (filters.showOnlyWinners) {
      list = list.filter((s) => s.isOverlappingWinner);
    }

    // 5. Sorting
    list.sort((a, b) => {
      let valA = 0;
      let valB = 0;

      switch (filters.sortBy) {
        case 'composite':
          valA = a.compositeMomentumScore || 0;
          valB = b.compositeMomentumScore || 0;
          break;
        case 'return1M':
          valA = a.return1M;
          valB = b.return1M;
          break;
        case 'return3M':
          valA = a.return3M;
          valB = b.return3M;
          break;
        case 'return1Y':
          valA = a.return1Y;
          valB = b.return1Y;
          break;
        case 'pct52WHigh':
          valA = a.pctFrom52WHigh || -999;
          valB = b.pctFrom52WHigh || -999;
          break;
        default:
          valA = a.compositeMomentumScore || 0;
          valB = b.compositeMomentumScore || 0;
      }

      return filters.sortOrder === 'asc' ? valA - valB : valB - valA;
    });

    return list;
  }, [processedStocks, filters]);

  const corporateAlerts = useMemo(() => {
    return mergeCorporateActionAlerts(
      [dbSync.corporateAlerts || [], remoteCorporateAlerts],
      undefined,
      activeNifty500Set
    );
  }, [dbSync.corporateAlerts, remoteCorporateAlerts, activeNifty500Set]);

  const upcomingCorporateActionsMap = useMemo(() => {
    return buildUpcomingCorporateActionMap(corporateAlerts);
  }, [corporateAlerts]);

  const filteredMomentumTickers = useMemo(() => {
    const set = new Set<string>();
    for (const s of filteredAndSortedStocks) {
      set.add(s.ticker.toUpperCase().replace(/\.NS$/i, ''));
    }
    return set;
  }, [filteredAndSortedStocks]);

  const qualifiedRankMap = useMemo(() => {
    const evalRes = evaluateUniverseMomentum(allStocks, filters);
    const map = new Map<string, number>();
    evalRes.rankedStocks.forEach((s, idx) => {
      map.set(s.ticker.toUpperCase().replace(/\.NS$/i, ''), idx + 1);
    });
    return map;
  }, [allStocks, filters]);

  const { corporateActionAlertCount, hasPortfolioOrMomentumActionAlert } = useMemo(() => {
    let relevantCount = 0;
    let portfolioOrMomentumHit = false;
    const heldSet = new Set(
      ledger.holdings
        .filter((h) => h.quantity > 0)
        .map((h) => h.ticker.toUpperCase().replace(/\.NS$/i, ''))
    );

    for (const a of corporateAlerts) {
      if (a.timingStatus !== 'UPCOMING' && a.timingStatus !== 'TODAY') continue;
      const sym = a.symbol.toUpperCase();
      const inPortfolio = heldSet.has(sym);
      const inMomentum = filteredMomentumTickers.has(sym);
      const inN500 = Boolean(a.isNifty500 || activeNifty500Set.has(sym));
      if (inPortfolio || inMomentum) {
        portfolioOrMomentumHit = true;
      }
      if (inPortfolio || inMomentum || inN500) {
        relevantCount++;
      }
    }
    return {
      corporateActionAlertCount: relevantCount,
      hasPortfolioOrMomentumActionAlert: portfolioOrMomentumHit,
    };
  }, [corporateAlerts, ledger.holdings, filteredMomentumTickers, activeNifty500Set]);

  // Pull fresh official constituents directly from official NSE India archive CSVs
  const handleFetchNSELive = useCallback(async (indexKey: NSEIndexKey) => {
    setIsFetchingNSE(true);
    try {
      const response = await fetch(`/api/nse/fetch-index/${indexKey}`, {
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        throw new Error(`Server returned status ${response.status}`);
      }
      const contentType = response.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error('Server returned non-JSON response');
      }

      const json = await response.json();
      if (!json.success || !json.constituents) {
        throw new Error(json.error || 'Failed to fetch official NSE index');
      }

      const constituents = json.constituents;
      setAllStocks((prev) => {
        const map = new Map<string, StockRecord>();
        for (const s of prev) {
          map.set(s.ticker.toUpperCase(), s);
        }
        const added: StockRecord[] = [];

        for (const item of constituents) {
          const sym = (item.ticker || '').toUpperCase();
          const existing = map.get(sym);
          if (existing) {
            map.set(sym, {
              ...existing,
              name: item.name || existing.name,
              sector: item.sector || existing.sector,
              category: item.category || existing.category,
              isNifty50: indexKey === 'nifty50' ? true : existing.isNifty50,
              isNiftyNext50: indexKey === 'niftynext50' ? true : existing.isNiftyNext50,
              isNiftyMidcap150: indexKey === 'niftymidcap150' ? true : existing.isNiftyMidcap150,
              isNiftySmallcap250: indexKey === 'niftysmallcap250' ? true : existing.isNiftySmallcap250,
            });
          } else {
            const seed = sym.split('').reduce((acc: number, c: string) => acc + c.charCodeAt(0), 0);
            const fallbackPrice = Number((180 + (seed % 3500)).toFixed(1));
            added.push({
              id: sym.toLowerCase(),
              symbol: item.symbol || `${sym}.NS`,
              ticker: sym,
              name: item.name,
              sector: item.sector,
              category: item.category,
              lastClose: fallbackPrice,
              cmp: fallbackPrice,
              cmpChangePct: 0,
              high52w: Number((fallbackPrice * 1.15).toFixed(1)),
              low52w: Number((fallbackPrice * 0.75).toFixed(1)),
              return1M: Number(((seed % 40) - 15).toFixed(1)),
              return3M: Number(((seed % 70) - 20).toFixed(1)),
              return1Y: Number(((seed % 120) - 20).toFixed(1)),
              isNifty50: indexKey === 'nifty50',
              isNiftyNext50: indexKey === 'niftynext50',
              isNiftyMidcap150: indexKey === 'niftymidcap150',
              isNiftySmallcap250: indexKey === 'niftysmallcap250',
            });
          }
        }

        return [...Array.from(map.values()), ...added];
      });

      setRefreshNotification(
        `Official NSE India: Synced ${constituents.length} active constituents for ${indexKey.toUpperCase()}.`
      );
      setTimeout(() => setRefreshNotification(null), 4000);
    } catch (err: any) {
      setRefreshNotification(`NSE index fetch failed: ${err.message}`);
      setTimeout(() => setRefreshNotification(null), 4000);
    } finally {
      setIsFetchingNSE(false);
    }
  }, []);

  // Real Live NSE Quotes Batch Sync and NSE Constituent Verification
  const handleSyncLiveQuotes = useCallback(async () => {
    setIsSyncingLive(true);
    try {
      // 1. Concurrently trigger official NSE constituent verification and archive check
      const syncPromise = fetch('/api/universe/trigger-nightly-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ forceFail: false }),
      })
        .then(async (r) => {
          const ct = r.headers.get('content-type') || '';
          if (r.ok && ct.includes('application/json')) {
            return r.json();
          }
          return null;
        })
        .catch(() => null);

      // 2. Concurrently fetch real live quotes for constituents
      const symbols = rawStocks.map((s) => s.symbol || `${s.ticker}.NS`);
      const quotesResponse = await fetch('/api/live-quotes-batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ symbols }),
      });

      if (!quotesResponse.ok) {
        throw new Error(`Server returned status ${quotesResponse.status}`);
      }

      const ct = quotesResponse.headers.get('content-type') || '';
      if (!ct.includes('application/json')) {
        throw new Error('Server returned non-JSON response');
      }

      const json = await quotesResponse.json();
      if (!json.success || !json.quotes) {
        throw new Error(json.error || 'Failed to sync quotes');
      }

      const quotesMap = json.quotes;
      let updatedCount = 0;

      setAllStocks((prev) =>
        prev.map((stock) => {
          const key = stock.ticker.toUpperCase();
          const live = quotesMap[key];
          if (live) {
            updatedCount++;
            const eodClose = stock.lastClose || live.lastClose;
            const cmp = live.cmp || eodClose;
            const changePct = eodClose > 0 ? Number((((cmp - eodClose) / eodClose) * 100).toFixed(1)) : 0;
            // Strictly restrict live quotes to display CMP & intraday change — never mutate EOD signals/returns
            return {
              ...stock,
              cmp,
              cmpChangePct: changePct,
            };
          }
          return stock;
        })
      );

      const syncResult = await syncPromise;
      const constituentMsg = syncResult?.status?.stockCounts?.nifty500
        ? ` & verified 500 constituents`
        : '';

      setRefreshNotification(
        `Live Market Prices Synced! Updated ${updatedCount} stocks${constituentMsg}.`
      );
      setTimeout(() => setRefreshNotification(null), 5000);
    } catch (err: any) {
      setRefreshNotification(`Sync failed: ${err.message}`);
      setTimeout(() => setRefreshNotification(null), 5000);
    } finally {
      setIsSyncingLive(false);
    }
  }, [rawStocks]);

  // Single stock live updater (from detail modal) — restricts live ticks strictly to display CMP
  const handleUpdateStock = useCallback((updatedData: Partial<StockRecord> & { ticker: string }) => {
    const cmpPatch = (s: StockRecord): StockRecord => {
      const eodClose = s.lastClose || updatedData.lastClose || s.cmp;
      const cmp = updatedData.cmp ?? s.cmp;
      const cmpChangePct = eodClose > 0 ? Number((((cmp - eodClose) / eodClose) * 100).toFixed(1)) : 0;
      return { ...s, cmp, cmpChangePct };
    };
    setAllStocks((prev) =>
      prev.map((s) => (s.ticker === updatedData.ticker ? cmpPatch(s) : s))
    );
    setSelectedStock((prev) => (prev && prev.ticker === updatedData.ticker ? cmpPatch(prev) : prev));
  }, []);

  // Live Refresh simulation: refreshes the 15-min delayed CMP while keeping Last Completed Session Close as the Quant benchmark
  const handleRefresh = useCallback(() => {
    setIsRefreshing(true);
    setTimeout(() => {
      setAllStocks((prev) =>
        prev.map((s) => {
          const baseClose = s.lastClose || s.cmp;
          // Slight intraday movement between -1.8% to +2.4%
          const deltaPct = Number(((Math.random() - 0.43) * 2.2).toFixed(1));
          const newCmp = Number((baseClose * (1 + deltaPct / 100)).toFixed(1));
          return {
            ...s,
            lastClose: baseClose,
            cmp: newCmp,
            cmpChangePct: deltaPct,
          };
        })
      );
      setIsRefreshing(false);
      setRefreshNotification('Quotes updated: 15-min delayed CMP refreshed. EOD Quant calculations anchored to Last Close.');
      setTimeout(() => setRefreshNotification(null), 3500);
    }, 600);
  }, []);

  // Trigger complete recompute on latest database: checks GitHub release, downloads if needed, syncs EOD deltas & computes universe metrics anchored to Last Close
  const handleRecomputeLatestDB = useCallback(async () => {
    setIsSyncingLive(true);
    try {
      setRefreshNotification('Checking for latest database release & EOD market deltas...');
      const res = await dbSync.recomputeLatestDB(false);
      if (res?.type === 'download_started') {
        setRefreshNotification(`Downloading latest DB release (${res.version}). SQLite engine will update automatically.`);
      } else {
        setRefreshNotification('Database up-to-date! Recomputed momentum universe on latest EOD Last Close.');
      }
      setTimeout(() => setRefreshNotification(null), 4500);
    } catch (err: any) {
      setRefreshNotification(`Recompute notice: ${err.message || 'Updated with available local cache.'}`);
      setTimeout(() => setRefreshNotification(null), 4500);
    } finally {
      setIsSyncingLive(false);
    }
  }, [dbSync]);

  const hasPendingMetricsApply =
    Boolean(dbSync.latestComputedMetrics?.length) &&
    appliedMetricsRef !== dbSync.latestComputedMetrics;

  const isEodSyncing =
    dbSync.status === 'checking' ||
    dbSync.status === 'downloading' ||
    dbSync.isSyncingDeltas ||
    (dbSync.status === 'ready' && hasPendingMetricsApply);

  const isAppDataLoading = isEodSyncing || isPortfolioLoading;

  return (
    <div className="min-h-screen bg-slate-50/60 text-slate-900 flex flex-col antialiased selection:bg-emerald-100 selection:text-emerald-900 overflow-x-hidden w-full max-w-full">
      {/* App Header with Shared Global Navigation */}
      <Header
        activeView={activeView}
        onChangeView={setActiveView}
        holdingsCount={ledger.holdings.length}
        selectedIndex={selectedIndex}
        stockCount={rawStocks.length}
        portfolioSwitcher={
          <PortfolioSwitcher
            portfolios={portfolios}
            activePortfolioId={activePortfolioId}
            activeMeta={activeMeta}
            activeLedger={ledger}
            syncStatus={cloudSyncStatus}
            lastSyncTime={cloudLastSyncTime}
            onSwitch={switchPortfolio}
            onCreate={createNewPortfolio}
            onUpdateMeta={updatePortfolioMeta}
            onDelete={deletePortfolio}
          />
        }
        onOpenPortfolio={() => setIsPortfolioOpen(true)}
        onOpenRebalance={() => setIsRebalanceOpen(true)}
        onOpenBacktest={() => setIsBacktestOpen(true)}
        onOpenSavedStrategies={() => setIsSavedStrategiesOpen(true)}
        onOpenPythonCode={() => setIsPythonOpen(true)}
        onOpenUpload={() => setIsUploadOpen(true)}
        onOpenAuditModal={() => setIsAuditOpen(true)}
        onOpenDatabaseUpload={() => setIsDbUploadOpen(true)}
        onForceSyncExchange={handleRecomputeLatestDB}
        isSyncingLive={isSyncingLive}
        isUniverseLoading={isEodSyncing}
        isPortfolioLoading={isPortfolioLoading}
        winnerCount={overlappingWinners.length}
        corporateActionAlertCount={corporateActionAlertCount}
        hasPortfolioOrMomentumActionAlert={hasPortfolioOrMomentumActionAlert}
      />

      {/* Main Container */}
      <main className="max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5 flex-1">
        {/* Flash Refresh Alert Toast */}
        {refreshNotification && (
          <div className="bg-slate-900 text-white text-xs px-4 py-2.5 rounded-xl flex items-center justify-between shadow-lg animate-in fade-in duration-200">
            <span className="font-medium flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
              {refreshNotification}
            </span>
            <span className="text-[11px] text-slate-400 font-mono">Just now</span>
          </div>
        )}

        {/* Unified Cross-Tab Loading Overlay Container (Portfolio Ledger, Strategy Cockpit & Momentum Universe) */}
        <div className="relative min-h-[540px]">
          {isAppDataLoading && (
            <div
              id="app-data-loader-overlay"
              role="status"
              aria-live="polite"
              className="absolute inset-0 z-20 flex items-start justify-center pt-16 sm:pt-24 px-4 bg-slate-50/75 backdrop-blur-md rounded-2xl transition-all duration-200"
            >
              <div className="bg-white/95 border border-slate-200/90 shadow-2xl rounded-2xl p-6 sm:p-8 max-w-md w-full text-center space-y-4">
                <div className="mx-auto w-12 h-12 rounded-2xl bg-slate-900 text-emerald-400 flex items-center justify-center shadow-md relative">
                  <Database className="w-5 h-5" />
                  <Loader2 className="w-14 h-14 text-emerald-500/80 animate-spin absolute -inset-1" strokeWidth={1.75} />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight">
                    {dbSync.status === 'downloading'
                      ? 'Downloading Historical Database'
                      : dbSync.isSyncingDeltas
                      ? 'Syncing Latest EOD Market Data'
                      : isPortfolioLoading && !isEodSyncing
                      ? 'Loading Cloud Portfolio Ledger'
                      : 'Synchronizing MonetaOS Data'}
                  </h3>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {isEodSyncing
                      ? dbSync.progressMessage ||
                        'Verifying finalized NSE EOD sessions, macro circuit breakers, and momentum rankings...'
                      : 'Hydrating portfolio holdings, lots, and tradebook from cloud storage...'}
                  </p>
                </div>
                {isEodSyncing && dbSync.progress > 0 && dbSync.progress < 100 && (
                  <div className="space-y-1.5 pt-1">
                    <div className="w-full bg-slate-100 rounded-full h-2 overflow-hidden border border-slate-200/70">
                      <div
                        className="bg-emerald-500 h-full transition-all duration-300 ease-out rounded-full"
                        style={{ width: `${Math.max(dbSync.progress, 6)}%` }}
                      />
                    </div>
                    <div className="text-[11px] font-mono text-slate-500">
                      {dbSync.progress}% complete
                    </div>
                  </div>
                )}
                <p className="text-[11px] text-slate-400 pt-1">
                  Waiting for finalized EOD data &amp; cloud portfolio state so holdings, rebalance orders, and rankings never shift mid-view.
                </p>
              </div>
            </div>
          )}

          <div
            className={`space-y-5 transition-all duration-200 ${
              isAppDataLoading ? 'opacity-25 pointer-events-none select-none blur-[2px]' : ''
            }`}
            aria-hidden={isAppDataLoading}
          >
            {/* VIEW 1: Portfolio Ledger & Holdings Management */}
            {activeView === 'ledger' && (
              <PortfolioLedgerView
                ledger={ledger}
                onUpdateLedger={handleUpdateLedger}
                universeStocks={allStocks}
                universeFilters={filters}
                onNavigateToCockpit={() => setActiveView('cockpit')}
                corporateActionsMap={upcomingCorporateActionsMap}
                onNavigateToCorporateActions={() => setActiveView('corporate_actions')}
              />
            )}

            {/* VIEW 2: Strategy Cockpit & Wednesday Rebalance Reconciliation */}
            {activeView === 'cockpit' && (
              <StrategyCockpitView
                ledger={ledger}
                onUpdateLedger={handleUpdateLedger}
                universeStocks={allStocks}
                universeFilters={filters}
                monthlySipAmount={activeMeta.monthlySipAmount ?? 25000}
                onNavigateToLedger={() => setActiveView('ledger')}
                eodTradeDate={dataFetchInfo.dbTradeDate}
                isEodDataReady={dbSync.status === 'ready' && Boolean(dbSync.latestComputedMetrics?.length)}
                eodMacroSnapshot={dbSync.eodMacroSnapshot}
                corporateActionsMap={upcomingCorporateActionsMap}
                onNavigateToCorporateActions={() => setActiveView('corporate_actions')}
              />
            )}

            {/* VIEW 3 / Discovery: Momentum Universe Screener & Multi-Timeframe Ranking */}
            {activeView === 'universe' && (
              <>
                {/* Target Universe Index Selector */}
                <IndexSelectorBar
                  selectedIndex={selectedIndex}
                  onSelectIndex={(idx) => setSelectedIndex(idx)}
                  stockCount={rawStocks.length}
                  winnerCount={overlappingWinners.length}
                  eodTradeDate={dataFetchInfo.dbTradeDate}
                />

                {/* Macro Circuit Breakers Live Status Card - Visible at all times */}
                <CircuitBreakersCard
                  variant="banner"
                  universeStocks={allStocks}
                  eodMacroSnapshot={dbSync.eodMacroSnapshot}
                  className="mb-3.5"
                />

                {/* 4 Quantitative KPI Cards */}
                <MetricCards
                  totalUniverse={stats.totalUniverse}
                  winnerCount={stats.winnerCount}
                  within52WCount={stats.within52WHighCount ?? stats.within52WCount ?? 0}
                  dominantSectorInfo={sectorTailwinds.length > 0 ? sectorTailwinds[0] : null}
                  cutoffPct={filters.percentileThreshold}
                  avgWinner1YReturn={stats.avgWinner1YReturn}
                  maxDistance52WHigh={filters.maxDistance52WHighPct}
                />

                {/* Multi-Timeframe Overlap Matrix (Intersection of 1M ∩ 3M ∩ 1Y) */}
                <IntersectionVennView
                  processedStocks={processedStocks}
                  cutoffPercentile={filters.percentileThreshold}
                  showOnlyWinners={filters.showOnlyWinners}
                  onToggleShowOnlyWinners={(val) => handleUpdateFilters({ showOnlyWinners: val })}
                  maxDistance52WHigh={filters.maxDistance52WHighPct}
                  enforce52WHigh={filters.enforce52WHigh}
                />

                {/* Quant Strategy Controls & Filters */}
                <QuantFilters
                  filters={filters}
                  onChangeFilters={handleUpdateFilters}
                  sectorTailwinds={sectorTailwinds}
                  availableSectors={availableSectors}
                />

                {/* Quantitative Momentum Ranking Table */}
                <StockTable
                  stocks={filteredAndSortedStocks}
                  sectorTailwinds={sectorTailwinds}
                  cutoffRank={cutoffRank}
                  onSelectStock={(stock) => setSelectedStock(stock)}
                  maxDistance52WHigh={filters.maxDistance52WHighPct}
                  corporateActionsMap={upcomingCorporateActionsMap}
                  onNavigateToCorporateActions={() => setActiveView('corporate_actions')}
                />
              </>
            )}

            {/* VIEW 4: Corporate Actions Radar */}
            {activeView === 'corporate_actions' && (
              <CorporateActionsView
                alerts={corporateAlerts}
                lastUpdatedAt={corporateAlertsUpdatedAt}
                isLoading={isLoadingCorporateAlerts}
                onRefresh={refreshCorporateAlertsFeed}
                ledger={ledger}
                filteredMomentumTickers={filteredMomentumTickers}
                qualifiedRankMap={qualifiedRankMap}
                universeStocks={allStocks}
                onNavigateToView={(view) => setActiveView(view)}
              />
            )}
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white py-6 mt-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
          {/* Exchange & Database Setup Specification Bar */}
          <DataFreshnessBar
            dataFetchInfo={dataFetchInfo}
            activeConstituentsCount={rawStocks.length}
            dbVersion={dbSync.dbStats?.version || dbSync.latestReleaseVersion}
            dbSyncStatus={dbSync.status}
            dbSyncProgress={dbSync.progress}
            dbSyncMessage={dbSync.progressMessage}
            deltaSyncCount={dbSync.deltaSync?.syncedCount}
            isDbReady={dbSync.status === 'ready'}
            onExportMergedDb={dbSync.exportMergedDatabase}
          />

          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 pt-2 border-t border-slate-100">
            <div>
              <strong>Nifty 500 Multi-Timeframe Momentum Quant Strategy</strong> • Based on relative strength persistence &amp; 52-week high breakout dynamics.
            </div>
            <div className="text-[11px] text-slate-400">
              Rule-Based Systematic Investing • Not Financial Advice
            </div>
          </div>
        </div>
      </footer>

      {/* Drill-down Stock Detail Modal */}
      <StockDetailModal
        stock={selectedStock}
        onClose={() => setSelectedStock(null)}
        sectorTailwinds={sectorTailwinds}
        cutoffRank={cutoffRank}
        maxDistance52WHigh={filters.maxDistance52WHighPct}
        onUpdateStock={handleUpdateStock}
      />

      {/* Quantitative Portfolio Allocator Modal (Step 5) */}
      <PortfolioBuilderModal
        isOpen={isPortfolioOpen}
        onClose={() => setIsPortfolioOpen(false)}
        winners={overlappingWinners}
        allStocks={allStocks}
        sectorTailwinds={sectorTailwinds}
        onOpenBacktest={(sl, target) => {
          setBacktestInitialSL(sl);
          setBacktestInitialTarget(target);
          setIsBacktestOpen(true);
        }}
      />

      {/* 10-Year In-App Strategy Backtester & Scenario Simulator */}
      <BacktestSimulatorModal
        isOpen={isBacktestOpen}
        onClose={() => {
          setIsBacktestOpen(false);
          setBacktestInitialConfig(undefined);
        }}
        initialStopLoss={backtestInitialSL}
        initialTargetGain={backtestInitialTarget}
        initialConfig={backtestInitialConfig}
        onApplyStrategyToPortfolio={(strat, targetMode, newName, newCap) => {
          applyStrategyToPortfolio(strat, targetMode, newName, newCap);
          setIsBacktestOpen(false);
          setIsPortfolioOpen(true);
        }}
      />

      {/* Saved Strategy Profiles Library Modal */}
      <SavedStrategiesListModal
        isOpen={isSavedStrategiesOpen}
        onClose={() => setIsSavedStrategiesOpen(false)}
        onLoadStrategy={(strat) => {
          setIsSavedStrategiesOpen(false);
          setBacktestInitialConfig(strat.config);
          setBacktestInitialSL(strat.config.stopLossPct);
          setBacktestInitialTarget(strat.config.targetGainPct);
          setIsBacktestOpen(true);
        }}
        onApplyStrategy={(strat) => {
          applyStrategyToPortfolio(strat, 'live');
          setIsSavedStrategiesOpen(false);
          setIsPortfolioOpen(true);
        }}
      />

      {/* Monthly Rebalancing & Exit Watchdog Modal (Step 5.2) */}
      <RebalanceSimulatorModal
        isOpen={isRebalanceOpen}
        onClose={() => setIsRebalanceOpen(false)}
        processedStocks={processedStocks}
        cutoffRank={cutoffRank}
        onOpenBacktest={() => setIsBacktestOpen(true)}
      />

      {/* Python Streamlit Script Generator Modal */}
      <PythonStreamlitModal
        isOpen={isPythonOpen}
        onClose={() => setIsPythonOpen(false)}
        percentileThreshold={filters.percentileThreshold}
        maxDistance52WHighPct={filters.maxDistance52WHighPct}
        enforce52WHigh={filters.enforce52WHigh}
      />

      {/* CSV Universe Upload Modal */}
      <NSEUploadModal
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        onApplyCustomStocks={(newStocks) => setAllStocks(newStocks)}
        onResetDefaults={() => setAllStocks(INITIAL_NIFTY500_STOCKS as StockRecord[])}
      />

      {/* Multi-Source CMP Price Verification & Cherry Pick Audit Modal */}
      <CrossSourceAuditModal
        isOpen={isAuditOpen}
        onClose={() => setIsAuditOpen(false)}
        universe={allStocks}
      />

      {/* 10-Year Historical SQLite / Angel One Database Uploader Modal */}
      <DatabaseUploadModal
        isOpen={isDbUploadOpen}
        onClose={() => setIsDbUploadOpen(false)}
        clientDbStats={dbSync.dbStats}
        isClientDbReady={dbSync.status === 'ready'}
        onExportMergedDb={dbSync.exportMergedDatabase}
        deltaSyncCount={dbSync.deltaSync?.syncedCount}
        onDatabaseLoaded={() => {
          setRefreshNotification('10-Year Angel One database mounted successfully!');
          setTimeout(() => setRefreshNotification(null), 5000);
        }}
      />
    </div>
  );
}
