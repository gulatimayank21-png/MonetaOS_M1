import { useState, useEffect, useCallback } from 'react';
import {
  multiPortfolioStore,
  PortfolioMeta,
  CloudSyncStatus,
} from '../services/multiPortfolioStore';
import {
  PortfolioLedgerState,
  StagingRebalanceOrder,
  DEFAULT_INITIAL_LEDGER,
} from '../utils/portfolioLedgerManager';

export function useMultiPortfolio() {
  const [portfolios, setPortfolios] = useState<PortfolioMeta[]>([]);
  const [activePortfolioId, setActivePortfolioId] = useState<string>(() =>
    multiPortfolioStore.getActivePortfolioId()
  );
  const [activeLedger, setActiveLedger] = useState<PortfolioLedgerState>(DEFAULT_INITIAL_LEDGER);
  const [syncStatus, setSyncStatus] = useState<CloudSyncStatus>('syncing');
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Load portfolios list
  const refreshPortfoliosList = useCallback(async () => {
    try {
      const list = await multiPortfolioStore.listPortfolios();
      setPortfolios(list);
      return list;
    } catch (err) {
      console.error('Failed listing portfolios:', err);
      return [];
    }
  }, []);

  // Load active portfolio ledger
  const loadActivePortfolioLedger = useCallback(async (pId: string) => {
    setIsLoading(true);
    try {
      const ledgerData = await multiPortfolioStore.loadPortfolioLedger(pId);
      setActiveLedger(ledgerData);
    } catch (err) {
      console.error(`Failed loading ledger for portfolio ${pId}:`, err);
    } finally {
      setIsLoading(false);
    }
  }, []);

  // Initialize and register sync listeners
  useEffect(() => {
    const unsubSync = multiPortfolioStore.onSyncStatusChange((status, syncTime) => {
      setSyncStatus(status);
      setLastSyncTime(syncTime);
    });

    refreshPortfoliosList().then((list) => {
      const currentActive = multiPortfolioStore.getActivePortfolioId();
      const validActive = list.find((p) => p.id === currentActive) ? currentActive : list[0]?.id || currentActive;
      setActivePortfolioId(validActive);
      loadActivePortfolioLedger(validActive);
    });

    const handlePortfolioSwitch = (e: Event) => {
      const customEvent = e as CustomEvent<{ portfolioId: string }>;
      if (customEvent.detail?.portfolioId) {
        setActivePortfolioId(customEvent.detail.portfolioId);
        loadActivePortfolioLedger(customEvent.detail.portfolioId);
      }
    };

    window.addEventListener('moneta_portfolio_switched', handlePortfolioSwitch);

    return () => {
      unsubSync();
      window.removeEventListener('moneta_portfolio_switched', handlePortfolioSwitch);
    };
  }, [refreshPortfoliosList, loadActivePortfolioLedger]);

  // Switch active portfolio
  const switchPortfolio = useCallback(
    (newPortfolioId: string) => {
      if (newPortfolioId === activePortfolioId) return;
      multiPortfolioStore.setActivePortfolioId(newPortfolioId);
      setActivePortfolioId(newPortfolioId);
      loadActivePortfolioLedger(newPortfolioId);
    },
    [activePortfolioId, loadActivePortfolioLedger]
  );

  // Update active ledger with instant state update + cloud persist
  const updateLedger = useCallback(
    (newLedger: PortfolioLedgerState) => {
      setActiveLedger(newLedger);
      multiPortfolioStore.savePortfolioLedger(activePortfolioId, newLedger);
    },
    [activePortfolioId]
  );

  // Clear all transactions from current ledger (fresh clean slate)
  const clearCurrentLedger = useCallback(
    async (resetCashTo?: number) => {
      const clean = await multiPortfolioStore.clearPortfolioLedger(activePortfolioId, resetCashTo);
      setActiveLedger(clean);
      return clean;
    },
    [activePortfolioId]
  );

  // Create new portfolio
  const createNewPortfolio = useCallback(
    async (meta: Partial<PortfolioMeta>, initialLedger?: PortfolioLedgerState) => {
      const created = await multiPortfolioStore.createPortfolio(meta, initialLedger);
      await refreshPortfoliosList();
      switchPortfolio(created.id);
      return created;
    },
    [refreshPortfoliosList, switchPortfolio]
  );

  // Update portfolio metadata
  const updatePortfolioMeta = useCallback(
    async (id: string, updates: Partial<PortfolioMeta>) => {
      const updated = await multiPortfolioStore.updatePortfolioMeta(id, updates);
      await refreshPortfoliosList();
      return updated;
    },
    [refreshPortfoliosList]
  );

  // Delete portfolio
  const deletePortfolio = useCallback(
    async (id: string) => {
      await multiPortfolioStore.deletePortfolio(id);
      const remaining = await refreshPortfoliosList();
      const newActive = remaining[0]?.id || 'portfolio_primary';
      switchPortfolio(newActive);
    },
    [refreshPortfoliosList, switchPortfolio]
  );

  const currentMeta = portfolios.find((p) => p.id === activePortfolioId) || {
    id: activePortfolioId,
    name: 'Primary Momentum Portfolio',
    ownerName: 'Mayank Gulati',
    initialCapital: 0,
    monthlySipAmount: 25000,
    benchmark: 'NIFTY 500',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  return {
    portfolios,
    activePortfolioId,
    activeMeta: currentMeta,
    activeLedger,
    syncStatus,
    lastSyncTime,
    isLoading,
    switchPortfolio,
    updateLedger,
    clearCurrentLedger,
    createNewPortfolio,
    updatePortfolioMeta,
    deletePortfolio,
    refreshPortfoliosList,
  };
}
