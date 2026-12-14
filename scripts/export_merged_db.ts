/**
 * Downloads the latest baseline SQLite release, merges all EOD delta add-ons
 * (stock candles, macro_daily, nifty500_active_constituents, corporate_action_alerts,
 * refresh_symbols, and backfill_histories), and exports a standalone .db file.
 *
 * Usage:
 *   npx tsx scripts/export_merged_db.ts [--out path/to/output.db]
 */

import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import initSqlJs, { Database } from 'sql.js';
import { APP_DB_VERSION, DB_DOWNLOAD_URL } from '../src/constants/database';
import {
  findGappedActiveSymbols,
  getUniverseBaselineMaxDate,
  syncLatestDeltas,
} from '../src/utils/deltaSyncService';

const DEFAULT_OUTPUT_PATH = path.join(process.cwd(), 'data', 'nifty500_historical_merged.db');

interface ReleaseInfo {
  version: string;
  downloadUrl: string;
  assetName: string;
}

function parseOutputPath(argv: string[]): string {
  const outIdx = argv.indexOf('--out');
  if (outIdx !== -1 && argv[outIdx + 1]) {
    return path.resolve(argv[outIdx + 1]);
  }
  return DEFAULT_OUTPUT_PATH;
}

async function discoverLatestRelease(): Promise<ReleaseInfo> {
  try {
    const res = await fetch('https://api.github.com/repos/gulatimayank21-png/MonetaOS/releases/latest', {
      headers: {
        'User-Agent': 'Mozilla/5.0 MonetaOS-Exporter/1.0',
        Accept: 'application/vnd.github.v3+json, application/json',
      },
      signal: AbortSignal.timeout(6000),
    });

    if (res.ok) {
      const data: any = await res.json();
      const assets = Array.isArray(data.assets) ? data.assets : [];
      const targetAsset =
        assets.find((a: any) => /nifty.*\.zip$/i.test(a.name)) ||
        assets.find((a: any) => /\.(db|zip|sqlite)$/i.test(a.name)) ||
        assets[0];

      if (targetAsset?.browser_download_url) {
        return {
          version: data.tag_name || APP_DB_VERSION,
          downloadUrl: targetAsset.browser_download_url,
          assetName: targetAsset.name || 'nifty500_historical.db.zip',
        };
      }
    }
  } catch (err: any) {
    console.warn(`[Export DB] GitHub latest release check warning: ${err?.message || err}`);
  }

  return {
    version: APP_DB_VERSION,
    downloadUrl: DB_DOWNLOAD_URL,
    assetName: 'nifty500_historical.db.zip',
  };
}

function extractSqliteBuffer(rawBytes: Buffer): Uint8Array {
  const isZip =
    rawBytes.length >= 4 &&
    rawBytes[0] === 0x50 &&
    rawBytes[1] === 0x4b &&
    rawBytes[2] === 0x03 &&
    rawBytes[3] === 0x04;

  if (!isZip) {
    return new Uint8Array(rawBytes);
  }

  const zip = new AdmZip(rawBytes);
  const entries = zip.getEntries();
  const dbEntry =
    entries.find((e) => !e.isDirectory && /\.(db|sqlite|sqlite3)$/i.test(e.entryName)) ||
    entries.find((e) => !e.isDirectory && e.header.size > 1000) ||
    entries[0];

  if (!dbEntry || dbEntry.isDirectory) {
    throw new Error('No valid SQLite .db file found inside the baseline ZIP archive.');
  }

  console.log(`[Export DB] Extracted ${dbEntry.entryName} (${(dbEntry.header.size / (1024 * 1024)).toFixed(2)} MB)`);
  return new Uint8Array(dbEntry.getData());
}

function resolveCandleTableAndDateCol(db: Database): { candleTable: string; dateCol: string } {
  const tablesRes = db.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
  );
  const tables = tablesRes[0]?.values ? tablesRes[0].values.map((v) => String(v[0])) : [];
  const candleTable =
    tables.find((t) => t.toLowerCase() === 'daily_ohlcv') ||
    tables.find((t) => t.toLowerCase() === 'stock_daily_ohlcv') ||
    tables.find((t) => /ohlc|candle|daily|price|history/i.test(t)) ||
    'daily_ohlcv';

  const colRes = db.exec(`PRAGMA table_info("${candleTable}");`);
  const cols = colRes[0]?.values ? colRes[0].values.map((c) => String(c[1]).toLowerCase()) : [];
  const dateCol = cols.includes('trade_date') ? 'trade_date' : cols.includes('date') ? 'date' : 'trade_date';
  return { candleTable, dateCol };
}

function readDbSummary(db: Database) {
  const { candleTable, dateCol } = resolveCandleTableAndDateCol(db);
  const tablesRes = db.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
  );
  const tables = tablesRes[0]?.values ? tablesRes[0].values.map((v) => String(v[0])) : [];

  const totalRows = Number(db.exec(`SELECT COUNT(*) FROM "${candleTable}";`)[0]?.values?.[0]?.[0] || 0);
  const uniqueSymbols = Number(
    db.exec(`SELECT COUNT(DISTINCT symbol) FROM "${candleTable}";`)[0]?.values?.[0]?.[0] || 0
  );
  const minMax = db.exec(`SELECT MIN("${dateCol}"), MAX("${dateCol}") FROM "${candleTable}";`)[0]?.values?.[0];
  const minDate = String(minMax?.[0] || 'N/A');
  const maxDate = getUniverseBaselineMaxDate(db, candleTable, dateCol);

  let macroRows = 0;
  let macroMaxDate = 'N/A';
  if (tables.some((t) => t.toLowerCase() === 'macro_daily')) {
    macroRows = Number(db.exec('SELECT COUNT(*) FROM macro_daily;')[0]?.values?.[0]?.[0] || 0);
    macroMaxDate = String(db.exec('SELECT MAX(trade_date) FROM macro_daily;')[0]?.values?.[0]?.[0] || 'N/A');
  }

  let activeConstituents = 0;
  if (tables.some((t) => t.toLowerCase() === 'nifty500_active_constituents')) {
    activeConstituents = Number(
      db.exec('SELECT COUNT(*) FROM nifty500_active_constituents;')[0]?.values?.[0]?.[0] || 0
    );
  }

  let corporateAlerts = 0;
  if (tables.some((t) => t.toLowerCase() === 'corporate_action_alerts')) {
    corporateAlerts = Number(
      db.exec('SELECT COUNT(*) FROM corporate_action_alerts;')[0]?.values?.[0]?.[0] || 0
    );
  }

  return {
    tables,
    candleTable,
    dateCol,
    totalRows,
    uniqueSymbols,
    minDate,
    maxDate,
    macroRows,
    macroMaxDate,
    activeConstituents,
    corporateAlerts,
  };
}

async function healRemainingGappedViaYahoo(
  db: Database,
  candleTable: string,
  dateCol: string,
  maxAllowedDate: string
): Promise<string[]> {
  const gapped = findGappedActiveSymbols(db, candleTable, dateCol, maxAllowedDate, true);
  if (gapped.length === 0) return [];

  console.log(`[Export DB] Healing ${gapped.length} remaining gapped symbol(s) directly from Yahoo Finance...`);
  const healed: string[] = [];

  for (const sym of gapped.slice(0, 35)) {
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}.NS?range=5y&interval=1d`;
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MonetaOS/1.0',
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) continue;

      const payload: any = await res.json();
      const chart = payload?.chart?.result?.[0];
      if (!chart) continue;

      const timestamps: number[] = chart.timestamp || [];
      const quote = chart.indicators?.quote?.[0] || {};
      const opens: Array<number | null> = quote.open || [];
      const highs: Array<number | null> = quote.high || [];
      const lows: Array<number | null> = quote.low || [];
      const closes: Array<number | null> = quote.close || [];
      const volumes: Array<number | null> = quote.volume || [];

      const byDate = new Map<string, [string, string, number, number, number, number, number]>();
      let maxYahooDate = '';
      for (let i = 0; i < timestamps.length; i++) {
        const ts = timestamps[i];
        const c = closes[i];
        if (ts == null || c == null || !Number.isFinite(c) || c <= 0) continue;
        const dtStr = new Date(ts * 1000 + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
        if (maxAllowedDate && dtStr > maxAllowedDate) continue;
        if (!maxYahooDate || dtStr > maxYahooDate) maxYahooDate = dtStr;

        const o = opens[i] != null && Number.isFinite(opens[i] as number) ? (opens[i] as number) : c;
        const h = highs[i] != null && Number.isFinite(highs[i] as number) ? (highs[i] as number) : c;
        const l = lows[i] != null && Number.isFinite(lows[i] as number) ? (lows[i] as number) : c;
        const v = volumes[i] != null && Number.isFinite(volumes[i] as number) ? Math.round(volumes[i] as number) : 0;

        byDate.set(dtStr, [
          sym,
          dtStr,
          Number(o.toFixed(2)),
          Number(h.toFixed(2)),
          Number(l.toFixed(2)),
          Number(c.toFixed(2)),
          v,
        ]);
      }

      if (byDate.size > 0 && maxYahooDate) {
        db.exec('BEGIN TRANSACTION;');
        db.run(
          `DELETE FROM "${candleTable}" WHERE UPPER(symbol) IN (?, ?) AND "${dateCol}" <= ?;`,
          [sym, `${sym}.NS`, maxYahooDate]
        );
        const stmt = db.prepare(
          `INSERT OR REPLACE INTO "${candleTable}" (symbol, "${dateCol}", open, high, low, close, volume) VALUES (?, ?, ?, ?, ?, ?, ?);`
        );
        for (const row of byDate.values()) {
          stmt.run(row);
        }
        stmt.free();
        db.run(
          'INSERT OR REPLACE INTO backfill_sync_log (symbol, attempted_at, candle_count) VALUES (?, ?, ?);',
          [sym, maxAllowedDate, byDate.size]
        );
        db.exec('COMMIT;');
        healed.push(sym);
      }
    } catch (err: any) {
      console.warn(`[Export DB] Yahoo heal skipped for ${sym}: ${err?.message || err}`);
      try {
        db.exec('ROLLBACK;');
      } catch (_) {}
    }
  }

  return healed;
}

async function main() {
  const outputPath = parseOutputPath(process.argv.slice(2));
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });

  console.log('[Export DB] Discovering latest baseline database release...');
  const release = await discoverLatestRelease();
  console.log(`[Export DB] Downloading ${release.version} (${release.assetName}) from:\n  ${release.downloadUrl}`);

  const downloadRes = await fetch(release.downloadUrl, {
    headers: {
      'User-Agent': 'Mozilla/5.0 MonetaOS-Exporter/1.0',
      Accept: 'application/octet-stream, */*',
    },
    redirect: 'follow',
  });

  if (!downloadRes.ok) {
    throw new Error(`Failed to download baseline DB: HTTP ${downloadRes.status} ${downloadRes.statusText}`);
  }

  const rawBuffer = Buffer.from(await downloadRes.arrayBuffer());
  console.log(`[Export DB] Downloaded ${(rawBuffer.length / (1024 * 1024)).toFixed(2)} MB.`);

  const sqliteBytes = extractSqliteBuffer(rawBuffer);
  const SQL = await initSqlJs();
  const db = new SQL.Database(sqliteBytes);

  try {
    const before = readDbSummary(db);
    console.log(
      `[Export DB] Baseline DB loaded: ${before.totalRows.toLocaleString()} stock rows, ${before.uniqueSymbols} symbols, ${before.minDate} -> ${before.maxDate} (macro_daily: ${before.macroRows.toLocaleString()} rows through ${before.macroMaxDate})`
    );

    console.log('[Export DB] Merging EOD deltas & backfill histories...');
    const deltaRes = await syncLatestDeltas(db, {
      force: true,
      onProgress: (msg) => console.log(`  [Delta] ${msg}`),
    });

    const summaryMid = readDbSummary(db);
    const yahooHealed = await healRemainingGappedViaYahoo(
      db,
      summaryMid.candleTable,
      summaryMid.dateCol,
      summaryMid.maxDate
    );

    const exported = db.export();
    const tempPath = `${outputPath}.tmp`;
    fs.writeFileSync(tempPath, exported);
    fs.renameSync(tempPath, outputPath);

    const after = readDbSummary(db);
    const sizeMb = (exported.byteLength / (1024 * 1024)).toFixed(2);

    console.log('\n=== Merged SQLite Database Ready ===');
    console.log(`File Path          : ${outputPath}`);
    console.log(`File Size          : ${sizeMb} MB (${exported.byteLength.toLocaleString()} bytes)`);
    console.log(`Baseline Version   : ${release.version}`);
    console.log(`Tables             : ${after.tables.join(', ')}`);
    console.log(`Stock Rows         : ${after.totalRows.toLocaleString()} (+${(after.totalRows - before.totalRows).toLocaleString()} net)`);
    console.log(`Unique Symbols     : ${after.uniqueSymbols}`);
    console.log(`Stock Date Range   : ${after.minDate} -> ${after.maxDate}`);
    console.log(`Macro Rows         : ${after.macroRows.toLocaleString()} (max date: ${after.macroMaxDate})`);
    console.log(`Active N500 List   : ${after.activeConstituents}`);
    console.log(`Corporate Alerts   : ${after.corporateAlerts}`);
    console.log(`Delta Status       : ${deltaRes.status} (synced: ${deltaRes.syncedCount}, macro: ${deltaRes.macroSyncedCount ?? 0})`);
    if (yahooHealed.length > 0) {
      console.log(`Yahoo Extra Healed : ${yahooHealed.join(', ')}`);
    }
  } finally {
    db.close();
  }
}

main().catch((err) => {
  console.error('[Export DB Failed]:', err);
  process.exit(1);
});
