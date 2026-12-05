import { describe, it } from 'node:test';
import assert from 'node:assert';
import initSqlJs from 'sql.js';
import {
  resolveActiveNifty500UniverseFromDb,
  readCorporateAlertsFromDb,
} from '../src/utils/breadthUniverse';
import { syncLatestDeltas } from '../src/utils/deltaSyncService';
import {
  buildUpcomingCorporateActionMap,
  mergeCorporateActionAlerts,
  normalizeCorporateActionAlert,
  parseCorporateActionDateIso,
} from '../src/utils/corporateActionsFeed';
import { buildMacroDailyTimeline } from '../src/utils/macroIndicators';
import { buildMarketMatrix } from '../src/utils/realDataBacktestEngine';

async function createEmptyMarketDb() {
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
  return db;
}

describe('Nifty 500 Breadth Universe, Yahoo Ex-Date Refresh & Corporate Actions', () => {
  it('1. Resolves active Nifty 500 universe in priority order (nifty500_active -> index_universe_history -> baseline)', async () => {
    const db = await createEmptyMarketDb();
    try {
      // Fallback to 500-stock baseline when neither table exists
      const baseRes = resolveActiveNifty500UniverseFromDb(db, '2026-12-04');
      assert.strictEqual(baseRes.source, 'baseline_nifty500');
      assert.strictEqual(baseRes.activeSet.size, 500);

      // Add index_universe_history with 110 active + 15 rotated-out symbols
      db.exec(`
        CREATE TABLE index_universe_history (
          symbol TEXT NOT NULL,
          effective_from TEXT NOT NULL,
          effective_to TEXT
        );
      `);
      for (let i = 1; i <= 110; i++) {
        db.run(`INSERT INTO index_universe_history VALUES (?, ?, ?)`, [
          `ACTIVE${i}`,
          '2020-01-01',
          null,
        ]);
      }
      for (let i = 1; i <= 15; i++) {
        db.run(`INSERT INTO index_universe_history VALUES (?, ?, ?)`, [
          `EXITED${i}`,
          '2020-01-01',
          '2026-09-01',
        ]);
      }

      const histRes = resolveActiveNifty500UniverseFromDb(db, '2026-12-04');
      assert.strictEqual(histRes.source, 'index_universe_history');
      assert.strictEqual(histRes.activeSet.size, 110);
      assert.strictEqual(histRes.activeSet.has('ACTIVE1'), true);
      assert.strictEqual(histRes.activeSet.has('EXITED1'), false);

      // Add nifty500_active_constituents (>= 100 rows) -> takes top precedence
      db.exec(`
        CREATE TABLE nifty500_active_constituents (
          symbol TEXT PRIMARY KEY,
          company_name TEXT,
          industry TEXT,
          isin TEXT,
          updated_at TEXT
        );
      `);
      for (let i = 1; i <= 105; i++) {
        db.run(`INSERT INTO nifty500_active_constituents VALUES (?, ?, ?, ?, ?)`, [
          `NSE500_${i}`,
          `Company ${i}`,
          'IT',
          `INE000${i}`,
          '2026-12-04T13:00:00Z',
        ]);
      }

      const activeRes = resolveActiveNifty500UniverseFromDb(db, '2026-12-04');
      assert.strictEqual(activeRes.source, 'nifty500_active');
      assert.strictEqual(activeRes.activeSet.size, 105);
      assert.strictEqual(activeRes.activeSet.has('NSE500_1'), true);
      assert.strictEqual(activeRes.activeSet.has('ACTIVE1'), false);
    } finally {
      db.close();
    }
  });

  it('2. Delta sync persists nifty500_constituents, corporate_alerts, and replaces unadjusted history with Yahoo refresh_symbols', async () => {
    const db = await createEmptyMarketDb();
    // Seed pre-split unadjusted candles for TRENT (e.g. ₹10,000 pre-split)
    db.run(`INSERT INTO daily_ohlcv VALUES (?, ?, ?, ?, ?, ?, ?)`, [
      'TRENT',
      '2026-12-01',
      10000,
      10100,
      9900,
      10000,
      50000,
    ]);
    db.run(`INSERT INTO daily_ohlcv VALUES (?, ?, ?, ?, ?, ?, ?)`, [
      'TRENT',
      '2026-12-02',
      10000,
      10200,
      9950,
      10050,
      55000,
    ]);
    db.run(`INSERT INTO macro_daily VALUES (?, ?, ?, ?, ?, ?, ?)`, [
      '2026-12-02',
      'NIFTY 500',
      22800,
      22900,
      22750,
      22850,
      0,
    ]);

    const mockConstituents = Array.from({ length: 105 }, (_, idx) => ({
      symbol: idx === 0 ? 'TRENT' : `SYM${idx}`,
      company_name: `Corp ${idx}`,
      industry: 'Retail',
      isin: `INE00000${idx}`,
    }));

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      return new Response(
        JSON.stringify({
          end_date: '2026-12-04',
          nifty500_constituents: mockConstituents,
          corporate_alerts: [
            {
              symbol: 'TRENT',
              series: 'EQ',
              subject: 'Face Value Split (Sub-Division) - From Rs 10/- Per Share to Rs 2/- Per Share',
              ex_date: '03-Dec-2026',
              record_date: '03-Dec-2026',
            },
            {
              symbol: 'RELIANCE',
              series: 'EQ',
              subject: 'Bonus 1:1',
              ex_date: '15-Dec-2026',
              record_date: '15-Dec-2026',
            },
          ],
          refresh_symbols: [
            {
              symbol: 'TRENT',
              reason: 'SPLIT ex-date 2026-12-03',
              candles: [
                { symbol: 'TRENT', trade_date: '2026-12-01', open: 2000, high: 2020, low: 1980, close: 2000, volume: 250000 },
                { symbol: 'TRENT', trade_date: '2026-12-02', open: 2000, high: 2040, low: 1990, close: 2010, volume: 275000 },
                { symbol: 'TRENT', trade_date: '2026-12-03', open: 2010, high: 2060, low: 2000, close: 2050, volume: 300000 },
              ],
            },
          ],
          data: [
            // Newer Bhavcopy candle beyond Yahoo's max date (2026-12-03) must be preserved
            { symbol: 'TRENT', trade_date: '2026-12-04', open: 2055, high: 2090, low: 2040, close: 2080, volume: 310000 },
          ],
          macro_data: [
            { index_name: 'NIFTY 500', trade_date: '2026-12-04', open: 22900, high: 23000, low: 22850, close: 22950, volume: 0 },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const result = await syncLatestDeltas(db, {
        now: new Date('2026-12-04T15:00:00.000Z'), // 20:30 IST
      });

      assert.strictEqual(result.status, 'synced');
      assert.strictEqual(result.constituentsUpdated, true);
      assert.strictEqual(result.nifty500Count, 105);
      assert.strictEqual(result.refreshedSymbolsCount, 1);
      assert.deepStrictEqual(result.refreshedSymbols, ['TRENT']);

      // Verify pre-split 10,000 price was replaced with split-adjusted 2,000, AND 2026-12-04 Bhavcopy candle kept!
      const trentRows = db.exec(
        `SELECT trade_date, close FROM daily_ohlcv WHERE symbol = 'TRENT' ORDER BY trade_date ASC;`
      );
      assert.deepStrictEqual(trentRows[0].values, [
        ['2026-12-01', 2000],
        ['2026-12-02', 2010],
        ['2026-12-03', 2050],
        ['2026-12-04', 2080],
      ]);

      // Verify active Nifty 500 resolution & persisted corporate alerts in SQLite
      const uni = resolveActiveNifty500UniverseFromDb(db, '2026-12-04');
      assert.strictEqual(uni.source, 'nifty500_active');
      assert.strictEqual(uni.activeSet.size, 105);

      const alerts = readCorporateAlertsFromDb(db, uni.activeSet);
      assert.strictEqual(alerts.length, 2);
      const trentAlert = alerts.find((a) => a.symbol === 'TRENT');
      assert.strictEqual(trentAlert?.actionType, 'SPLIT');
      assert.strictEqual(trentAlert?.exDateIso, '2026-12-03');
      assert.strictEqual(trentAlert?.isNifty500, true);
    } finally {
      globalThis.fetch = originalFetch;
      db.close();
    }
  });

  it('3. MacroIndicators backtest breadth excludes rotated-out historical stocks when indexHistory is provided', () => {
    const dates: string[] = [];
    const start = new Date('2026-01-01T00:00:00Z');
    for (let i = 0; i < 65; i++) {
      const d = new Date(start.getTime() + i * 86400000);
      dates.push(d.toISOString().slice(0, 10));
    }

    const rows: any[] = [];
    const indexHistoryRows: any[] = [];

    // 40 active Nifty 500 stocks all trending UP (above 50 EMA -> 100% breadth)
    for (let s = 1; s <= 40; s++) {
      const sym = `BULL${s}`;
      indexHistoryRows.push([sym, '2025-01-01', null]);
      for (let i = 0; i < dates.length; i++) {
        const px = 100 + i * 2;
        rows.push([sym, dates[i], px, px + 1, px - 1, px, 10000]);
      }
    }

    // 40 rotated-out stocks (effective_to = '2026-02-01') trending DOWN (below 50 EMA)
    for (let s = 1; s <= 40; s++) {
      const sym = `OUT${s}`;
      indexHistoryRows.push([sym, '2025-01-01', '2026-02-01']);
      for (let i = 0; i < dates.length; i++) {
        const px = 200 - i * 2;
        rows.push([sym, dates[i], px, px + 1, px - 1, px, 10000]);
      }
    }

    const macroRows = dates.map((d) => [d, 'NIFTY 500', 22000, 22100, 21900, 22000, 0]);
    const matrix = buildMarketMatrix(rows, indexHistoryRows, [], macroRows);
    const timeline = buildMacroDailyTimeline(matrix);

    // At day 64 (~March 2026), all OUT* stocks are expired, so breadth must be 100% (not 50%!)
    const lastIdx = timeline.dates.length - 1;
    assert.strictEqual(timeline.breadthPctAbove50Ema[lastIdx], 100);
  });

  it('4. Corporate action feed parses dates, classifies types, and builds upcoming-only highlight map', () => {
    assert.strictEqual(parseCorporateActionDateIso('05-Dec-2026'), '2026-12-05');
    assert.strictEqual(parseCorporateActionDateIso('15/01/2027'), '2027-01-15');

    const today = '2026-12-05';
    const splitToday = normalizeCorporateActionAlert(
      { symbol: 'INFY', subject: 'Stock Split 1:2', ex_date: '05-Dec-2026' },
      today
    );
    assert.strictEqual(splitToday.actionType, 'SPLIT');
    assert.strictEqual(splitToday.timingStatus, 'TODAY');
    assert.strictEqual(splitToday.daysUntilEx, 0);

    const bonusUpcoming = normalizeCorporateActionAlert(
      { symbol: 'TCS', subject: 'Bonus Issue 1:1', ex_date: '10-Dec-2026' },
      today
    );
    assert.strictEqual(bonusUpcoming.actionType, 'BONUS');
    assert.strictEqual(bonusUpcoming.timingStatus, 'UPCOMING');
    assert.strictEqual(bonusUpcoming.daysUntilEx, 5);

    const pastDemerger = normalizeCorporateActionAlert(
      { symbol: 'ITC', subject: 'Demerger of Hotels Business', ex_date: '01-Dec-2026' },
      today
    );
    assert.strictEqual(pastDemerger.actionType, 'DEMERGER');
    assert.strictEqual(pastDemerger.timingStatus, 'RECENT');

    const merged = mergeCorporateActionAlerts([[pastDemerger, bonusUpcoming, splitToday]], today);
    assert.strictEqual(merged[0].symbol, 'INFY');
    assert.strictEqual(merged[1].symbol, 'TCS');
    assert.strictEqual(merged[2].symbol, 'ITC');

    const upcomingMap = buildUpcomingCorporateActionMap(merged);
    assert.strictEqual(upcomingMap.has('INFY'), true);
    assert.strictEqual(upcomingMap.has('TCS'), true);
    assert.strictEqual(upcomingMap.has('ITC'), false, 'Past actions should not trigger upcoming highlights');
  });
});
