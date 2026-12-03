import { describe, it } from 'node:test';
import assert from 'node:assert';
import initSqlJs from 'sql.js';
import { getISTTimeInfo, getExpectedLatestTradingDateIST } from '../src/utils/syncScheduleUtils';
import { syncLatestDeltas } from '../src/utils/deltaSyncService';

async function createTestDb(maxStockDate: string, maxMacroDate?: string) {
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

  db.run(
    `INSERT INTO daily_ohlcv (symbol, trade_date, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ['TRENT', maxStockDate, 2800, 2850, 2790, 2820, 100000]
  );

  if (maxMacroDate) {
    db.run(
      `INSERT INTO macro_daily (trade_date, index_name, open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [maxMacroDate, 'NIFTY 500', 22800, 22900, 22750, 22850, 0]
    );
  }

  return db;
}

describe('Delta Sync IST Timezone & Date Pre-Check Optimization', () => {
  it('1. Computes IST time & expected latest trading date across 18:30 IST cutoff and weekends', () => {
    // Thursday 2026-12-03 at 18:29 IST (12:59 UTC) -> before 18:30 IST cutoff -> expects Wednesday 2026-12-02
    const thuBeforeCutoff = new Date('2026-12-03T12:59:00.000Z');
    const istBefore = getISTTimeInfo(thuBeforeCutoff);
    assert.strictEqual(istBefore.todayYMD, '2026-12-03');
    assert.strictEqual(istBefore.isBeforeDailySync, true);
    assert.strictEqual(getExpectedLatestTradingDateIST(thuBeforeCutoff), '2026-12-02');

    // Thursday 2026-12-03 at 18:30 IST (13:00 UTC) -> at/after cutoff -> expects Thursday 2026-12-03
    const thuAfterCutoff = new Date('2026-12-03T13:00:00.000Z');
    const istAfter = getISTTimeInfo(thuAfterCutoff);
    assert.strictEqual(istAfter.isBeforeDailySync, false);
    assert.strictEqual(getExpectedLatestTradingDateIST(thuAfterCutoff), '2026-12-03');

    // Saturday 2026-12-05 at 23:00 IST -> weekend rolls back to Friday 2026-12-04
    const saturdayNight = new Date('2026-12-05T17:30:00.000Z');
    assert.strictEqual(getExpectedLatestTradingDateIST(saturdayNight), '2026-12-04');

    // Sunday 2026-12-06 at 10:00 IST -> weekend rolls back to Friday 2026-12-04
    const sundayMorning = new Date('2026-12-06T04:30:00.000Z');
    assert.strictEqual(getExpectedLatestTradingDateIST(sundayMorning), '2026-12-04');

    // Monday 2026-12-07 at 10:00 IST (before 18:30 IST) -> rolls back across weekend to Friday 2026-12-04
    const monMorning = new Date('2026-12-07T04:30:00.000Z');
    assert.strictEqual(getExpectedLatestTradingDateIST(monMorning), '2026-12-04');

    // Monday 2026-12-07 at 19:00 IST (after 18:30 IST) -> expects Monday 2026-12-07
    const monEvening = new Date('2026-12-07T13:30:00.000Z');
    assert.strictEqual(getExpectedLatestTradingDateIST(monEvening), '2026-12-07');
  });

  it('2. Handles cross-timezone edge cases correctly using Asia/Kolkata (UTC+05:30)', () => {
    // User in New York (EST UTC-5): Dec 3 19:00 EST = Dec 4 00:00 UTC = Dec 4 05:30 IST (Friday before 18:30 IST)
    // Must expect Thursday 2026-12-03 (not Dec 4!)
    const nyEvening = new Date('2026-12-04T00:00:00.000Z');
    assert.strictEqual(getExpectedLatestTradingDateIST(nyEvening), '2026-12-03');

    // User in San Francisco (PST UTC-8): Dec 3 06:00 PST = Dec 3 14:00 UTC = Dec 3 19:30 IST (Thursday after 18:30 IST)
    // Must expect Thursday 2026-12-03 even though it is 6 AM local time in California!
    const sfMorning = new Date('2026-12-03T14:00:00.000Z');
    assert.strictEqual(getExpectedLatestTradingDateIST(sfMorning), '2026-12-03');
  });

  it('3. Skips remote delta fetch completely when SQLite maxDate matches expected IST trading date', async () => {
    const db = await createTestDb('2026-12-03', '2026-12-03');
    const originalFetch = globalThis.fetch;
    let fetchCount = 0;

    globalThis.fetch = (async () => {
      fetchCount++;
      throw new Error('Should not perform network fetch when local DB is up-to-date');
    }) as typeof fetch;

    try {
      // Thursday 2026-12-03 21:16 IST -> expected latest date is 2026-12-03
      const now = new Date('2026-12-03T15:46:00.000Z');
      const result = await syncLatestDeltas(db, { now });

      assert.strictEqual(fetchCount, 0, 'Must perform zero network calls when local DB already matches expected date');
      assert.strictEqual(result.status, 'up_to_date');
      assert.strictEqual(result.skippedNetworkCheck, true);
      assert.strictEqual(result.expectedLatestDate, '2026-12-03');
      assert.strictEqual(result.syncedCount, 0);
    } finally {
      globalThis.fetch = originalFetch;
      db.close();
    }
  });

  it('4. Skips remote fetch when UTC date has rolled over to Friday morning (before 18:30 IST)', async () => {
    const db = await createTestDb('2026-12-03', '2026-12-03');
    const originalFetch = globalThis.fetch;
    let fetchCount = 0;

    globalThis.fetch = (async () => {
      fetchCount++;
      throw new Error('Should not fetch before Friday 18:30 IST');
    }) as typeof fetch;

    try {
      // Friday 2026-12-04 05:40 IST (00:10 UTC) -> UTC date is 2026-12-04, but IST session is still 2026-12-03
      const now = new Date('2026-12-04T00:10:00.000Z');
      const result = await syncLatestDeltas(db, { now });

      assert.strictEqual(fetchCount, 0);
      assert.strictEqual(result.status, 'up_to_date');
      assert.strictEqual(result.skippedNetworkCheck, true);
      assert.strictEqual(result.expectedLatestDate, '2026-12-03');
    } finally {
      globalThis.fetch = originalFetch;
      db.close();
    }
  });

  it('5. Fetches and upserts new candles when local DB date is behind expected IST trading date', async () => {
    const db = await createTestDb('2026-12-02', '2026-12-02');
    const originalFetch = globalThis.fetch;
    let fetchCount = 0;

    globalThis.fetch = (async () => {
      fetchCount++;
      return new Response(
        JSON.stringify({
          end_date: '2026-12-03',
          active_trading_days: ['2026-12-03'],
          data: [
            {
              symbol: 'TRENT',
              trade_date: '2026-12-03',
              open: 2820,
              high: 2910,
              low: 2810,
              close: 2895,
              volume: 150000,
            },
          ],
          macro_data: [
            {
              index_name: 'NIFTY 500',
              trade_date: '2026-12-03',
              open: 22850,
              high: 23000,
              low: 22800,
              close: 22980,
              volume: 0,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      // Thursday 2026-12-03 19:00 IST (after 18:30 IST cutoff) -> expects 2026-12-03
      const now = new Date('2026-12-03T13:30:00.000Z');
      const result = await syncLatestDeltas(db, { now });

      assert.strictEqual(fetchCount, 1);
      assert.strictEqual(result.status, 'synced');
      assert.strictEqual(result.syncedCount, 1);
      assert.strictEqual(result.macroSyncedCount, 1);
      assert.strictEqual(result.maxDate, '2026-12-03');
      assert.strictEqual(result.maxMacroDate, '2026-12-03');
    } finally {
      globalThis.fetch = originalFetch;
      db.close();
    }
  });

  it('6. Bypasses date pre-check when force=true (manual recompute)', async () => {
    const db = await createTestDb('2026-12-03', '2026-12-03');
    const originalFetch = globalThis.fetch;
    let fetchCount = 0;

    globalThis.fetch = (async () => {
      fetchCount++;
      return new Response(
        JSON.stringify({
          end_date: '2026-12-03',
          active_trading_days: ['2026-12-03'],
          data: [],
          macro_data: [],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }) as typeof fetch;

    try {
      const now = new Date('2026-12-03T15:46:00.000Z');
      const result = await syncLatestDeltas(db, { now, force: true });

      assert.strictEqual(fetchCount, 1, 'Manual force sync must bypass date short-circuit');
      assert.strictEqual(result.status, 'up_to_date');
      assert.strictEqual(result.skippedNetworkCheck, undefined);
    } finally {
      globalThis.fetch = originalFetch;
      db.close();
    }
  });
});
