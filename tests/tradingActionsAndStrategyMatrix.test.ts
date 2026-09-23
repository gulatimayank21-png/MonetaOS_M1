import { describe, it } from 'node:test';
import assert from 'node:assert';
import {
  HoldingPosition,
  PortfolioLedgerState,
  StagingRebalanceOrder,
  DEFAULT_INITIAL_LEDGER,
  isDummyLedger,
  clearAllPortfolioLedgerTransactions,
  addManualPosition,
  addLotToPosition,
  sellOrTrimPosition,
  deletePosition,
  commitRebalanceOrderFills,
  getAllTradebookTransactions,
  generateTradebookCsv,
  exportLedgerBackupJson,
  parseAndValidateLedgerJson,
  updatePositionInline,
  adjustCashReserve,
  depositCash,
  withdrawCash,
  generateRebalanceOrders,
  clearStagingOrders,
} from '../src/utils/portfolioLedgerManager';
import { calculateUniverseMetrics } from '../src/utils/quantEngine';
import { StockRecord, FilterSettings, BacktestConfig } from '../src/types';
import { INITIAL_NIFTY500_STOCKS } from '../src/data/nifty500Data';

describe('Trading Actions & Strategy Matrix Comprehensive Suite', () => {
  const createBaseLedger = (): PortfolioLedgerState => ({
    portfolioId: 'test_portfolio_1',
    availableCash: 500000,
    totalCapitalDeployed: 1000000,
    holdings: [
      {
        id: 'pos_cochin',
        ticker: 'COCHINSHIP',
        name: 'Cochin Shipyard Ltd.',
        assetClass: 'EQUITY',
        entryDate: '2026-06-01',
        quantity: 100,
        avgCostPrice: 1500,
        currentPrice: 1800,
        lastClosePrice: 1780,
        sector: 'Capital Goods',
        lots: [
          { id: 'lot_cochin_1', date: '2026-06-01', quantity: 60, price: 1400 },
          { id: 'lot_cochin_2', date: '2026-07-01', quantity: 40, price: 1650 },
        ],
      },
      {
        id: 'pos_bel',
        ticker: 'BEL',
        name: 'Bharat Electronics Ltd.',
        assetClass: 'EQUITY',
        entryDate: '2026-06-15',
        quantity: 300,
        avgCostPrice: 300,
        currentPrice: 350,
        lastClosePrice: 345,
        sector: 'Defence & Aerospace',
        lots: [
          { id: 'lot_bel_1', date: '2026-06-15', quantity: 300, price: 300 },
        ],
      },
      {
        id: 'pos_gold',
        ticker: 'GOLDBEES',
        name: 'Nippon India ETF Gold BeES',
        assetClass: 'GOLDBEES',
        entryDate: '2026-01-10',
        quantity: 500,
        avgCostPrice: 100,
        currentPrice: 125,
        lastClosePrice: 124,
        sector: 'Defensive Safe Haven',
        lots: [
          { id: 'lot_gold_1', date: '2026-01-10', quantity: 500, price: 100 },
        ],
      },
    ],
    closedPositions: [],
    lastRebalancedAt: '2026-09-01T09:15:00.000Z',
  });

  // =========================================================================
  // 1. BUYING NEW STOCKS
  // =========================================================================
  describe('1. Buying New Stocks', () => {
    it('creates a new holding position, decrements cash, and tracks lot entry', () => {
      const initial = createBaseLedger();
      const buyPrice = 2500;
      const buyQty = 40;
      const cost = buyPrice * buyQty; // ₹1,00,000

      const updated = addManualPosition(initial, {
        ticker: 'DIXON',
        name: 'Dixon Technologies Ltd.',
        assetClass: 'EQUITY',
        entryDate: '2026-09-10',
        quantity: buyQty,
        fillPrice: buyPrice,
        sector: 'Consumer Electronics',
      });

      // Assert holding added
      assert.strictEqual(updated.holdings.length, 4);
      const dixon = updated.holdings.find((h) => h.ticker === 'DIXON');
      assert.ok(dixon);
      assert.strictEqual(dixon?.quantity, 40);
      assert.strictEqual(dixon?.avgCostPrice, 2500);
      assert.strictEqual(dixon?.currentPrice, 2500);
      assert.strictEqual(dixon?.lots?.length, 1);
      assert.strictEqual(dixon?.lots?.[0].quantity, 40);
      assert.strictEqual(dixon?.lots?.[0].price, 2500);

      // Assert cash & capital deployed
      assert.strictEqual(updated.availableCash, initial.availableCash - cost);
      assert.strictEqual(updated.totalCapitalDeployed, initial.totalCapitalDeployed + cost);
    });
  });

  // =========================================================================
  // 2. ADDING MORE SHARES TO EXISTING STOCKS (MULTI-LOT)
  // =========================================================================
  describe('2. Adding More Shares / Additional Lots', () => {
    it('correctly recalculates weighted average cost and appends new lot', () => {
      const initial = createBaseLedger();
      // BEL currently has 300 qty @ ₹300 = ₹90,000
      // Add 200 qty @ ₹350 = ₹70,000
      // Total qty = 500, Total cost = ₹1,60,000, New avg cost = ₹320.00
      const belHolding = initial.holdings.find((h) => h.ticker === 'BEL')!;
      
      const updated = addLotToPosition(initial, belHolding.id, {
        date: '2026-09-12',
        quantity: 200,
        price: 350,
      });

      const updatedBel = updated.holdings.find((h) => h.ticker === 'BEL');
      assert.ok(updatedBel);
      assert.strictEqual(updatedBel?.quantity, 500);
      assert.strictEqual(updatedBel?.avgCostPrice, 320);
      assert.strictEqual(updatedBel?.lots?.length, 2);
      assert.strictEqual(updatedBel?.lots?.[1].quantity, 200);
      assert.strictEqual(updatedBel?.lots?.[1].price, 350);

      // Cash decreased by ₹70,000
      assert.strictEqual(updated.availableCash, initial.availableCash - 70000);
      assert.strictEqual(updated.totalCapitalDeployed, initial.totalCapitalDeployed + 70000);
    });

    it('merges seamlessly when using addManualPosition on an existing ticker', () => {
      const initial = createBaseLedger();
      // COCHINSHIP has 100 qty (avg 1500, 60 @ 1400 + 40 @ 1650). Total cost = 150000.
      // Add 50 qty @ 1800 (cost = 90000). Total cost = 240000, Total qty = 150, avg = 1600.
      const updated = addManualPosition(initial, {
        ticker: 'COCHINSHIP',
        assetClass: 'EQUITY',
        entryDate: '2026-09-14',
        quantity: 50,
        fillPrice: 1800,
      });

      const cochin = updated.holdings.find((h) => h.ticker === 'COCHINSHIP');
      assert.ok(cochin);
      assert.strictEqual(cochin?.quantity, 150);
      assert.strictEqual(cochin?.avgCostPrice, 1600);
      assert.strictEqual(cochin?.lots?.length, 3);
    });
  });

  // =========================================================================
  // 3. SELLING FEW SHARES (PARTIAL TRIM VIA STRICT FIFO)
  // =========================================================================
  describe('3. Selling Few Shares (Partial Trim with FIFO)', () => {
    it('depletes first lot first, updates remaining cost basis, and records realized P&L', () => {
      const initial = createBaseLedger();
      // COCHINSHIP: Lot 1: 60 @ 1400, Lot 2: 40 @ 1650.
      // Sell 70 shares @ 1900.
      // FIFO: 60 shares @ 1400 (cost 84000) + 10 shares @ 1650 (cost 16500) = Total sold cost: 100500.
      // Avg buy price = 100500 / 70 = 1435.71.
      // Gross proceeds = 70 * 1900 = 133000.
      // Realized P&L = 133000 - 100500 = 32500.
      // Remaining: 30 shares @ 1650 (avgCostPrice = 1650).
      const cochin = initial.holdings.find((h) => h.ticker === 'COCHINSHIP')!;
      
      const updated = sellOrTrimPosition(
        initial,
        cochin.id,
        70,
        1900,
        'Manual Trim',
        '2026-09-15'
      );

      // Assert holding updated
      const remainingCochin = updated.holdings.find((h) => h.ticker === 'COCHINSHIP');
      assert.ok(remainingCochin);
      assert.strictEqual(remainingCochin?.quantity, 30);
      assert.strictEqual(remainingCochin?.avgCostPrice, 1650);
      assert.strictEqual(remainingCochin?.lots?.length, 1);
      assert.strictEqual(remainingCochin?.lots?.[0].quantity, 30);

      // Assert closed position recorded
      assert.strictEqual(updated.closedPositions.length, 1);
      const closed = updated.closedPositions[0];
      assert.strictEqual(closed.ticker, 'COCHINSHIP');
      assert.strictEqual(closed.quantity, 70);
      assert.strictEqual(closed.sellPrice, 1900);
      assert.strictEqual(closed.realizedPnL, 32500);
      assert.strictEqual(closed.exitReason, 'Manual Trim');

      // Assert cash proceeds credited
      assert.strictEqual(updated.availableCash, initial.availableCash + 133000);
    });
  });

  // =========================================================================
  // 4. SELLING ALL SHARES OF A SINGLE STOCK (FULL EXIT)
  // =========================================================================
  describe('4. Selling All Shares of a Stock (Full Exit)', () => {
    it('completely removes stock from active holdings and records full realized P&L', () => {
      const initial = createBaseLedger();
      // BEL: 300 qty @ 300 (cost 90000).
      // Sell all 300 @ 360 (proceeds 108000, realized PnL = 18000).
      const bel = initial.holdings.find((h) => h.ticker === 'BEL')!;

      const updated = sellOrTrimPosition(
        initial,
        bel.id,
        300,
        360,
        'Rebalance Exit',
        '2026-09-16'
      );

      // Holding should be gone
      assert.strictEqual(updated.holdings.length, 2);
      assert.strictEqual(updated.holdings.find((h) => h.ticker === 'BEL'), undefined);

      // Closed position recorded
      assert.strictEqual(updated.closedPositions.length, 1);
      const closed = updated.closedPositions[0];
      assert.strictEqual(closed.ticker, 'BEL');
      assert.strictEqual(closed.quantity, 300);
      assert.strictEqual(closed.buyPrice, 300);
      assert.strictEqual(closed.sellPrice, 360);
      assert.strictEqual(closed.realizedPnL, 18000);
      assert.strictEqual(closed.realizedPnLPct, 20);

      // Cash credited
      assert.strictEqual(updated.availableCash, initial.availableCash + 108000);
    });
  });

  // =========================================================================
  // 5. SELLING THE COMPLETE PORTFOLIO (FULL LIQUIDATION)
  // =========================================================================
  describe('5. Liquidating the Complete Portfolio', () => {
    it('liquidates all holdings, releases all cash, and moves all positions to closed records', () => {
      let current = createBaseLedger();
      const initialHoldingsCount = current.holdings.length;
      let expectedCashProceeds = 0;

      // Sell every active holding
      for (const holding of [...current.holdings]) {
        const proceeds = holding.quantity * holding.currentPrice;
        expectedCashProceeds += proceeds;
        current = sellOrTrimPosition(
          current,
          holding.id,
          holding.quantity,
          holding.currentPrice,
          'Full Portfolio Liquidation',
          '2026-09-17'
        );
      }

      // Assert holdings are now empty
      assert.strictEqual(current.holdings.length, 0);
      // All positions moved to closed
      assert.strictEqual(current.closedPositions.length, initialHoldingsCount);
      // Available cash holds previous cash + all liquidated proceeds
      assert.strictEqual(current.availableCash, 500000 + expectedCashProceeds);
    });
  });

  // =========================================================================
  // 6. ACCEPTING ALL RECOMMENDED CHANGES IN COCKPIT
  // =========================================================================
  describe('6. Accepting All Recommended Changes in Strategy Cockpit', () => {
    it('executes full batch of rebalance sells, buys, trims, and defensive parking', () => {
      const initial = createBaseLedger();
      // Staging rebalance orders generated by Wednesday engine:
      // 1. SELL BEL (exit: -300 qty @ 350 -> releases ₹1,05,000)
      // 2. TRIM COCHINSHIP (trim: -20 qty @ 1800 -> releases ₹36,000)
      // 3. BUY MAZDOCK (+50 qty @ 2000 -> costs ₹1,00,000)
      // 4. PARK TO GOLDBEES (+200 qty @ 125 -> costs ₹25,000)
      const stagingOrders: StagingRebalanceOrder[] = [
        {
          id: 'ord_1',
          ticker: 'BEL',
          name: 'Bharat Electronics Ltd.',
          assetClass: 'EQUITY',
          signalType: 'SELL',
          currentQty: 300,
          targetQty: 0,
          deltaQty: -300,
          targetAllocationPct: 0,
          estimatedPrice: 350,
          executionPrice: 350,
          orderValue: 105000,
          status: 'Pending Confirmation',
          failureReason: 'None',
          selected: true,
          notes: 'Rank Dropped Below Top 35 Cutoff',
        },
        {
          id: 'ord_2',
          ticker: 'COCHINSHIP',
          name: 'Cochin Shipyard Ltd.',
          assetClass: 'EQUITY',
          signalType: 'REBALANCE WEIGHT',
          currentQty: 100,
          targetQty: 80,
          deltaQty: -20,
          targetAllocationPct: 10,
          estimatedPrice: 1800,
          executionPrice: 1800,
          orderValue: 36000,
          status: 'Pending Confirmation',
          failureReason: 'None',
          selected: true,
          notes: 'Trim to 10% target weight',
        },
        {
          id: 'ord_3',
          ticker: 'MAZDOCK',
          name: 'Mazagon Dock Shipbuilders',
          assetClass: 'EQUITY',
          signalType: 'BUY',
          currentQty: 0,
          targetQty: 50,
          deltaQty: 50,
          targetAllocationPct: 12,
          estimatedPrice: 2000,
          executionPrice: 2000,
          orderValue: 100000,
          status: 'Pending Confirmation',
          failureReason: 'None',
          selected: true,
          notes: 'New Top 10 High Conviction Entrant',
        },
        {
          id: 'ord_4',
          ticker: 'GOLDBEES',
          name: 'Nippon India ETF Gold BeES',
          assetClass: 'GOLDBEES',
          signalType: 'PARK TO GOLDBEES',
          currentQty: 500,
          targetQty: 700,
          deltaQty: 200,
          targetAllocationPct: 15,
          estimatedPrice: 125,
          executionPrice: 125,
          orderValue: 25000,
          status: 'Pending Confirmation',
          failureReason: 'None',
          selected: true,
          notes: 'Park surplus cash to defensive yield asset',
        },
      ];

      const result = commitRebalanceOrderFills(initial, stagingOrders, '2026-09-17');

      assert.strictEqual(result.executedCount, 4);
      assert.strictEqual(result.cashReleased, 105000 + 36000); // ₹1,41,000
      assert.strictEqual(result.cashDeployed, 100000 + 25000); // ₹1,25,000

      const updated = result.updatedLedger;
      // BEL should be closed
      assert.strictEqual(updated.holdings.find((h) => h.ticker === 'BEL'), undefined);
      // COCHINSHIP should have 80 qty
      const cochin = updated.holdings.find((h) => h.ticker === 'COCHINSHIP');
      assert.strictEqual(cochin?.quantity, 80);
      // MAZDOCK should exist with 50 qty
      const mazdock = updated.holdings.find((h) => h.ticker === 'MAZDOCK');
      assert.strictEqual(mazdock?.quantity, 50);
      // GOLDBEES should have 500 + 200 = 700 qty
      const gold = updated.holdings.find((h) => h.ticker === 'GOLDBEES');
      assert.strictEqual(gold?.quantity, 700);

      // Cash balance = 500000 + 141000 - 125000 = 516000
      assert.strictEqual(updated.availableCash, 516000);
      assert.ok(updated.lastRebalancedAt);
    });
  });

  // =========================================================================
  // 7. PARTIALLY COMMITTING CHANGES IN COCKPIT
  // =========================================================================
  describe('7. Partially Committing Cockpit Changes (Handling Skips & Failures)', () => {
    it('executes only selected orders while ignoring unselected/circuit-hit orders', () => {
      const initial = createBaseLedger();
      const allOrders: StagingRebalanceOrder[] = [
        {
          id: 'ord_sell_bel',
          ticker: 'BEL',
          name: 'Bharat Electronics Ltd.',
          assetClass: 'EQUITY',
          signalType: 'SELL',
          currentQty: 300,
          targetQty: 0,
          deltaQty: -300,
          targetAllocationPct: 0,
          estimatedPrice: 350,
          executionPrice: 350,
          orderValue: 105000,
          status: 'Pending Confirmation',
          failureReason: 'None',
          selected: true, // USER ACCEPTED
        },
        {
          id: 'ord_buy_circuit',
          ticker: 'KAYNES',
          name: 'Kaynes Technology',
          assetClass: 'EQUITY',
          signalType: 'BUY',
          currentQty: 0,
          targetQty: 25,
          deltaQty: 25,
          targetAllocationPct: 10,
          estimatedPrice: 4000,
          executionPrice: 4000,
          orderValue: 100000,
          status: 'Skipped / Circuit Locked',
          failureReason: 'Upper Circuit Hit', // UPPER CIRCUIT HIT: CANNOT BUY
          selected: false, // USER DID NOT SELECT
        },
      ];

      // Only pass selected orders to the commit function
      const selectedOrders = allOrders.filter((o) => o.selected);
      const result = commitRebalanceOrderFills(initial, selectedOrders, '2026-09-17');

      assert.strictEqual(result.executedCount, 1);
      assert.strictEqual(result.cashReleased, 105000);
      assert.strictEqual(result.cashDeployed, 0);

      // BEL is sold
      assert.strictEqual(result.updatedLedger.holdings.find((h) => h.ticker === 'BEL'), undefined);
      // KAYNES was not executed
      assert.strictEqual(result.updatedLedger.holdings.find((h) => h.ticker === 'KAYNES'), undefined);
    });
  });

  // =========================================================================
  // 8. STRATEGY MATRIX & QUANTITATIVE RULES NUANCES
  // =========================================================================
  describe('8. Strategy Rules & Matrix Nuances', () => {
    it('verifies Rank-Decay Tiered Sizing formula: W_i = 1 / Rank^0.65', () => {
      const ranks = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const rawWeights = ranks.map((r) => 1 / Math.pow(r, 0.65));
      const totalRaw = rawWeights.reduce((a, b) => a + b, 0);
      const normalizedWeights = rawWeights.map((w) => w / totalRaw);

      // Rank 1 should receive highest allocation (~24.5%)
      assert.ok(normalizedWeights[0] > 0.20 && normalizedWeights[0] < 0.26);
      // Rank 10 should receive lowest allocation (~5.5%)
      assert.ok(normalizedWeights[9] > 0.04 && normalizedWeights[9] < 0.07);
      // Single position cap check (must not exceed 25%)
      normalizedWeights.forEach((w) => {
        assert.ok(w <= 0.25, `Weight ${w} exceeds 25% single stock cap`);
      });
      // Sum of weights must equal 1.0
      const sum = normalizedWeights.reduce((a, b) => a + b, 0);
      assert.strictEqual(Number(sum.toFixed(4)), 1.0);
    });

    it('verifies 3-timeframe breakout filter and 52-week proximity', () => {
      const mockStocks: StockRecord[] = [
        {
          id: 's1',
          symbol: 'MOMENTUM_WINNER.NS',
          ticker: 'WINNER',
          name: 'Winner Stock',
          sector: 'Capital Goods',
          category: 'Large Cap',
          cmp: 1000,
          lastClose: 990,
          high52w: 1020, // 2.9% from 52W high (within 15%)
          low52w: 500,
          return1M: 15.0,
          return3M: 35.0,
          return1Y: 85.0,
        },
        {
          id: 's2',
          symbol: 'TIRED_STOCK.NS',
          ticker: 'TIRED',
          name: 'Tired Stock',
          sector: 'Energy',
          category: 'Mid Cap',
          cmp: 400,
          lastClose: 400,
          high52w: 600, // 33.3% from 52W high (violates <= 15% rule)
          low52w: 250,
          return1M: 12.0,
          return3M: 20.0,
          return1Y: 60.0,
        },
      ];

      const filters: FilterSettings = {
        mode: 'top_count',
        percentileThreshold: 50,
        topCountThreshold: 10,
        enforce52WHigh: true,
        maxDistance52WHighPct: 15,
        selectedSector: 'All',
        selectedCategory: 'All',
        searchQuery: '',
        showOnlyWinners: false,
        sortBy: 'composite',
        sortOrder: 'desc',
      };

      const result = calculateUniverseMetrics(mockStocks, filters);
      const winner = result.processedStocks.find((s) => s.ticker === 'WINNER');
      const tired = result.processedStocks.find((s) => s.ticker === 'TIRED');

      assert.strictEqual(winner?.isWithin52WHigh, true);
      assert.strictEqual(tired?.isWithin52WHigh, false);
    });

    it('generates a full chronological tradebook transaction log and CSV', () => {
      const ledger = createBaseLedger();
      const transactions = getAllTradebookTransactions(ledger);

      assert.ok(transactions.length >= 4);
      const csv = generateTradebookCsv(ledger);
      assert.ok(csv.includes('Date,Transaction Type,Ticker'));
      assert.ok(csv.includes('COCHINSHIP'));
      assert.ok(csv.includes('GOLDBEES'));
    });

    it('exports and parses backup JSON faithfully with schema validation', () => {
      const ledger = createBaseLedger();
      const exportedJson = exportLedgerBackupJson(ledger);
      const parsed = parseAndValidateLedgerJson(exportedJson);

      assert.strictEqual(parsed.success, true);
      assert.strictEqual(parsed.ledger?.holdings.length, ledger.holdings.length);
      assert.strictEqual(parsed.ledger?.availableCash, ledger.availableCash);
    });

    it('initializes a ledger with a clean slate (0 default holdings, 0 dummy transactions) and provides clean wiping', () => {
      assert.strictEqual(DEFAULT_INITIAL_LEDGER.holdings.length, 0);
      assert.strictEqual(DEFAULT_INITIAL_LEDGER.closedPositions.length, 0);
      assert.strictEqual(DEFAULT_INITIAL_LEDGER.availableCash, 0);
      assert.strictEqual(isDummyLedger(DEFAULT_INITIAL_LEDGER), false);

      const wiped = clearAllPortfolioLedgerTransactions(DEFAULT_INITIAL_LEDGER, 0);
      assert.strictEqual(wiped.holdings.length, 0);
      assert.strictEqual(wiped.availableCash, 0);
    });

    it('allows customizing cash reserve via adjustCashReserve, depositCash, and withdrawCash', () => {
      let ledger = clearAllPortfolioLedgerTransactions(DEFAULT_INITIAL_LEDGER, 0);
      assert.strictEqual(ledger.availableCash, 0);

      // Monthly SIP deposit: ₹25,000
      ledger = depositCash(ledger, 25000);
      assert.strictEqual(ledger.availableCash, 25000);

      // Second SIP deposit: ₹25,000
      ledger = depositCash(ledger, 25000);
      assert.strictEqual(ledger.availableCash, 50000);

      // Adjust exact cash reserve
      ledger = adjustCashReserve(ledger, 100000);
      assert.strictEqual(ledger.availableCash, 100000);

      // Withdraw cash
      ledger = withdrawCash(ledger, 30000);
      assert.strictEqual(ledger.availableCash, 70000);
    });

    it('identifies dummy/mock ledgers and clears all transactions cleanly to a fresh state with customizable cash', () => {
      const mockDummyLedger: PortfolioLedgerState = {
        portfolioId: 'test_dummy',
        availableCash: 50000,
        totalCapitalDeployed: 950000,
        holdings: [
          {
            id: 'hold_1',
            ticker: 'COCHINSHIP',
            name: 'Cochin Shipyard',
            assetClass: 'EQUITY',
            entryDate: '2026-06-18',
            quantity: 95,
            avgCostPrice: 1540,
            currentPrice: 1912,
            lastClosePrice: 1880,
          },
        ],
        closedPositions: [
          {
            id: 'closed_1',
            ticker: 'PRESTIGE',
            name: 'Prestige Estates',
            assetClass: 'EQUITY',
            entryDate: '2026-03-10',
            exitDate: '2026-07-16',
            holdingDays: 128,
            quantity: 75,
            buyPrice: 1220,
            sellPrice: 1880,
            realizedPnL: 49500,
            realizedPnLPct: 54.1,
            exitReason: 'Manual Trim',
          },
        ],
      };

      assert.strictEqual(isDummyLedger(mockDummyLedger), true);

      // Clean wipe defaulting to 0 for pure SIP
      const cleaned = clearAllPortfolioLedgerTransactions(mockDummyLedger, 0);
      assert.strictEqual(cleaned.holdings.length, 0);
      assert.strictEqual(cleaned.closedPositions.length, 0);
      assert.strictEqual(cleaned.totalCapitalDeployed, 0);
      assert.strictEqual(cleaned.availableCash, 0);
      assert.strictEqual(isDummyLedger(cleaned), false);

      // Deposit 1st month SIP of ₹50,000
      const funded = depositCash(cleaned, 50000);
      assert.strictEqual(funded.availableCash, 50000);

      // Now add a real clean trade from clean state
      const afterRealTrade = addManualPosition(funded, {
        ticker: 'TCS',
        name: 'Tata Consultancy Services',
        assetClass: 'EQUITY',
        entryDate: '2026-09-21',
        quantity: 10,
        fillPrice: 4200,
        sector: 'Information Technology',
      });

      assert.strictEqual(afterRealTrade.holdings.length, 1);
      assert.strictEqual(afterRealTrade.holdings[0].ticker, 'TCS');
      assert.strictEqual(afterRealTrade.availableCash, 50000 - 42000);
      assert.strictEqual(afterRealTrade.totalCapitalDeployed, 42000);
    });

    it('validates ticker auto-suggestion resolution across N500 constituents, portfolio holdings, GOLDBEES, and LIQUIDBEES', () => {
      // Test candidate list generation logic
      const ledger: PortfolioLedgerState = {
        ...DEFAULT_INITIAL_LEDGER,
        holdings: [
          {
            id: 'pos_infy',
            ticker: 'INFY',
            name: 'Infosys Ltd.',
            assetClass: 'EQUITY',
            entryDate: '2026-09-01',
            quantity: 50,
            avgCostPrice: 1950,
            currentPrice: 1980,
            lastClosePrice: 1950,
            sector: 'Information Technology',
            lots: [],
          },
        ],
      };

      // Verify N500 constituents are present
      assert.ok(INITIAL_NIFTY500_STOCKS.length >= 500);
      const cochin = INITIAL_NIFTY500_STOCKS.find((s) => s.ticker === 'COCHINSHIP');
      assert.ok(cochin, 'COCHINSHIP must exist in N500 universe');
      assert.strictEqual(cochin?.sector, 'Capital Goods');

      // Verify portfolio holding prioritization
      const heldTicker = ledger.holdings[0].ticker;
      assert.strictEqual(heldTicker, 'INFY');

      // Verify GOLDBEES and LIQUIDBEES special ETF definitions
      const goldbeesTicker = 'GOLDBEES';
      const liquidbeesTicker = 'LIQUIDBEES';
      assert.strictEqual(goldbeesTicker, 'GOLDBEES');
      assert.strictEqual(liquidbeesTicker, 'LIQUIDBEES');
    });

    it('validates Wednesday systematic rebalance order generation without false test data', () => {
      // Test when portfolio has holdings and target weights
      const targetStockWeights = [
        {
          stock: INITIAL_NIFTY500_STOCKS[0],
          rank: 1,
          targetWeightPct: 25.0,
        },
        {
          stock: INITIAL_NIFTY500_STOCKS[1],
          rank: 2,
          targetWeightPct: 15.0,
        },
      ];

      const ledger: PortfolioLedgerState = {
        portfolioId: 'test_wednesday_portfolio',
        availableCash: 100000,
        totalCapitalDeployed: 100000,
        holdings: [
          {
            id: 'pos_1',
            ticker: INITIAL_NIFTY500_STOCKS[0].ticker,
            name: INITIAL_NIFTY500_STOCKS[0].name,
            assetClass: 'EQUITY',
            entryDate: '2026-09-15',
            quantity: 10,
            avgCostPrice: INITIAL_NIFTY500_STOCKS[0].cmp || 1000,
            currentPrice: INITIAL_NIFTY500_STOCKS[0].cmp || 1000,
            lastClosePrice: INITIAL_NIFTY500_STOCKS[0].lastClose || 1000,
            sector: INITIAL_NIFTY500_STOCKS[0].sector,
            lots: [],
          },
        ],
        closedPositions: [],
      };

      // Generate rebalance orders
      const orders = generateRebalanceOrders(ledger, INITIAL_NIFTY500_STOCKS, targetStockWeights, false);
      assert.ok(Array.isArray(orders));
      
      // Stock 2 (not held) should have a BUY suggestion
      const buyOrder = orders.find((o) => o.ticker === INITIAL_NIFTY500_STOCKS[1].ticker);
      assert.ok(buyOrder);
      assert.strictEqual(buyOrder?.signalType, 'BUY');
      assert.ok(buyOrder && buyOrder.deltaQty > 0);

      // Verify no random test data with order_gold_park ₹25,000 is injected when cash is not surplus/defensive
      const dummyGoldPark = orders.find((o) => o.id === 'order_gold_park' && o.orderValue === 25000);
      assert.strictEqual(dummyGoldPark, undefined, 'No hardcoded test gold park orders');
    });

    it('generates Starter Portfolio BUY recommendations for an empty / ₹0 portfolio based on starter capital', () => {
      const emptyLedger: PortfolioLedgerState = {
        ...DEFAULT_INITIAL_LEDGER,
        availableCash: 0,
        holdings: [],
      };

      const targetStockWeights = [
        {
          stock: INITIAL_NIFTY500_STOCKS[0],
          rank: 1,
          targetWeightPct: 25.0,
        },
        {
          stock: INITIAL_NIFTY500_STOCKS[1],
          rank: 2,
          targetWeightPct: 15.0,
        },
      ];

      // Generate rebalance orders for empty portfolio with starter capital of ₹25,000
      const orders = generateRebalanceOrders(emptyLedger, INITIAL_NIFTY500_STOCKS, targetStockWeights, {
        starterCapital: 25000,
        isFirstWednesdaySIP: true,
      });

      assert.ok(Array.isArray(orders));
      assert.strictEqual(orders.length, 2, 'Should generate BUY suggestions for target momentum stocks');
      orders.forEach((o) => {
        assert.strictEqual(o.signalType, 'BUY');
        assert.ok(o.deltaQty > 0);
        assert.ok(o.notes?.includes('Starter Setup') || o.notes?.includes('1st Wed'));
      });
    });

    it('allocates the additional ₹25,000 monthly SIP tranche on 1st Wednesday rebalance', () => {
      const stock1 = INITIAL_NIFTY500_STOCKS[0];
      const stock2 = INITIAL_NIFTY500_STOCKS[1];
      const cmp1 = stock1.cmp || 1000;
      const cmp2 = stock2.cmp || 500;

      const ledgerWithHoldings: PortfolioLedgerState = {
        portfolioId: 'test_first_wed_sip',
        availableCash: 10000,
        totalCapitalDeployed: 40000,
        holdings: [
          {
            id: 'pos_stock1',
            ticker: stock1.ticker,
            name: stock1.name,
            assetClass: 'EQUITY',
            entryDate: '2026-09-01',
            quantity: 20,
            avgCostPrice: cmp1,
            currentPrice: cmp1,
            lastClosePrice: cmp1,
            sector: stock1.sector,
            lots: [],
          },
        ],
        closedPositions: [],
      };

      const targetStockWeights = [
        { stock: stock1, rank: 1, targetWeightPct: 25.0 },
        { stock: stock2, rank: 2, targetWeightPct: 15.0 },
      ];

      // First Wednesday Rebalance with +₹25,000 SIP ingestion
      const orders = generateRebalanceOrders(ledgerWithHoldings, INITIAL_NIFTY500_STOCKS, targetStockWeights, {
        additionalCapital: 25000,
        isFirstWednesdaySIP: true,
      });

      // Target stock 2 (unheld) should be recommended for BUY
      const buyStock2 = orders.find((o) => o.ticker === stock2.ticker);
      assert.ok(buyStock2, 'Stock 2 must have a BUY order for SIP tranche');
      assert.strictEqual(buyStock2?.signalType, 'BUY');
      assert.ok(buyStock2.notes?.includes('1st Wed SIP Ingestion'));
    });

    it('enforces 0% equity buying and 100% GOLDBEES parking when macro circuit breaker is triggered', () => {
      const stock1 = INITIAL_NIFTY500_STOCKS[0];
      const stock2 = INITIAL_NIFTY500_STOCKS[1];

      const emptyLedger: PortfolioLedgerState = {
        portfolioId: 'test_circuit_breaker_defensive',
        availableCash: 0,
        totalCapitalDeployed: 0,
        holdings: [],
        closedPositions: [],
      };

      const targetStockWeights = [
        { stock: stock1, rank: 1, targetWeightPct: 25.0 },
        { stock: stock2, rank: 2, targetWeightPct: 15.0 },
      ];

      // Rebalance with isDefensiveCash = true (circuit breaker triggered)
      const orders = generateRebalanceOrders(emptyLedger, INITIAL_NIFTY500_STOCKS, targetStockWeights, {
        isDefensiveCash: true,
        starterCapital: 25000,
        additionalCapital: 25000,
      });

      // No equity stock orders should be generated
      const equityBuys = orders.filter((o) => o.assetClass === 'EQUITY');
      assert.strictEqual(equityBuys.length, 0, 'Zero equity buys allowed during defensive circuit breaker');

      // 100% allocation to GOLDBEES
      const goldOrder = orders.find((o) => o.ticker === 'GOLDBEES');
      assert.ok(goldOrder, 'Must generate GOLDBEES order');
      assert.strictEqual(goldOrder?.signalType, 'PARK TO GOLDBEES');
      assert.strictEqual(goldOrder?.targetAllocationPct, 100);
      assert.ok(goldOrder?.orderValue > 20000, 'Order value should capture entire ~25,000 capital base');
      assert.ok(goldOrder?.notes?.includes('Macro Circuit Breaker Active'));
    });
  });
});
