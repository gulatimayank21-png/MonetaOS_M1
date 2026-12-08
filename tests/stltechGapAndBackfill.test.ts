import { describe, it } from 'node:test';
import assert from 'node:assert';
import initSqlJs from 'sql.js';
import {
  computeUniverseCandleMetrics,
  computeSymbolHorizonMetrics,
  DailyCandlePoint,
  resolveBroadUniverseSessionDate,
  subtractCalendarDays,
} from '../src/utils/candleMetrics';
import { calculateUniverseMetrics, evaluateUniverseMomentum } from '../src/utils/quantEngine';
import {
  syncLatestDeltas,
  findGappedActiveSymbols,
  getUniverseBaselineMaxDate,
} from '../src/utils/deltaSyncService';
import { buildMarketMatrix, executeRealDataBacktest } from '../src/utils/realDataBacktestEngine';
import { StockRecord } from '../src/types';

function generateTradingSeries(
  startYmd: string,
  count: number,
  priceFn: (idx: number) => number
): DailyCandlePoint[] {
  const out: DailyCandlePoint[] = [];
  let cur = new Date(`${startYmd}T00:00:00Z`);
  while (out.length < count) {
    const day = cur.getUTCDay();
    if (day !== 0 && day !== 6) {
      const px = Number(priceFn(out.length).toFixed(2));
      out.push({
        date: cur.toISOString().slice(0, 10),
        high: Number((px * 1.01).toFixed(2)),
        low: Number((px * 0.99).toFixed(2)),
        close: px,
      });
    }
    cur = new Date(cur.getTime() + 86400000);
  }
  return out;
}

describe('STLTECH Multi-Year Gap Guard, Calendar Lookbacks & Auto-Heal Backfill', () => {
  it('1. Rejects STLTECH when 2024 candles are stitched directly to Dec 2026 candles (no +356% phantom momentum)', () => {
    const map = new Map<string, DailyCandlePoint[]>();

    // Healthy steady-uptrend stock across 2025-11..2026-12 (~265 trading days)
    const healthy = generateTradingSeries('2025-11-25', 265, (i) => 100 + i * 0.4);
    const maxDate = healthy[healthy.length - 1].date;

    for (let k = 1; k <= 12; k++) {
      map.set(
        `HEALTHY${k}`,
        healthy.map((c) => ({ ...c, close: c.close * (1 + k * 0.01), high: c.high * (1 + k * 0.01) }))
      );
    }

    // Replicate exact STLTECH anomaly: ends 2024-09-27 @ ₹126.02, then 4 candles in Dec 2026 falling from 674.65 to 605.30
    const stlOld = generateTradingSeries('2023-09-01', 265, (i) => 165 - i * 0.15);
    const stlDec2026: DailyCandlePoint[] = [
      { date: subtractCalendarDays(maxDate, 5), high: 675, low: 645, close: 674.65 },
      { date: subtractCalendarDays(maxDate, 4), high: 686, low: 661, close: 669.6 },
      { date: subtractCalendarDays(maxDate, 3), high: 669, low: 636, close: 636.15 },
      { date: maxDate, high: 633, low: 604, close: 605.3 },
    ];
    map.set('STLTECH', [...stlOld, ...stlDec2026]);

    // Newly added stock with only 4 candles
    map.set('NEWIPO4', stlDec2026);

    const computed = computeUniverseCandleMetrics(map, maxDate);
    const stlMetric = computed.find((m) => m.ticker === 'STLTECH');
    const newIpoMetric = computed.find((m) => m.ticker === 'NEWIPO4');

    assert.ok(stlMetric, 'STLTECH metric must be returned');
    assert.strictEqual(stlMetric?.hasIncompleteHistory, true, 'STLTECH with 2-year gap must be flagged incomplete');
    assert.strictEqual(stlMetric?.return1M, 0, 'Gapped 1M return must not jump across 2 years');
    assert.strictEqual(stlMetric?.return3M, 0, 'Gapped 3M return must not jump across 2 years');
    assert.strictEqual(stlMetric?.return1Y, 0, 'Gapped 1Y return must not jump across 2 years');
    assert.strictEqual(stlMetric?.high52w, 686, '52W High must strictly scan trailing 365 days');

    assert.strictEqual(newIpoMetric?.hasIncompleteHistory, true, '4-candle new IPO must be flagged incomplete');

    // Feed into quantEngine and confirm STLTECH & NEWIPO4 cannot enter Momentum Universe
    const stocks: StockRecord[] = computed.map((m) => ({
      id: m.ticker.toLowerCase(),
      symbol: m.symbol,
      ticker: m.ticker,
      name: m.ticker,
      sector: 'Telecom',
      category: 'Mid Cap',
      cmp: m.cmp,
      lastClose: m.lastClose,
      high52w: m.high52w,
      low52w: m.low52w,
      return1M: m.return1M,
      return3M: m.return3M,
      return1Y: m.return1Y,
      hasIncompleteHistory: m.hasIncompleteHistory,
      historyGapReason: m.historyGapReason,
    }));

    const evalRes = evaluateUniverseMomentum(stocks);
    assert.strictEqual(evalRes.rankByTicker.get('STLTECH')?.rank, null, 'STLTECH must be disqualified');
    assert.strictEqual(evalRes.rankByTicker.get('NEWIPO4')?.rank, null, 'NEWIPO4 must be disqualified');
    assert.ok(
      !evalRes.rankedStocks.some((s) => s.ticker === 'STLTECH' || s.ticker === 'NEWIPO4'),
      'Incomplete-history stocks must never land in rankedStocks'
    );

    const calc = calculateUniverseMetrics(stocks, {
      mode: 'percentile',
      percentileThreshold: 50,
      topCountThreshold: 50,
      enforce52WHigh: false,
      maxDistance52WHighPct: 15,
      selectedSector: 'ALL',
      selectedCategory: 'ALL',
      searchQuery: '',
      showOnlyWinners: false,
      sortBy: 'composite',
      sortOrder: 'desc',
    });
    const stlProcessed = calc.processedStocks.find((s) => s.ticker === 'STLTECH');
    assert.strictEqual(stlProcessed?.isOverlappingWinner, false);
    assert.strictEqual(stlProcessed?.compositeMomentumScore, 0);
  });

  it('2. Accurately evaluates STLTECH once backfilled with continuous Oct 2026 peak and -40% drawdown', () => {
    // Build continuous 270-day series ending 2026-12-07:
    // Rises from ₹100 to ₹1,051 at day 225 (~2 months before end), then falls ~42% to ₹605.30
    const series = generateTradingSeries('2025-11-24', 270, (i) => {
      if (i <= 225) return 100 + (951 * i) / 225;
      const t = (i - 225) / (269 - 225);
      return 1051 - (1051 - 605.3) * t;
    });
    const lastDate = series[series.length - 1].date;
    const res = computeSymbolHorizonMetrics(series, lastDate);
    assert.ok(res);
    assert.strictEqual(res?.hasIncompleteHistory, false);
    assert.ok((res?.high52w ?? 0) >= 1050, `Expected 52W High near 1051, got ${res?.high52w}`);
    assert.ok((res?.return1M ?? 0) < -10, `Expected negative 1M return during -42% drawdown, got ${res?.return1M}`);
    assert.ok((res?.return3M ?? 0) < 0, `Expected negative/weak 3M return, got ${res?.return3M}`);
  });

  it('3. Gate 1 detects STLTECH history gap and auto-heals from backfill_histories.json without re-fetching on next run', async () => {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.exec(`
      CREATE TABLE daily_ohlcv (
        symbol TEXT NOT NULL,
        trade_date TEXT NOT NULL,
        open REAL,
        high REAL,
        low REAL,
        close REAL,
        volume INTEGER,
        PRIMARY KEY (symbol, trade_date)
      );
      CREATE TABLE macro_daily (
        trade_date TEXT NOT NULL,
        index_name TEXT NOT NULL,
        open REAL,
        high REAL,
        low REAL,
        close REAL NOT NULL,
        volume INTEGER,
        PRIMARY KEY (trade_date, index_name)
      );
      CREATE TABLE nifty500_active_constituents (
        symbol TEXT PRIMARY KEY,
        company_name TEXT,
        industry TEXT,
        isin TEXT,
        updated_at TEXT
      );
    `);

    // Healthy stock TRENT has continuous 270-day history ending 2026-12-07
    const trentSeries = generateTradingSeries('2025-11-24', 270, (i) => 2500 + i);
    const maxDate = trentSeries[trentSeries.length - 1].date;
    for (const c of trentSeries) {
      db.run(`INSERT INTO daily_ohlcv VALUES (?, ?, ?, ?, ?, ?, ?)`, [
        'TRENT',
        c.date,
        c.close,
        c.high,
        c.low,
        c.close,
        100000,
      ]);
    }

    // STLTECH stopped in 2024 + only 1 recent candle on maxDate
    db.run(`INSERT INTO daily_ohlcv VALUES (?, ?, ?, ?, ?, ?, ?)`, [
      'STLTECH',
      '2024-09-27',
      127,
      128,
      125,
      126.02,
      50000,
    ]);
    db.run(`INSERT INTO daily_ohlcv VALUES (?, ?, ?, ?, ?, ?, ?)`, [
      'STLTECH',
      maxDate,
      613,
      633,
      604,
      605.3,
      200000,
    ]);

    // Young IPO listed 30 days ago (should be logged after first attempt so it doesn't re-fetch endlessly)
    const youngSeries = generateTradingSeries(subtractCalendarDays(maxDate, 30), 20, (i) => 200 + i);
    for (const c of youngSeries) {
      db.run(`INSERT INTO daily_ohlcv VALUES (?, ?, ?, ?, ?, ?, ?)`, [
        'YOUNGIPO',
        c.date,
        c.close,
        c.high,
        c.low,
        c.close,
        10000,
      ]);
    }

    db.run(`INSERT INTO macro_daily VALUES (?, ?, ?, ?, ?, ?, ?)`, [
      maxDate,
      'NIFTY 500',
      22800,
      22900,
      22750,
      22850,
      0,
    ]);

    for (const sym of ['TRENT', 'STLTECH', 'YOUNGIPO']) {
      db.run(`INSERT INTO nifty500_active_constituents VALUES (?, ?, ?, ?, ?)`, [
        sym,
        sym,
        'Diversified',
        '',
        maxDate,
      ]);
    }

    const gappedBefore = findGappedActiveSymbols(db, 'daily_ohlcv', 'trade_date', maxDate);
    assert.deepStrictEqual(gappedBefore.sort(), ['STLTECH', 'YOUNGIPO']);

    // Build mock Yahoo backfill for STLTECH up to day before maxDate (preserving Bhavcopy maxDate candle)
    const stlBackfill = trentSeries.slice(0, -1).map((c, idx) => ({
      symbol: 'STLTECH',
      trade_date: c.date,
      open: 100 + idx,
      high: 105 + idx,
      low: 99 + idx,
      close: idx > 220 ? 1050 - (idx - 220) * 8 : 100 + idx * 4,
      volume: 100000,
    }));

    const originalFetch = globalThis.fetch;
    let fetchCount = 0;
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      fetchCount++;
      const url = String(input);
      if (url.includes('backfill_histories.json')) {
        return new Response(
          JSON.stringify({
            items: [
              { symbol: 'STLTECH', reason: 'Missing/stale in base DB', candles: stlBackfill },
              {
                symbol: 'YOUNGIPO',
                reason: 'Recent IPO',
                candles: youngSeries.map((c) => ({
                  symbol: 'YOUNGIPO',
                  trade_date: c.date,
                  open: c.close,
                  high: c.high,
                  low: c.low,
                  close: c.close,
                  volume: 10000,
                })),
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected fetch: ${url}`);
    }) as typeof fetch;

    try {
      // Simulate IST time when maxDate is already up to date (Gate 1 would normally skip!)
      const now = new Date(`${maxDate}T15:00:00.000Z`);
      const res1 = await syncLatestDeltas(db, { now });

      assert.strictEqual(fetchCount, 1, 'Should fetch backfill_histories.json once to heal gaps');
      assert.strictEqual(res1.status, 'synced');
      assert.ok(res1.refreshedSymbols?.includes('STLTECH'));

      // Verify STLTECH now has continuous history AND kept the maxDate Bhavcopy close of 605.3
      const stlAfter = db.exec(
        `SELECT COUNT(*), MAX(trade_date) FROM daily_ohlcv WHERE symbol = 'STLTECH';`
      );
      assert.ok(Number(stlAfter[0].values[0][0]) >= 250);
      assert.strictEqual(String(stlAfter[0].values[0][1]), maxDate);

      const lastRow = db.exec(
        `SELECT close FROM daily_ohlcv WHERE symbol = 'STLTECH' AND trade_date = ?;`,
        [maxDate]
      );
      assert.strictEqual(Number(lastRow[0].values[0][0]), 605.3);

      // Subsequent call on same day must hit Gate 1 with ZERO network calls (YOUNGIPO is in cooldown)
      fetchCount = 0;
      const res2 = await syncLatestDeltas(db, { now });
      assert.strictEqual(fetchCount, 0, 'Second sync must perform zero network calls');
      assert.strictEqual(res2.status, 'up_to_date');
      assert.strictEqual(res2.skippedNetworkCheck, true);
    } finally {
      globalThis.fetch = originalFetch;
      db.close();
    }
  });

  it('4. Backtester rejects a re-inducted stock whose 21d/63d/252d index lookback spans a multi-year gap', () => {
    // Create dates from 2022-01-03 through 2026-12-07 (~1280 weekdays)
    const fullDates = generateTradingSeries('2022-01-03', 1280, () => 100).map((c) => c.date);
    const rows: any[] = [];
    const macroRows: any[] = [];
    const indexHistoryRows: any[] = [];

    // 5 healthy stocks present across all dates with steady +20%/yr growth
    for (let s = 1; s <= 5; s++) {
      const sym = `GOOD${s}`;
      indexHistoryRows.push([sym, '2020-01-01', null]);
      for (let i = 0; i < fullDates.length; i++) {
        const px = 100 * Math.pow(1.0008, i) * (1 + s * 0.01);
        rows.push([sym, fullDates[i], px, px * 1.01, px * 0.99, px, 100000]);
      }
    }

    // STLTECH: present until index 700 (2024), absent for ~500 trading days, re-inducted for last 10 days @ 5x price
    indexHistoryRows.push(['STLTECH', '2020-01-01', '2024-09-30']);
    const reentryIdx = fullDates.length - 10;
    indexHistoryRows.push(['STLTECH', fullDates[reentryIdx], null]);
    for (let i = 0; i < 700; i++) {
      rows.push(['STLTECH', fullDates[i], 125, 127, 123, 126, 50000]);
    }
    for (let i = reentryIdx; i < fullDates.length; i++) {
      // Falling from 670 down to 600, yet 5x higher than 2024's 126!
      const px = 670 - (i - reentryIdx) * 7;
      rows.push(['STLTECH', fullDates[i], px, px + 5, px - 5, px, 100000]);
    }

    for (let i = 0; i < fullDates.length; i++) {
      macroRows.push([fullDates[i], 'NIFTY 500', 20000 + i, 20050 + i, 19950 + i, 20000 + i, 0]);
    }

    const matrix = buildMarketMatrix(rows, indexHistoryRows, [], macroRows);
    const summary = executeRealDataBacktest(matrix, {
      investmentMode: 'lumpsum',
      initialCapital: 1000000,
      portfolioSize: 3,
      stopLossMode: 'none',
      stopLossPct: 0,
      targetGainPct: 0,
      rebalanceCadence: 'daily_continuous',
      enforce52WHigh: false,
      maxDistance52WHighPct: 15,
      startYear: 2026,
      endYear: 2026,
    });

    const stlTrades = summary.sampleTrades.filter((t) => t.ticker === 'STLTECH');
    assert.strictEqual(stlTrades.length, 0, 'Backtester must never enter STLTECH across a multi-year candle gap');
  });

  it('5. Broad-universe session detection prevents 27 Yahoo-ahead candles from hijacking Gate 1 or Market Breadth', async () => {
    const SQL = await initSqlJs();
    const db = new SQL.Database();
    db.exec(`
      CREATE TABLE daily_ohlcv (
        symbol TEXT NOT NULL,
        trade_date TEXT NOT NULL,
        open REAL,
        high REAL,
        low REAL,
        close REAL,
        volume INTEGER,
        PRIMARY KEY (symbol, trade_date)
      );
      CREATE TABLE macro_daily (
        trade_date TEXT NOT NULL,
        index_name TEXT NOT NULL,
        open REAL,
        high REAL,
        low REAL,
        close REAL NOT NULL,
        volume INTEGER,
        PRIMARY KEY (trade_date, index_name)
      );
    `);

    const symbolMap = new Map<string, DailyCandlePoint[]>();
    const activeSet = new Set<string>();

    // 120 Bhavcopy stocks ending on 2026-12-07
    for (let i = 1; i <= 120; i++) {
      const sym = `STK${i}`;
      activeSet.add(sym);
      const pts: DailyCandlePoint[] = [{ date: '2026-12-07', high: 102, low: 98, close: 100 }];
      symbolMap.set(sym, pts);
      db.run(`INSERT INTO daily_ohlcv VALUES (?, ?, ?, ?, ?, ?, ?)`, [sym, '2026-12-07', 100, 102, 98, 100, 10000]);
    }
    // 27 Yahoo-backfilled stocks already have 2026-12-08
    for (let i = 1; i <= 27; i++) {
      const sym = `STK${i}`;
      symbolMap.get(sym)!.push({ date: '2026-12-08', high: 103, low: 99, close: 101 });
      db.run(`INSERT INTO daily_ohlcv VALUES (?, ?, ?, ?, ?, ?, ?)`, [sym, '2026-12-08', 101, 103, 99, 101, 10000]);
    }
    db.run(`INSERT INTO macro_daily VALUES (?, ?, ?, ?, ?, ?, ?)`, ['2026-12-07', 'NIFTY 500', 22800, 22900, 22750, 22850, 0]);

    // Broad-universe session date must be 2026-12-07 (120 stocks), NOT 2026-12-08 (27 stocks)
    assert.strictEqual(resolveBroadUniverseSessionDate(symbolMap, activeSet), '2026-12-07');
    assert.strictEqual(getUniverseBaselineMaxDate(db, 'daily_ohlcv', 'trade_date'), '2026-12-07');

    // Gate 1 on 2026-12-08 evening must NOT skip, and must fetch 2026-12-08 Bhavcopy for remaining stocks
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      const bhavRows = Array.from({ length: 120 }, (_, idx) => ({
        symbol: `STK${idx + 1}`,
        trade_date: '2026-12-08',
        open: 101,
        high: 103,
        low: 99,
        close: 101,
        volume: 10000,
      }));
      return new Response(
        JSON.stringify({
          end_date: '2026-12-08',
          data: bhavRows,
          macro_data: [{ index_name: 'NIFTY 500', trade_date: '2026-12-08', open: 22850, high: 22950, low: 22800, close: 22900, volume: 0 }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const res = await syncLatestDeltas(db, {
        now: new Date('2026-12-08T15:00:00.000Z'), // 20:30 IST -> expects 2026-12-08
      });
      assert.strictEqual(res.status, 'synced');
      assert.strictEqual(res.syncedCount, 120, 'Must sync all 120 Bhavcopy rows for 2026-12-08');
      assert.strictEqual(getUniverseBaselineMaxDate(db, 'daily_ohlcv', 'trade_date'), '2026-12-08');
    } finally {
      globalThis.fetch = originalFetch;
      db.close();
    }
  });
});
