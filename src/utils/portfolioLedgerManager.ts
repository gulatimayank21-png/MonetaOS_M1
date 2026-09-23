import { StockRecord } from '../types';

export interface HoldingLot {
  id: string;
  date: string;
  quantity: number;
  price: number;
}

export interface HoldingPosition {
  id: string;
  ticker: string;
  name: string;
  assetClass: 'EQUITY' | 'GOLDBEES' | 'DEFENSIVE';
  entryDate: string; // YYYY-MM-DD
  quantity: number;
  avgCostPrice: number;
  currentPrice: number;
  lastClosePrice: number;
  sector?: string;
  lots?: HoldingLot[];
  notes?: string;
}

export interface ClosedPositionRecord {
  id: string;
  ticker: string;
  name: string;
  assetClass: 'EQUITY' | 'GOLDBEES' | 'DEFENSIVE';
  entryDate: string;
  exitDate: string;
  holdingDays: number;
  quantity: number;
  buyPrice: number;
  sellPrice: number;
  realizedPnL: number;
  realizedPnLPct: number;
  exitReason:
    | 'Rebalance Exit'
    | 'Circuit Breaker Cash Out'
    | 'Manual Trim'
    | 'Stop Loss'
    | 'Target Reached'
    | 'Rank Dropped Below Top 35'
    | string;
}

export interface PortfolioLedgerState {
  portfolioId: string;
  availableCash: number; // Idle cash reserve (uninvested cash)
  totalCapitalDeployed: number; // Net invested capital cumulative
  holdings: HoldingPosition[];
  closedPositions: ClosedPositionRecord[];
  lastRebalancedAt?: string;
}

export type StagingSignalType = 'BUY' | 'SELL' | 'REBALANCE WEIGHT' | 'PARK TO GOLDBEES';
export type StagingStatus = 'Pending Confirmation' | 'Executed' | 'Skipped / Circuit Locked';
export type ExecutionFailureReason = 'None' | 'Upper Circuit Hit' | 'Lower Circuit Hit' | 'Insufficient Cash' | 'Manual Override';

export interface StagingRebalanceOrder {
  id: string;
  ticker: string;
  name: string;
  assetClass: 'EQUITY' | 'GOLDBEES';
  signalType: StagingSignalType;
  currentQty: number;
  targetQty: number;
  deltaQty: number;
  targetAllocationPct: number;
  estimatedPrice: number;
  executionPrice: number; // Editable by user for slippage
  orderValue: number;
  status: StagingStatus;
  failureReason: ExecutionFailureReason;
  selected: boolean;
  notes?: string;
  createdAt?: string;
  executedAt?: string;
}

const LEDGER_STORAGE_KEY = 'moneta_portfolio_ledger_v1';
const STAGING_STORAGE_KEY = 'moneta_staging_rebalance_orders_v1';

/**
 * Load persisted staging orders from localStorage
 */
export function loadStagingOrders(): StagingRebalanceOrder[] | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STAGING_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      // Check if orders are legacy test data (auto-generated placeholder orders or test fill batches)
      const isLegacyTestData =
        parsed.length === 0 ||
        parsed.length >= 20 || // 21 test cycle orders / 20 completed fills
        parsed.some(
          (o) =>
            o.id === 'order_gold_park' ||
            (o.status === 'Executed' && parsed.length >= 10) ||
            (!o.createdAt || o.createdAt === '')
        );
      if (isLegacyTestData) {
        clearStagingOrders();
        return null;
      }
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Persist staging orders to localStorage
 */
export function saveStagingOrders(orders: StagingRebalanceOrder[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STAGING_STORAGE_KEY, JSON.stringify(orders));
  } catch (err) {
    console.error('Failed to save staging orders to localStorage', err);
  }
}

/**
 * Clear staging orders from localStorage and all portfolio staging caches
 */
export function clearStagingOrders(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(STAGING_STORAGE_KEY);
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && (key.startsWith('moneta_staging_') || key.includes('staging'))) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((k) => localStorage.removeItem(k));
  } catch (err) {
    console.error('Failed to clear staging orders', err);
  }
}

export interface RebalanceOptions {
  isDefensiveCash?: boolean;
  additionalCapital?: number;
  isFirstWednesdaySIP?: boolean;
  starterCapital?: number;
}

/**
 * Checks if a given date is Wednesday
 */
export function isWednesday(date: Date = new Date()): boolean {
  return date.getDay() === 3;
}

/**
 * Checks if a given date is the First Wednesday of the month (1st through 7th day)
 */
export function isFirstWednesdayOfMonth(date: Date = new Date()): boolean {
  return date.getDay() === 3 && date.getDate() <= 7;
}

/**
 * Generate systematic rebalance recommendations according to Moneta OS rules
 */
export function generateRebalanceOrders(
  ledger: PortfolioLedgerState,
  universeStocks: StockRecord[],
  targetStockWeights: Array<{ stock: StockRecord; rank: number; targetWeightPct: number }>,
  optionsOrDefensive: boolean | RebalanceOptions = false
): StagingRebalanceOrder[] {
  const options: RebalanceOptions =
    typeof optionsOrDefensive === 'boolean'
      ? { isDefensiveCash: optionsOrDefensive }
      : optionsOrDefensive || {};

  const isDefensiveCash = options.isDefensiveCash ?? false;
  const isFirstWed = options.isFirstWednesdaySIP ?? false;
  const monthlySIP = options.additionalCapital ?? 25000;
  const starterCap = options.starterCapital ?? monthlySIP ?? 25000;

  const holdingsVal = ledger.holdings.reduce(
    (acc, h) => acc + h.quantity * (h.currentPrice || h.avgCostPrice),
    0
  );
  const currentPortfolioEquity = holdingsVal + (ledger.availableCash || 0);
  const isStarterPortfolio = currentPortfolioEquity <= 0 && ledger.holdings.length === 0;

  // Compute effective capital base to allocate
  let effectivePortfolioEquity: number;
  if (isStarterPortfolio) {
    // Unstarted / zero portfolio -> Use starter capital target (e.g. ₹25,000 SIP or custom starting capital)
    effectivePortfolioEquity = starterCap;
  } else if (isFirstWed) {
    // First Wednesday of the month -> Existing equity + new monthly SIP injection
    effectivePortfolioEquity = currentPortfolioEquity + monthlySIP;
  } else {
    // Regular Wednesday -> Current active equity + any additional capital
    effectivePortfolioEquity = currentPortfolioEquity + (options.additionalCapital || 0);
  }

  if (effectivePortfolioEquity <= 0) {
    effectivePortfolioEquity = 25000;
  }

  const orders: StagingRebalanceOrder[] = [];
  const targetMap = new Map<string, { rank: number; targetWeightPct: number; stock: StockRecord }>();
  targetStockWeights.forEach((t) => {
    targetMap.set(t.stock.ticker.toUpperCase(), t);
  });

  const holdingsMap = new Map<string, HoldingPosition>();
  ledger.holdings.forEach((h) => {
    holdingsMap.set(h.ticker.toUpperCase(), h);
  });

  const nowStr = new Date().toISOString();

  // =========================================================================
  // DEFENSIVE REGIME (Macro Circuit Breaker Triggered)
  // Single-stock equity purchases are strictly locked out (0% equity allocation).
  // 100% of capital / monthly SIP / starter tranche is preserved in GOLDBEES.
  // =========================================================================
  if (isDefensiveCash) {
    const goldStock = universeStocks.find((s) => s.ticker.toUpperCase() === 'GOLDBEES');
    const goldPrice = goldStock?.cmp || goldStock?.lastClose || 126.5;

    // 1. If user has active equity holdings, signal complete liquidation to safe haven
    if (ledger.holdings.length > 0) {
      ledger.holdings.forEach((h) => {
        if (h.assetClass === 'GOLDBEES' || h.ticker === 'GOLDBEES') return;
        const cmp = h.currentPrice || h.avgCostPrice;
        orders.push({
          id: `order_exit_defensive_${h.ticker}_${Date.now()}`,
          ticker: h.ticker,
          name: h.name,
          assetClass: 'EQUITY',
          signalType: 'SELL',
          currentQty: h.quantity,
          targetQty: 0,
          deltaQty: -h.quantity,
          targetAllocationPct: 0,
          estimatedPrice: cmp,
          executionPrice: cmp,
          orderValue: h.quantity * cmp,
          status: 'Pending Confirmation',
          failureReason: 'None',
          selected: true,
          notes: 'Macro Circuit Breaker Active: Liquidate to defensive safe-haven capital',
          createdAt: nowStr,
        });
      });
    }

    // 2. Route 100% of effective capital pool into GOLDBEES
    const currentGoldHolding = ledger.holdings.find((h) => h.ticker === 'GOLDBEES' || h.assetClass === 'GOLDBEES');
    const curGoldQty = currentGoldHolding ? currentGoldHolding.quantity : 0;
    const targetGoldCapital = effectivePortfolioEquity;
    const targetGoldShares = Math.max(1, Math.floor(targetGoldCapital / goldPrice));
    const deltaGold = targetGoldShares - curGoldQty;

    if (deltaGold > 0) {
      orders.push({
        id: `order_gold_park_${Date.now()}`,
        ticker: 'GOLDBEES',
        name: 'Nippon India ETF Gold BeES',
        assetClass: 'GOLDBEES',
        signalType: 'PARK TO GOLDBEES',
        currentQty: curGoldQty,
        targetQty: targetGoldShares,
        deltaQty: deltaGold,
        targetAllocationPct: 100,
        estimatedPrice: goldPrice,
        executionPrice: goldPrice,
        orderValue: deltaGold * goldPrice,
        status: 'Pending Confirmation',
        failureReason: 'None',
        selected: true,
        notes: isStarterPortfolio
          ? `Macro Circuit Breaker Active: 100% of ₹${Math.round(targetGoldCapital).toLocaleString('en-IN')} starter capital protected in GOLDBEES`
          : isFirstWed
          ? `Macro Circuit Breaker Active: 100% of monthly SIP (+₹${Math.round(monthlySIP).toLocaleString('en-IN')}) routed to GOLDBEES`
          : 'Macro Circuit Breaker Active: 100% capital preserved in GOLDBEES safe haven',
        createdAt: nowStr,
      });
    }

    return orders;
  }

  // =========================================================================
  // NORMAL EQUITIES REGIME (All Macro Circuit Breakers Clear)
  // =========================================================================

  // 1. If user already has holdings, check Retention Buffer (Top 35) & Weight Rebalancing
  if (!isStarterPortfolio && ledger.holdings.length > 0) {
    ledger.holdings.forEach((h) => {
      if (h.assetClass === 'GOLDBEES' || h.ticker === 'GOLDBEES') return;

      const upperTicker = h.ticker.toUpperCase();
      const universeRank = universeStocks.findIndex((s) => s.ticker.toUpperCase() === upperTicker) + 1;
      const target = targetMap.get(upperTicker);

      if (universeRank > 35 || universeRank === 0) {
        // Breached Retention Buffer -> Complete Exit
        const cmp = h.currentPrice || h.avgCostPrice;
        orders.push({
          id: `order_exit_${h.ticker}_${Date.now()}`,
          ticker: h.ticker,
          name: h.name,
          assetClass: 'EQUITY',
          signalType: 'SELL',
          currentQty: h.quantity,
          targetQty: 0,
          deltaQty: -h.quantity,
          targetAllocationPct: 0,
          estimatedPrice: cmp,
          executionPrice: cmp,
          orderValue: h.quantity * cmp,
          status: 'Pending Confirmation',
          failureReason: 'None',
          selected: true,
          notes: `Rank dropped to #${universeRank > 0 ? universeRank : '500+'} (Below Top 35 buffer)`,
          createdAt: nowStr,
        });
      } else if (target) {
        // Stock is held and in Top 10: Check if weight needs rebalancing with new equity
        const cmp = target.stock.cmp || h.currentPrice;
        const targetCapital = effectivePortfolioEquity * (target.targetWeightPct / 100);
        const targetShares = Math.max(1, Math.floor(targetCapital / cmp));
        const delta = targetShares - h.quantity;

        if (Math.abs(delta) >= 1) {
          const noteText = isFirstWed && delta > 0
            ? `1st Wed SIP Ingestion (+₹${monthlySIP.toLocaleString('en-IN')}) • Scale to ${target.targetWeightPct}%`
            : delta > 0
            ? `Top 10 Rank #${target.rank} (Scale Up to ${target.targetWeightPct}%)`
            : `Top 10 Rank #${target.rank} (Trim to ${target.targetWeightPct}% Cap)`;

          orders.push({
            id: `order_rebalance_${h.ticker}_${Date.now()}`,
            ticker: h.ticker,
            name: h.name,
            assetClass: 'EQUITY',
            signalType: 'REBALANCE WEIGHT',
            currentQty: h.quantity,
            targetQty: targetShares,
            deltaQty: delta,
            targetAllocationPct: target.targetWeightPct,
            estimatedPrice: cmp,
            executionPrice: cmp,
            orderValue: Math.abs(delta) * cmp,
            status: 'Pending Confirmation',
            failureReason: 'None',
            selected: true,
            notes: noteText,
            createdAt: nowStr,
          });
        }
      }
    });
  }

  // 2. Check Top 10 target stocks that are NOT currently held -> Signal BUY
  targetStockWeights.forEach((t) => {
    const upperTicker = t.stock.ticker.toUpperCase();
    if (!holdingsMap.has(upperTicker)) {
      const cmp = t.stock.cmp || t.stock.lastClose;
      const targetCapital = effectivePortfolioEquity * (t.targetWeightPct / 100);
      const targetShares = Math.max(1, Math.floor(targetCapital / cmp));

      if (targetShares > 0 && cmp > 0) {
        let noteText: string;
        if (isStarterPortfolio) {
          noteText = `Starter Setup: Rank #${t.rank} Momentum Leader (${t.targetWeightPct}% = ₹${Math.round(targetCapital).toLocaleString('en-IN')})`;
        } else if (isFirstWed) {
          noteText = `1st Wed SIP Ingestion: New Rank #${t.rank} (${t.targetWeightPct}% = ₹${Math.round(targetCapital).toLocaleString('en-IN')})`;
        } else {
          noteText = `New Top 10 Winner (Rank #${t.rank}, $W_i=${t.targetWeightPct}%$)`;
        }

        orders.push({
          id: `order_buy_${t.stock.ticker}_${Date.now()}_${t.rank}`,
          ticker: t.stock.ticker,
          name: t.stock.name,
          assetClass: 'EQUITY',
          signalType: 'BUY',
          currentQty: 0,
          targetQty: targetShares,
          deltaQty: targetShares,
          targetAllocationPct: t.targetWeightPct,
          estimatedPrice: cmp,
          executionPrice: cmp,
          orderValue: targetShares * cmp,
          status: 'Pending Confirmation',
          failureReason: 'None',
          selected: true,
          notes: noteText,
          createdAt: nowStr,
        });
      }
    }
  });

  return orders;
}

// Default clean initial holdings (zero false or hardcoded positions)
export const DEFAULT_INITIAL_HOLDINGS: HoldingPosition[] = [];

// Clean slate closed trades (zero false historical records)
const DEFAULT_INITIAL_CLOSED_POSITIONS: ClosedPositionRecord[] = [];

export const DEFAULT_INITIAL_LEDGER: PortfolioLedgerState = {
  portfolioId: 'portfolio_primary',
  availableCash: 0,
  totalCapitalDeployed: 0,
  holdings: [],
  closedPositions: [],
  lastRebalancedAt: undefined,
};

/**
 * Check if a ledger contains legacy dummy/mock records from prior templates
 */
export function isDummyLedger(ledger: PortfolioLedgerState): boolean {
  if (!ledger) return false;
  const hasDummyHolding = ledger.holdings?.some(
    (h) =>
      h.id === 'hold_1' ||
      h.id === 'hold_2' ||
      h.id === 'hold_gold' ||
      h.id === 'pos_lenskart_actual' ||
      h.id === 'pos_laurus_actual'
  );
  const hasDummyClosed = ledger.closedPositions?.some(
    (c) => c.id === 'closed_1' || c.id === 'closed_2' || c.id === 'closed_3'
  );
  const hasLegacyDummyCash =
    (!ledger.holdings || ledger.holdings.length === 0) &&
    Math.abs((ledger.availableCash || 0) - 9657.5) < 1;

  return Boolean(hasDummyHolding || hasDummyClosed || hasLegacyDummyCash);
}

/**
 * Reset and wipe all transactions in a ledger, resetting available cash to customizable amount (defaults to 0 for pure SIP)
 */
export function clearAllPortfolioLedgerTransactions(
  ledger: PortfolioLedgerState,
  resetCashTo?: number
): PortfolioLedgerState {
  const cash = typeof resetCashTo === 'number' ? resetCashTo : 0;
  const cleanLedger: PortfolioLedgerState = {
    ...ledger,
    availableCash: Math.max(0, cash),
    totalCapitalDeployed: 0,
    holdings: [],
    closedPositions: [],
    lastRebalancedAt: undefined,
  };
  savePortfolioLedger(cleanLedger);
  clearStagingOrders();
  return cleanLedger;
}

/**
 * Directly adjust or set the available cash reserve of the ledger
 */
export function adjustCashReserve(
  ledger: PortfolioLedgerState,
  newCashAmount: number
): PortfolioLedgerState {
  const updated: PortfolioLedgerState = {
    ...ledger,
    availableCash: Math.max(0, Number(newCashAmount) || 0),
  };
  savePortfolioLedger(updated);
  return updated;
}

/**
 * Deposit funds (SIP Tranche / One-off capital infusion) into the ledger
 */
export function depositCash(
  ledger: PortfolioLedgerState,
  depositAmount: number
): PortfolioLedgerState {
  const amt = Math.max(0, Number(depositAmount) || 0);
  const updated: PortfolioLedgerState = {
    ...ledger,
    availableCash: ledger.availableCash + amt,
  };
  savePortfolioLedger(updated);
  return updated;
}

/**
 * Withdraw idle cash from the ledger
 */
export function withdrawCash(
  ledger: PortfolioLedgerState,
  withdrawAmount: number
): PortfolioLedgerState {
  const amt = Math.max(0, Number(withdrawAmount) || 0);
  const updated: PortfolioLedgerState = {
    ...ledger,
    availableCash: Math.max(0, ledger.availableCash - amt),
  };
  savePortfolioLedger(updated);
  return updated;
}

/**
 * Retrieve the portfolio ledger state from localStorage with automatic dummy data purge
 */
export function getPortfolioLedger(): PortfolioLedgerState {
  if (typeof localStorage === 'undefined') return DEFAULT_INITIAL_LEDGER;
  try {
    const raw = localStorage.getItem(LEDGER_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(DEFAULT_INITIAL_LEDGER));
      return DEFAULT_INITIAL_LEDGER;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || isDummyLedger(parsed)) {
      const clean: PortfolioLedgerState = {
        ...DEFAULT_INITIAL_LEDGER,
        portfolioId: parsed?.portfolioId || 'portfolio_primary',
      };
      localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(clean));
      clearStagingOrders();
      return clean;
    }
    return {
      portfolioId: parsed.portfolioId || 'portfolio_primary',
      availableCash: typeof parsed.availableCash === 'number' ? parsed.availableCash : 0,
      totalCapitalDeployed: typeof parsed.totalCapitalDeployed === 'number' ? parsed.totalCapitalDeployed : 0,
      holdings: Array.isArray(parsed.holdings) ? parsed.holdings : [],
      closedPositions: Array.isArray(parsed.closedPositions) ? parsed.closedPositions : [],
      lastRebalancedAt: parsed.lastRebalancedAt,
    };
  } catch (err) {
    console.error('Error parsing portfolio ledger from storage:', err);
    return DEFAULT_INITIAL_LEDGER;
  }
}

/**
 * Persist the portfolio ledger state to localStorage
 */
export function savePortfolioLedger(state: PortfolioLedgerState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LEDGER_STORAGE_KEY, JSON.stringify(state));
    window.dispatchEvent(new Event('moneta_ledger_updated'));
  } catch (err) {
    console.error('Error saving portfolio ledger to storage:', err);
  }
}

/**
 * Update current market price of holdings from latest live universe quotes
 */
export function updateLedgerWithLiveQuotes(
  ledger: PortfolioLedgerState,
  allStocks: StockRecord[]
): PortfolioLedgerState {
  const stockMap = new Map<string, StockRecord>();
  allStocks.forEach((s) => {
    stockMap.set(s.ticker.toUpperCase(), s);
  });

  const updatedHoldings = ledger.holdings.map((h) => {
    const match = stockMap.get(h.ticker.toUpperCase());
    if (match) {
      return {
        ...h,
        currentPrice: match.cmp || h.currentPrice,
        lastClosePrice: match.lastClose || h.lastClosePrice,
        name: match.name || h.name,
        sector: match.sector || h.sector,
      };
    }
    return h;
  });

  return {
    ...ledger,
    holdings: updatedHoldings,
  };
}

/**
 * Add a manual position to the portfolio ledger
 */
export function addManualPosition(
  ledger: PortfolioLedgerState,
  newPos: {
    ticker: string;
    name?: string;
    assetClass: 'EQUITY' | 'GOLDBEES';
    entryDate: string;
    quantity: number;
    fillPrice: number;
    sector?: string;
  }
): PortfolioLedgerState {
  const upperTicker = newPos.ticker.trim().toUpperCase();
  const existingIdx = ledger.holdings.findIndex((h) => h.ticker.toUpperCase() === upperTicker);

  const costTotal = newPos.quantity * newPos.fillPrice;

  if (existingIdx >= 0) {
    // Merge into existing position using weighted average cost
    const existing = ledger.holdings[existingIdx];
    const totalQty = existing.quantity + newPos.quantity;
    const totalCost = existing.quantity * existing.avgCostPrice + costTotal;
    const newAvgCost = Number((totalCost / totalQty).toFixed(2));

    const updatedLots: HoldingLot[] = [
      ...(existing.lots || [
        { id: `lot_${existing.id}`, date: existing.entryDate, quantity: existing.quantity, price: existing.avgCostPrice },
      ]),
      { id: `lot_${Date.now()}`, date: newPos.entryDate, quantity: newPos.quantity, price: newPos.fillPrice },
    ];

    const updatedHoldings = [...ledger.holdings];
    updatedHoldings[existingIdx] = {
      ...existing,
      quantity: totalQty,
      avgCostPrice: newAvgCost,
      currentPrice: existing.currentPrice || newPos.fillPrice,
      lots: updatedLots,
    };

    const newState: PortfolioLedgerState = {
      ...ledger,
      availableCash: Math.max(0, ledger.availableCash - costTotal),
      totalCapitalDeployed: ledger.totalCapitalDeployed + costTotal,
      holdings: updatedHoldings,
    };
    savePortfolioLedger(newState);
    return newState;
  }

  // New position
  const newHolding: HoldingPosition = {
    id: `pos_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    ticker: upperTicker,
    name: newPos.name || upperTicker,
    assetClass: newPos.assetClass,
    entryDate: newPos.entryDate || new Date().toISOString().split('T')[0],
    quantity: newPos.quantity,
    avgCostPrice: newPos.fillPrice,
    currentPrice: newPos.fillPrice,
    lastClosePrice: newPos.fillPrice,
    sector: newPos.sector || (newPos.assetClass === 'GOLDBEES' ? 'Defensive Safe Haven' : 'Equity'),
    lots: [{ id: `lot_${Date.now()}`, date: newPos.entryDate, quantity: newPos.quantity, price: newPos.fillPrice }],
  };

  const newState: PortfolioLedgerState = {
    ...ledger,
    availableCash: Math.max(0, ledger.availableCash - costTotal),
    totalCapitalDeployed: ledger.totalCapitalDeployed + costTotal,
    holdings: [newHolding, ...ledger.holdings],
  };

  savePortfolioLedger(newState);
  return newState;
}

/**
 * Edit position details (fill price, quantity, entry date, name, sector, or lots)
 */
export function editPositionDetails(
  ledger: PortfolioLedgerState,
  positionId: string,
  updates: {
    ticker?: string;
    name?: string;
    entryDate?: string;
    quantity?: number;
    avgCostPrice?: number;
    sector?: string;
    lots?: HoldingLot[];
  }
): PortfolioLedgerState {
  const updatedHoldings = ledger.holdings.map((h) => {
    if (h.id === positionId) {
      let lots = updates.lots ? [...updates.lots] : (h.lots ? [...h.lots] : [{
        id: `lot_${h.id}`,
        date: updates.entryDate || h.entryDate,
        quantity: updates.quantity !== undefined ? updates.quantity : h.quantity,
        price: updates.avgCostPrice !== undefined ? updates.avgCostPrice : h.avgCostPrice,
      }]);

      let quantity = updates.quantity !== undefined && updates.quantity > 0 ? updates.quantity : h.quantity;
      let avgCostPrice = updates.avgCostPrice !== undefined && updates.avgCostPrice > 0 ? updates.avgCostPrice : h.avgCostPrice;
      let entryDate = updates.entryDate || h.entryDate;

      // If lots were directly edited, derive totals from lots
      if (updates.lots && updates.lots.length > 0) {
        const totalQty = lots.reduce((acc, l) => acc + (l.quantity || 0), 0);
        const totalCost = lots.reduce((acc, l) => acc + (l.quantity || 0) * (l.price || 0), 0);
        quantity = totalQty > 0 ? totalQty : quantity;
        avgCostPrice = totalQty > 0 ? Number((totalCost / totalQty).toFixed(2)) : avgCostPrice;
        const sortedDates = lots.map((l) => l.date).filter(Boolean).sort();
        if (sortedDates.length > 0) entryDate = sortedDates[0];
      } else if (lots.length === 1) {
        // Single lot update
        lots[0] = {
          ...lots[0],
          date: entryDate,
          quantity,
          price: avgCostPrice,
        };
      }

      return {
        ...h,
        ticker: updates.ticker ? updates.ticker.trim().toUpperCase() : h.ticker,
        name: updates.name || h.name,
        entryDate,
        quantity,
        avgCostPrice,
        sector: updates.sector || h.sector,
        lots,
      };
    }
    return h;
  });

  const newState = {
    ...ledger,
    holdings: updatedHoldings,
  };
  savePortfolioLedger(newState);
  return newState;
}

/**
 * Edit a specific purchase lot in an existing position
 */
export function editLotInPosition(
  ledger: PortfolioLedgerState,
  positionId: string,
  lotId: string,
  updatedLot: {
    date?: string;
    quantity?: number;
    price?: number;
  }
): PortfolioLedgerState {
  const target = ledger.holdings.find((h) => h.id === positionId);
  if (!target) return ledger;

  const lots = target.lots && target.lots.length > 0
    ? [...target.lots]
    : [{ id: `lot_${target.id}`, date: target.entryDate, quantity: target.quantity, price: target.avgCostPrice }];

  const updatedLots = lots.map((l) => {
    if (l.id === lotId) {
      return {
        ...l,
        date: updatedLot.date || l.date,
        quantity: updatedLot.quantity !== undefined && updatedLot.quantity > 0 ? updatedLot.quantity : l.quantity,
        price: updatedLot.price !== undefined && updatedLot.price > 0 ? updatedLot.price : l.price,
      };
    }
    return l;
  });

  const totalQty = updatedLots.reduce((acc, l) => acc + l.quantity, 0);
  const totalCost = updatedLots.reduce((acc, l) => acc + l.quantity * l.price, 0);
  const newAvgCost = totalQty > 0 ? Number((totalCost / totalQty).toFixed(2)) : target.avgCostPrice;
  const sortedDates = updatedLots.map((l) => l.date).filter(Boolean).sort();
  const newEntryDate = sortedDates.length > 0 ? sortedDates[0] : target.entryDate;

  const updatedHoldings = ledger.holdings.map((h) => {
    if (h.id === positionId) {
      return {
        ...h,
        quantity: totalQty,
        avgCostPrice: newAvgCost,
        entryDate: newEntryDate,
        lots: updatedLots,
      };
    }
    return h;
  });

  const newState: PortfolioLedgerState = {
    ...ledger,
    holdings: updatedHoldings,
  };
  savePortfolioLedger(newState);
  return newState;
}

/**
 * Delete an individual purchase lot from a position
 */
export function deleteLotFromPosition(
  ledger: PortfolioLedgerState,
  positionId: string,
  lotId: string
): PortfolioLedgerState {
  const target = ledger.holdings.find((h) => h.id === positionId);
  if (!target) return ledger;

  const lots = target.lots && target.lots.length > 0
    ? [...target.lots]
    : [{ id: `lot_${target.id}`, date: target.entryDate, quantity: target.quantity, price: target.avgCostPrice }];

  const remainingLots = lots.filter((l) => l.id !== lotId);

  let updatedHoldings: HoldingPosition[];

  if (remainingLots.length === 0) {
    // If all lots deleted, remove holding
    updatedHoldings = ledger.holdings.filter((h) => h.id !== positionId);
  } else {
    const totalQty = remainingLots.reduce((acc, l) => acc + l.quantity, 0);
    const totalCost = remainingLots.reduce((acc, l) => acc + l.quantity * l.price, 0);
    const newAvgCost = totalQty > 0 ? Number((totalCost / totalQty).toFixed(2)) : target.avgCostPrice;
    const sortedDates = remainingLots.map((l) => l.date).filter(Boolean).sort();
    const newEntryDate = sortedDates.length > 0 ? sortedDates[0] : target.entryDate;

    updatedHoldings = ledger.holdings.map((h) => {
      if (h.id === positionId) {
        return {
          ...h,
          quantity: totalQty,
          avgCostPrice: newAvgCost,
          entryDate: newEntryDate,
          lots: remainingLots,
        };
      }
      return h;
    });
  }

  const newState: PortfolioLedgerState = {
    ...ledger,
    holdings: updatedHoldings,
  };
  savePortfolioLedger(newState);
  return newState;
}

/**
 * Inline edit of a position's quantity and cost basis
 */
export function updatePositionInline(
  ledger: PortfolioLedgerState,
  positionId: string,
  updates: { quantity?: number; avgCostPrice?: number }
): PortfolioLedgerState {
  const updatedHoldings = ledger.holdings.map((h) => {
    if (h.id === positionId) {
      const q = updates.quantity !== undefined && updates.quantity > 0 ? updates.quantity : h.quantity;
      const c = updates.avgCostPrice !== undefined && updates.avgCostPrice > 0 ? updates.avgCostPrice : h.avgCostPrice;
      return {
        ...h,
        quantity: q,
        avgCostPrice: c,
      };
    }
    return h;
  });

  const newState = {
    ...ledger,
    holdings: updatedHoldings,
  };
  savePortfolioLedger(newState);
  return newState;
}

/**
 * Add a new lot to an existing position (weighted average cost updated)
 */
export function addLotToPosition(
  ledger: PortfolioLedgerState,
  positionId: string,
  lot: { date: string; quantity: number; price: number }
): PortfolioLedgerState {
  const target = ledger.holdings.find((h) => h.id === positionId);
  if (!target) return ledger;

  const costTotal = lot.quantity * lot.price;
  const newTotalQty = target.quantity + lot.quantity;
  const newTotalCost = target.quantity * target.avgCostPrice + costTotal;
  const newAvgCost = Number((newTotalCost / newTotalQty).toFixed(2));

  const newLots: HoldingLot[] = [
    ...(target.lots || [
      { id: `lot_${target.id}`, date: target.entryDate, quantity: target.quantity, price: target.avgCostPrice },
    ]),
    { id: `lot_${Date.now()}`, date: lot.date, quantity: lot.quantity, price: lot.price },
  ];

  const updatedHoldings = ledger.holdings.map((h) => {
    if (h.id === positionId) {
      return {
        ...h,
        quantity: newTotalQty,
        avgCostPrice: newAvgCost,
        lots: newLots,
      };
    }
    return h;
  });

  const newState: PortfolioLedgerState = {
    ...ledger,
    availableCash: Math.max(0, ledger.availableCash - costTotal),
    totalCapitalDeployed: ledger.totalCapitalDeployed + costTotal,
    holdings: updatedHoldings,
  };

  savePortfolioLedger(newState);
  return newState;
}

/**
 * Sell or trim a position using strict FIFO accounting
 * Generates an entry in closedPositions and releases proceeds to availableCash
 */
export function sellOrTrimPosition(
  ledger: PortfolioLedgerState,
  positionId: string,
  quantityToSell: number,
  sellPrice: number,
  exitReason: string,
  exitDate?: string
): PortfolioLedgerState {
  const target = ledger.holdings.find((h) => h.id === positionId);
  if (!target || quantityToSell <= 0) return ledger;

  const actualQtyToSell = Math.min(quantityToSell, target.quantity);
  const exitDateStr = exitDate || new Date().toISOString().split('T')[0];

  // Calculate holding days
  const entryMs = new Date(target.entryDate).getTime();
  const exitMs = new Date(exitDateStr).getTime();
  const holdingDays = Math.max(1, Math.round((exitMs - entryMs) / (1000 * 60 * 60 * 24)));

  // Strict FIFO lot depletion
  let remainingToSell = actualQtyToSell;
  let totalCostSold = 0;
  const remainingLots: HoldingLot[] = [];

  const lotsToProcess = target.lots && target.lots.length > 0
    ? [...target.lots]
    : [{ id: `lot_${target.id}`, date: target.entryDate, quantity: target.quantity, price: target.avgCostPrice }];

  for (const lot of lotsToProcess) {
    if (remainingToSell <= 0) {
      remainingLots.push(lot);
    } else if (lot.quantity <= remainingToSell) {
      totalCostSold += lot.quantity * lot.price;
      remainingToSell -= lot.quantity;
    } else {
      totalCostSold += remainingToSell * lot.price;
      remainingLots.push({
        ...lot,
        quantity: lot.quantity - remainingToSell,
      });
      remainingToSell = 0;
    }
  }

  const avgBuyPrice = Number((totalCostSold / actualQtyToSell).toFixed(2));
  const grossProceeds = actualQtyToSell * sellPrice;
  const realizedPnL = Number((grossProceeds - totalCostSold).toFixed(2));
  const realizedPnLPct = Number((((sellPrice - avgBuyPrice) / avgBuyPrice) * 100).toFixed(2));

  const newClosedRecord: ClosedPositionRecord = {
    id: `closed_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    ticker: target.ticker,
    name: target.name,
    assetClass: target.assetClass,
    entryDate: target.entryDate,
    exitDate: exitDateStr,
    holdingDays,
    quantity: actualQtyToSell,
    buyPrice: avgBuyPrice,
    sellPrice,
    realizedPnL,
    realizedPnLPct,
    exitReason,
  };

  let updatedHoldings: HoldingPosition[];
  if (actualQtyToSell >= target.quantity) {
    // Position completely sold out
    updatedHoldings = ledger.holdings.filter((h) => h.id !== positionId);
  } else {
    // Partial trim
    const remainingQty = target.quantity - actualQtyToSell;
    const remainingCost = remainingLots.reduce((acc, l) => acc + l.quantity * l.price, 0);
    const newAvgCost = Number((remainingCost / remainingQty).toFixed(2));

    updatedHoldings = ledger.holdings.map((h) => {
      if (h.id === positionId) {
        return {
          ...h,
          quantity: remainingQty,
          avgCostPrice: newAvgCost,
          lots: remainingLots,
        };
      }
      return h;
    });
  }

  const newState: PortfolioLedgerState = {
    ...ledger,
    availableCash: Number((ledger.availableCash + grossProceeds).toFixed(2)),
    holdings: updatedHoldings,
    closedPositions: [newClosedRecord, ...ledger.closedPositions],
  };

  savePortfolioLedger(newState);
  return newState;
}

/**
 * Delete a position from the active holdings (without selling/realizing P/L)
 */
export function deletePosition(ledger: PortfolioLedgerState, positionId: string): PortfolioLedgerState {
  const updatedHoldings = ledger.holdings.filter((h) => h.id !== positionId);
  const isCompletelyEmpty = updatedHoldings.length === 0 && (!ledger.closedPositions || ledger.closedPositions.length === 0);
  
  // If no holdings remain and no closed trades, reset deployed capital and legacy template cash residue
  const adjustedCash = isCompletelyEmpty && Math.abs(ledger.availableCash - 9657.5) < 1 ? 0 : ledger.availableCash;
  const adjustedDeployed = isCompletelyEmpty ? 0 : ledger.totalCapitalDeployed;

  const newState: PortfolioLedgerState = {
    ...ledger,
    holdings: updatedHoldings,
    availableCash: Math.max(0, adjustedCash),
    totalCapitalDeployed: Math.max(0, adjustedDeployed),
  };
  savePortfolioLedger(newState);
  return newState;
}

/**
 * Reconcile & commit staging orders from the Wednesday Rebalance Staging Grid
 */
export function commitRebalanceOrderFills(
  currentLedger: PortfolioLedgerState,
  ordersToCommit: StagingRebalanceOrder[],
  executionDate?: string
): {
  updatedLedger: PortfolioLedgerState;
  executedCount: number;
  cashReleased: number;
  cashDeployed: number;
} {
  let state = { ...currentLedger };
  const dateStr = executionDate || new Date().toISOString().split('T')[0];
  let cashReleased = 0;
  let cashDeployed = 0;
  let executedCount = 0;

  // 1. Process SELLS and trims first to release cash
  const sellOrders = ordersToCommit.filter((o) => o.signalType === 'SELL' || (o.deltaQty < 0 && o.signalType !== 'PARK TO GOLDBEES'));
  for (const order of sellOrders) {
    const existing = state.holdings.find((h) => h.ticker.toUpperCase() === order.ticker.toUpperCase());
    if (existing) {
      const qtyToSell = Math.abs(order.deltaQty);
      const sellPrice = order.executionPrice;
      const proceeds = qtyToSell * sellPrice;
      state = sellOrTrimPosition(
        state,
        existing.id,
        qtyToSell,
        sellPrice,
        order.notes || 'Wednesday Rebalance Execution',
        dateStr
      );
      cashReleased += proceeds;
      executedCount++;
    }
  }

  // 2. Process BUYS and overweight adds
  const buyOrders = ordersToCommit.filter((o) => o.signalType === 'BUY' || (o.deltaQty > 0 && o.signalType !== 'PARK TO GOLDBEES'));
  for (const order of buyOrders) {
    const buyQty = Math.abs(order.deltaQty);
    const buyPrice = order.executionPrice;
    state = addManualPosition(state, {
      ticker: order.ticker,
      name: order.name,
      assetClass: order.assetClass,
      entryDate: dateStr,
      quantity: buyQty,
      fillPrice: buyPrice,
    });
    cashDeployed += buyQty * buyPrice;
    executedCount++;
  }

  // 3. Process GOLDBEES Parking orders
  const goldOrders = ordersToCommit.filter((o) => o.signalType === 'PARK TO GOLDBEES');
  for (const order of goldOrders) {
    const qty = Math.abs(order.deltaQty);
    if (qty > 0) {
      state = addManualPosition(state, {
        ticker: 'GOLDBEES',
        name: 'Nippon India ETF Gold BeES',
        assetClass: 'GOLDBEES',
        entryDate: dateStr,
        quantity: qty,
        fillPrice: order.executionPrice,
        sector: 'Defensive Safe Haven',
      });
      cashDeployed += qty * order.executionPrice;
      executedCount++;
    }
  }

  state.lastRebalancedAt = new Date().toISOString();
  savePortfolioLedger(state);

  return {
    updatedLedger: state,
    executedCount,
    cashReleased,
    cashDeployed,
  };
}

export interface TradebookTransaction {
  id: string;
  date: string;
  type: 'BUY' | 'ADD LOT' | 'SELL' | 'TRIM';
  ticker: string;
  name: string;
  assetClass: 'EQUITY' | 'GOLDBEES' | 'DEFENSIVE';
  quantity: number;
  price: number;
  tradeValue: number;
  realizedPnL?: number;
  realizedPnLPct?: number;
  reason?: string;
  status: 'ACTIVE LOT' | 'CLOSED REALIZED';
}

/**
 * Generate a complete chronological Tradebook Audit Trail of all individual lots and closed trades
 */
export function getAllTradebookTransactions(ledger: PortfolioLedgerState): TradebookTransaction[] {
  const transactions: TradebookTransaction[] = [];

  // 1. Ingest all buy lots from active holdings
  ledger.holdings.forEach((h) => {
    const lots = h.lots && h.lots.length > 0
      ? h.lots
      : [{ id: `lot_${h.id}`, date: h.entryDate, quantity: h.quantity, price: h.avgCostPrice }];

    lots.forEach((lot, idx) => {
      transactions.push({
        id: lot.id || `active_lot_${h.id}_${idx}`,
        date: lot.date || h.entryDate,
        type: idx === 0 ? 'BUY' : 'ADD LOT',
        ticker: h.ticker,
        name: h.name,
        assetClass: h.assetClass,
        quantity: lot.quantity,
        price: lot.price,
        tradeValue: Number((lot.quantity * lot.price).toFixed(2)),
        status: 'ACTIVE LOT',
      });
    });
  });

  // 2. Ingest all historical closed positions (both entry and exit legs)
  ledger.closedPositions.forEach((c) => {
    // Initial buy leg
    transactions.push({
      id: `closed_buy_${c.id}`,
      date: c.entryDate,
      type: 'BUY',
      ticker: c.ticker,
      name: c.name,
      assetClass: c.assetClass,
      quantity: c.quantity,
      price: c.buyPrice,
      tradeValue: Number((c.quantity * c.buyPrice).toFixed(2)),
      status: 'CLOSED REALIZED',
      reason: 'Historical Position Entry',
    });

    // Exit sell leg
    transactions.push({
      id: `closed_sell_${c.id}`,
      date: c.exitDate,
      type: 'SELL',
      ticker: c.ticker,
      name: c.name,
      assetClass: c.assetClass,
      quantity: c.quantity,
      price: c.sellPrice,
      tradeValue: Number((c.quantity * c.sellPrice).toFixed(2)),
      realizedPnL: c.realizedPnL,
      realizedPnLPct: c.realizedPnLPct,
      reason: c.exitReason,
      status: 'CLOSED REALIZED',
    });
  });

  // Sort descending by date, then buys before sells on same date
  return transactions.sort((a, b) => {
    const dateComp = b.date.localeCompare(a.date);
    if (dateComp !== 0) return dateComp;
    return a.type === 'BUY' ? -1 : 1;
  });
}

/**
 * Generate CSV string for all individual lots and tradebook transactions
 */
export function generateTradebookCsv(ledger: PortfolioLedgerState): string {
  const transactions = getAllTradebookTransactions(ledger);
  const headers = [
    'Date',
    'Transaction Type',
    'Ticker',
    'Instrument Name',
    'Asset Class',
    'Quantity',
    'Trade Price (INR)',
    'Trade Value (INR)',
    'Realized PnL (INR)',
    'Realized PnL %',
    'Notes / Reason',
    'Lot Status',
  ];

  const rows = transactions.map((t) => [
    t.date,
    t.type,
    t.ticker,
    `"${t.name.replace(/"/g, '""')}"`,
    t.assetClass,
    t.quantity,
    t.price.toFixed(2),
    t.tradeValue.toFixed(2),
    t.realizedPnL !== undefined ? t.realizedPnL.toFixed(2) : '',
    t.realizedPnLPct !== undefined ? `${t.realizedPnLPct.toFixed(2)}%` : '',
    `"${(t.reason || '').replace(/"/g, '""')}"`,
    t.status,
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/**
 * Export complete portfolio ledger state as a JSON backup
 */
export function exportLedgerBackupJson(ledger: PortfolioLedgerState): string {
  return JSON.stringify(
    {
      exportedAt: new Date().toISOString(),
      appVersion: 'Moneta Momentum OS v2.0',
      schema: 'moneta_portfolio_ledger_full_v1',
      ledger,
    },
    null,
    2
  );
}

/**
 * Parse and validate an uploaded portfolio ledger JSON file
 */
export function parseAndValidateLedgerJson(jsonStr: string): {
  success: boolean;
  ledger?: PortfolioLedgerState;
  error?: string;
} {
  try {
    const parsed = JSON.parse(jsonStr);
    const rawLedger = parsed.ledger || parsed;
    if (!rawLedger || !Array.isArray(rawLedger.holdings)) {
      return { success: false, error: 'Invalid JSON format: missing holdings array.' };
    }

    const validated: PortfolioLedgerState = {
      portfolioId: rawLedger.portfolioId || 'imported_portfolio',
      availableCash: typeof rawLedger.availableCash === 'number' ? rawLedger.availableCash : 50000,
      totalCapitalDeployed: typeof rawLedger.totalCapitalDeployed === 'number' ? rawLedger.totalCapitalDeployed : 1000000,
      holdings: rawLedger.holdings.map((h: any, idx: number) => ({
        id: h.id || `hold_imported_${idx}`,
        ticker: String(h.ticker || 'UNKNOWN').toUpperCase(),
        name: String(h.name || h.ticker || 'Unknown Asset'),
        assetClass: h.assetClass === 'GOLDBEES' ? 'GOLDBEES' : 'EQUITY',
        entryDate: h.entryDate || new Date().toISOString().split('T')[0],
        quantity: Number(h.quantity) || 1,
        avgCostPrice: Number(h.avgCostPrice) || Number(h.price) || 100,
        currentPrice: Number(h.currentPrice) || Number(h.avgCostPrice) || 100,
        lastClosePrice: Number(h.lastClosePrice) || Number(h.currentPrice) || 100,
        sector: h.sector || 'General',
        lots: Array.isArray(h.lots) && h.lots.length > 0
          ? h.lots.map((l: any, lIdx: number) => ({
              id: l.id || `lot_${idx}_${lIdx}`,
              date: l.date || h.entryDate || new Date().toISOString().split('T')[0],
              quantity: Number(l.quantity) || h.quantity,
              price: Number(l.price) || h.avgCostPrice,
            }))
          : [
              {
                id: `lot_${idx}_0`,
                date: h.entryDate || new Date().toISOString().split('T')[0],
                quantity: Number(h.quantity) || 1,
                price: Number(h.avgCostPrice) || 100,
              },
            ],
        notes: h.notes,
      })),
      closedPositions: Array.isArray(rawLedger.closedPositions)
        ? rawLedger.closedPositions.map((c: any, cIdx: number) => ({
            id: c.id || `closed_imported_${cIdx}`,
            ticker: String(c.ticker || 'UNKNOWN').toUpperCase(),
            name: String(c.name || c.ticker || 'Unknown'),
            assetClass: c.assetClass === 'GOLDBEES' ? 'GOLDBEES' : 'EQUITY',
            entryDate: c.entryDate || '2026-01-01',
            exitDate: c.exitDate || new Date().toISOString().split('T')[0],
            holdingDays: Number(c.holdingDays) || 30,
            quantity: Number(c.quantity) || 1,
            buyPrice: Number(c.buyPrice) || 100,
            sellPrice: Number(c.sellPrice) || 100,
            realizedPnL: Number(c.realizedPnL) || 0,
            realizedPnLPct: Number(c.realizedPnLPct) || 0,
            exitReason: c.exitReason || 'Imported Closed Position',
          }))
        : [],
      lastRebalancedAt: rawLedger.lastRebalancedAt,
    };

    return { success: true, ledger: validated };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to parse JSON file' };
  }
}
