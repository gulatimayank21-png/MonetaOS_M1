import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  onSnapshot,
} from 'firebase/firestore';
import { db, testFirestoreConnection, initAuthSession } from '../lib/firebase';
import {
  PortfolioLedgerState,
  StagingRebalanceOrder,
  DEFAULT_INITIAL_LEDGER,
  isDummyLedger,
} from '../utils/portfolioLedgerManager';

export interface PortfolioMeta {
  id: string;
  name: string;
  ownerName: string;
  initialCapital: number;
  monthlySipAmount: number;
  benchmark: string;
  createdAt: string;
  updatedAt: string;
  isDefault?: boolean;
  notes?: string;
}

export type CloudSyncStatus = 'synced' | 'syncing' | 'offline' | 'error';

const PORTFOLIOS_META_KEY = 'moneta_portfolios_list_v1';
const ACTIVE_PORTFOLIO_ID_KEY = 'moneta_active_portfolio_id_v1';

// Default initial portfolios seed
const DEFAULT_PORTFOLIOS: PortfolioMeta[] = [
  {
    id: 'portfolio_primary',
    name: 'Primary Momentum (Mayank)',
    ownerName: 'Mayank Gulati',
    initialCapital: 0, // ₹0 starting capital for Pure SIP strategy
    monthlySipAmount: 25000,
    benchmark: 'NIFTY 500',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: new Date().toISOString(),
    isDefault: true,
    notes: 'Core quantitative momentum portfolio following strict Super-Trend & Wednesday rebalance',
  },
  {
    id: 'portfolio_spouse',
    name: 'Spouse Wealth Corpus',
    ownerName: 'Priya Gulati',
    initialCapital: 0, // ₹0 starting capital for Pure SIP strategy
    monthlySipAmount: 20000,
    benchmark: 'NIFTY 500',
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: new Date().toISOString(),
    notes: 'Long-term equity momentum compounding account',
  },
];

class MultiPortfolioStore {
  private isOnline = true;
  private syncStatus: CloudSyncStatus = 'syncing';
  private syncListeners: ((status: CloudSyncStatus, lastSync: Date | null) => void)[] = [];
  private lastSyncTime: Date | null = null;
  private isSyncingLedgerEvent = false;

  constructor() {
    if (typeof window !== 'undefined') {
      window.addEventListener('online', () => this.handleNetworkChange(true));
      window.addEventListener('offline', () => this.handleNetworkChange(false));
      window.addEventListener('moneta_ledger_updated', () => {
        if (this.isSyncingLedgerEvent) return;
        this.isSyncingLedgerEvent = true;
        try {
          const activeId = this.getActivePortfolioId();
          const local = this.loadLocalLedger(activeId);
          if (local) {
            this.syncLedgerToCloud(activeId, local).catch((err) => {
              console.warn('Background sync of updated ledger failed:', err);
            });
          }
        } finally {
          this.isSyncingLedgerEvent = false;
        }
      });
      // Boot auth session
      initAuthSession().catch(() => {});
      testFirestoreConnection().then((connected) => {
        this.isOnline = connected;
        this.updateSyncStatus(connected ? 'synced' : 'offline');
      });
    }
  }

  private handleNetworkChange(online: boolean) {
    this.isOnline = online;
    this.updateSyncStatus(online ? 'synced' : 'offline');
  }

  public onSyncStatusChange(callback: (status: CloudSyncStatus, lastSync: Date | null) => void): () => void {
    this.syncListeners.push(callback);
    callback(this.syncStatus, this.lastSyncTime);
    return () => {
      this.syncListeners = this.syncListeners.filter((cb) => cb !== callback);
    };
  }

  private updateSyncStatus(status: CloudSyncStatus) {
    this.syncStatus = status;
    if (status === 'synced') {
      this.lastSyncTime = new Date();
    }
    this.syncListeners.forEach((cb) => cb(this.syncStatus, this.lastSyncTime));
  }

  /**
   * Get active portfolio ID
   */
  public getActivePortfolioId(): string {
    if (typeof localStorage === 'undefined') return DEFAULT_PORTFOLIOS[0].id;
    return localStorage.getItem(ACTIVE_PORTFOLIO_ID_KEY) || DEFAULT_PORTFOLIOS[0].id;
  }

  /**
   * Set active portfolio ID
   */
  public setActivePortfolioId(id: string): void {
    if (typeof localStorage === 'undefined') return;
    localStorage.setItem(ACTIVE_PORTFOLIO_ID_KEY, id);
    window.dispatchEvent(new CustomEvent('moneta_portfolio_switched', { detail: { portfolioId: id } }));
  }

  /**
   * List all user portfolios (Firestore + Local fallback)
   */
  public async listPortfolios(): Promise<PortfolioMeta[]> {
    let localPortfolios: PortfolioMeta[] = DEFAULT_PORTFOLIOS;
    try {
      const raw = localStorage.getItem(PORTFOLIOS_META_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          localPortfolios = parsed;
        }
      }
    } catch {
      // fallback
    }

    // Try fetching from Firestore in background/online
    try {
      const snapshot = await getDocs(collection(db, 'portfolios'));
      if (!snapshot.empty) {
        const cloudPortfolios: PortfolioMeta[] = [];
        snapshot.forEach((docSnap) => {
          cloudPortfolios.push(docSnap.data() as PortfolioMeta);
        });

        if (cloudPortfolios.length > 0) {
          localStorage.setItem(PORTFOLIOS_META_KEY, JSON.stringify(cloudPortfolios));
          this.updateSyncStatus('synced');
          return cloudPortfolios;
        }
      } else {
        // First time cloud initialization: seed default portfolios to Firestore
        await this.seedDefaultPortfolios(localPortfolios);
      }
    } catch (err) {
      console.warn('Could not fetch cloud portfolios list, using local cache:', err);
      this.updateSyncStatus('offline');
    }

    return localPortfolios;
  }

  /**
   * Seed defaults to Cloud Firestore
   */
  private async seedDefaultPortfolios(portfolios: PortfolioMeta[]): Promise<void> {
    try {
      this.updateSyncStatus('syncing');
      for (const p of portfolios) {
        await setDoc(doc(db, 'portfolios', p.id), p);
      }
      this.updateSyncStatus('synced');
    } catch (err) {
      console.warn('Failed seeding default portfolios to Firestore:', err);
    }
  }

  /**
   * Create a new family portfolio
   */
  public async createPortfolio(
    metaInput: Partial<PortfolioMeta>,
    initialLedger?: PortfolioLedgerState
  ): Promise<PortfolioMeta> {
    const id = `portfolio_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const newMeta: PortfolioMeta = {
      id,
      name: metaInput.name || 'New Portfolio',
      ownerName: metaInput.ownerName || 'Family Member',
      initialCapital: metaInput.initialCapital || 500000,
      monthlySipAmount: metaInput.monthlySipAmount || 25000,
      benchmark: metaInput.benchmark || 'NIFTY 500',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      notes: metaInput.notes || '',
    };

    // 1. Update local list
    const currentList = await this.listPortfolios();
    const updatedList = [...currentList, newMeta];
    localStorage.setItem(PORTFOLIOS_META_KEY, JSON.stringify(updatedList));

    // 2. Initialize default ledger for new portfolio
    const startingLedger: PortfolioLedgerState = initialLedger || {
      portfolioId: id,
      availableCash: newMeta.initialCapital,
      totalCapitalDeployed: newMeta.initialCapital,
      holdings: [],
      closedPositions: [],
      lastRebalancedAt: new Date().toISOString(),
    };

    this.saveLocalLedger(id, startingLedger);

    // 3. Sync to Firestore
    try {
      this.updateSyncStatus('syncing');
      await setDoc(doc(db, 'portfolios', id), newMeta);
      await setDoc(doc(db, `portfolios/${id}/data/ledger`), startingLedger);
      this.updateSyncStatus('synced');
    } catch (err) {
      console.warn('Failed writing new portfolio to Firestore, saved locally:', err);
      this.updateSyncStatus('offline');
    }

    return newMeta;
  }

  /**
   * Update portfolio metadata (Rename, Edit Capital, etc.)
   */
  public async updatePortfolioMeta(id: string, updates: Partial<PortfolioMeta>): Promise<PortfolioMeta> {
    const list = await this.listPortfolios();
    const index = list.findIndex((p) => p.id === id);
    if (index === -1) throw new Error(`Portfolio with id ${id} not found`);

    const updatedMeta: PortfolioMeta = {
      ...list[index],
      ...updates,
      updatedAt: new Date().toISOString(),
    };

    list[index] = updatedMeta;
    localStorage.setItem(PORTFOLIOS_META_KEY, JSON.stringify(list));

    try {
      this.updateSyncStatus('syncing');
      await setDoc(doc(db, 'portfolios', id), updatedMeta, { merge: true });
      this.updateSyncStatus('synced');
    } catch (err) {
      console.warn('Failed updating portfolio in Firestore:', err);
      this.updateSyncStatus('offline');
    }

    return updatedMeta;
  }

  /**
   * Delete a portfolio
   */
  public async deletePortfolio(id: string): Promise<void> {
    const list = await this.listPortfolios();
    if (list.length <= 1) {
      throw new Error('Cannot delete the last remaining portfolio.');
    }

    const filtered = list.filter((p) => p.id !== id);
    localStorage.setItem(PORTFOLIOS_META_KEY, JSON.stringify(filtered));

    // If active was deleted, switch to first available
    if (this.getActivePortfolioId() === id) {
      this.setActivePortfolioId(filtered[0].id);
    }

    // Remove local storage entries
    localStorage.removeItem(`moneta_ledger_${id}`);
    localStorage.removeItem(`moneta_staging_${id}`);

    try {
      this.updateSyncStatus('syncing');
      await deleteDoc(doc(db, 'portfolios', id));
      await deleteDoc(doc(db, `portfolios/${id}/data/ledger`));
      await deleteDoc(doc(db, `portfolios/${id}/data/staging`));
      this.updateSyncStatus('synced');
    } catch (err) {
      console.warn('Failed deleting portfolio from Firestore:', err);
      this.updateSyncStatus('offline');
    }
  }

  /**
   * Load portfolio ledger state (Cloud + Local fallback)
   */
  public async loadPortfolioLedger(portfolioId: string): Promise<PortfolioLedgerState> {
    const local = this.loadLocalLedger(portfolioId);

    try {
      const snap = await getDoc(doc(db, `portfolios/${portfolioId}/data/ledger`));
      if (snap.exists()) {
        const cloudData = snap.data() as PortfolioLedgerState;
        if (cloudData) {
          if (isDummyLedger(cloudData)) {
            // Purge dummy/mock records to clean state
            const cleanLedger: PortfolioLedgerState = {
              ...DEFAULT_INITIAL_LEDGER,
              portfolioId,
            };
            await this.savePortfolioLedger(portfolioId, cleanLedger);
            return cleanLedger;
          }
          this.saveLocalLedger(portfolioId, cloudData);
          this.updateSyncStatus('synced');
          return cloudData;
        }
      } else if (local) {
        if (isDummyLedger(local)) {
          const cleanLedger: PortfolioLedgerState = {
            ...DEFAULT_INITIAL_LEDGER,
            portfolioId,
          };
          await this.savePortfolioLedger(portfolioId, cleanLedger);
          return cleanLedger;
        }
        // Upload local ledger to Firestore
        await setDoc(doc(db, `portfolios/${portfolioId}/data/ledger`), local);
      }
    } catch (err) {
      console.warn(`Could not fetch ledger from Firestore for ${portfolioId}, using local:`, err);
      this.updateSyncStatus('offline');
    }

    if (local) {
      if (isDummyLedger(local)) {
        const cleanLedger: PortfolioLedgerState = {
          ...DEFAULT_INITIAL_LEDGER,
          portfolioId,
        };
        this.saveLocalLedger(portfolioId, cleanLedger);
        return cleanLedger;
      }
      return local;
    }

    const defaultClean: PortfolioLedgerState = { ...DEFAULT_INITIAL_LEDGER, portfolioId };
    this.saveLocalLedger(portfolioId, defaultClean);
    return defaultClean;
  }

  /**
   * Clear all holdings and transactions for a portfolio, resetting to clean slate
   */
  public async clearPortfolioLedger(portfolioId: string, resetCashTo?: number): Promise<PortfolioLedgerState> {
    const list = await this.listPortfolios();
    const meta = list.find((p) => p.id === portfolioId);
    const targetCash = typeof resetCashTo === 'number' ? resetCashTo : (meta?.initialCapital ?? 0);

    const cleanLedger: PortfolioLedgerState = {
      portfolioId,
      availableCash: Math.max(0, targetCash),
      totalCapitalDeployed: 0,
      holdings: [],
      closedPositions: [],
      lastRebalancedAt: undefined,
    };

    await this.savePortfolioLedger(portfolioId, cleanLedger);
    localStorage.removeItem(`moneta_staging_${portfolioId}`);
    return cleanLedger;
  }

  /**
   * Persist ledger state to Cloud Firestore without re-triggering local storage events
   */
  private async syncLedgerToCloud(portfolioId: string, ledger: PortfolioLedgerState): Promise<void> {
    try {
      this.updateSyncStatus('syncing');
      await setDoc(doc(db, `portfolios/${portfolioId}/data/ledger`), {
        ...ledger,
        portfolioId,
        updatedAt: new Date().toISOString(),
      });
      this.updateSyncStatus('synced');
    } catch (err) {
      console.warn(`Failed persisting ledger to Firestore for ${portfolioId}:`, err);
      this.updateSyncStatus('offline');
    }
  }

  /**
   * Save portfolio ledger state (Cloud + Local)
   */
  public async savePortfolioLedger(portfolioId: string, ledger: PortfolioLedgerState): Promise<void> {
    // 1. Instant local write (do not re-emit moneta_ledger_updated to avoid listener recursion)
    this.saveLocalLedger(portfolioId, ledger, false);

    // 2. Cloud write
    await this.syncLedgerToCloud(portfolioId, ledger);
  }

  /**
   * Load staging orders for portfolio
   */
  public async loadStagingOrders(portfolioId: string): Promise<StagingRebalanceOrder[] | null> {
    const localRaw = localStorage.getItem(`moneta_staging_${portfolioId}`);
    let local: StagingRebalanceOrder[] | null = null;
    if (localRaw) {
      try {
        local = JSON.parse(localRaw);
      } catch {}
    }

    try {
      const snap = await getDoc(doc(db, `portfolios/${portfolioId}/data/staging`));
      if (snap.exists()) {
        const data = snap.data();
        if (data && Array.isArray(data.orders)) {
          localStorage.setItem(`moneta_staging_${portfolioId}`, JSON.stringify(data.orders));
          this.updateSyncStatus('synced');
          return data.orders as StagingRebalanceOrder[];
        }
      }
    } catch (err) {
      console.warn('Could not load cloud staging orders:', err);
    }

    return local;
  }

  /**
   * Save staging orders for portfolio
   */
  public async saveStagingOrders(portfolioId: string, orders: StagingRebalanceOrder[]): Promise<void> {
    localStorage.setItem(`moneta_staging_${portfolioId}`, JSON.stringify(orders));

    try {
      this.updateSyncStatus('syncing');
      await setDoc(doc(db, `portfolios/${portfolioId}/data/staging`), {
        portfolioId,
        orders,
        updatedAt: new Date().toISOString(),
      });
      this.updateSyncStatus('synced');
    } catch (err) {
      console.warn('Failed saving staging orders to Firestore:', err);
      this.updateSyncStatus('offline');
    }
  }

  /**
   * Clear staging orders for portfolio (Cloud + Local)
   */
  public async clearStagingOrders(portfolioId?: string): Promise<void> {
    const pId = portfolioId || this.getActivePortfolioId();
    localStorage.removeItem(`moneta_staging_${pId}`);
    localStorage.removeItem('moneta_staging_rebalance_orders_v1');
    try {
      this.updateSyncStatus('syncing');
      await deleteDoc(doc(db, `portfolios/${pId}/data/staging`));
      this.updateSyncStatus('synced');
    } catch (err) {
      console.warn('Could not delete cloud staging orders:', err);
    }
  }

  // --- Local Storage Helpers ---
  private loadLocalLedger(portfolioId: string): PortfolioLedgerState | null {
    if (typeof localStorage === 'undefined') return null;
    try {
      const raw = localStorage.getItem(`moneta_ledger_${portfolioId}`) || localStorage.getItem('moneta_portfolio_ledger_v1');
      if (!raw) return null;
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  private saveLocalLedger(portfolioId: string, ledger: PortfolioLedgerState, emitEvent = false): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(`moneta_ledger_${portfolioId}`, JSON.stringify(ledger));
      // Also maintain legacy key if it is primary
      if (portfolioId === 'portfolio_primary' || portfolioId === 'live_portfolio_primary') {
        localStorage.setItem('moneta_portfolio_ledger_v1', JSON.stringify(ledger));
      }
      if (emitEvent && !this.isSyncingLedgerEvent) {
        window.dispatchEvent(new Event('moneta_ledger_updated'));
      }
    } catch (err) {
      console.error('Failed saving ledger to localStorage', err);
    }
  }
}

export const multiPortfolioStore = new MultiPortfolioStore();
