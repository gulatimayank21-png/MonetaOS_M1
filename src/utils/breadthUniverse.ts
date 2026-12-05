import type { Database } from 'sql.js';
import { INITIAL_NIFTY500_STOCKS } from '../data/nifty500Data';
import { CorporateActionAlertItem, Nifty500ConstituentMeta } from '../types';
import { normalizeCorporateActionAlert } from './corporateActionsFeed';

export type BreadthUniverseSource =
  | 'nifty500_active'
  | 'index_universe_history'
  | 'baseline_nifty500';

export interface ActiveNifty500Resolution {
  activeSet: Set<string>;
  source: BreadthUniverseSource;
  constituents: Nifty500ConstituentMeta[];
}

function getTableNames(db: Database): string[] {
  const res = db.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
  );
  return res[0]?.values ? res[0].values.map((v) => String(v[0]).toLowerCase()) : [];
}

/**
 * Resolves the authoritative active Nifty 500 constituent set from SQLite:
 * 1) `nifty500_active_constituents` (synced daily from official NSE ind_nifty500list.csv)
 * 2) `index_universe_history` (point-in-time active members on `asOfDate`)
 * 3) `INITIAL_NIFTY500_STOCKS` baseline (500 constituents)
 */
export function resolveActiveNifty500UniverseFromDb(
  db: Database,
  asOfDate?: string
): ActiveNifty500Resolution {
  const tables = getTableNames(db);

  // 1. Prefer daily-synced official NSE Nifty 500 constituent list
  if (tables.includes('nifty500_active_constituents')) {
    try {
      const res = db.exec(
        'SELECT symbol, company_name, industry, isin FROM nifty500_active_constituents;'
      );
      const rows = res[0]?.values || [];
      if (rows.length >= 100) {
        const activeSet = new Set<string>();
        const constituents: Nifty500ConstituentMeta[] = [];
        for (const row of rows) {
          const sym = String(row[0] || '')
            .trim()
            .toUpperCase()
            .replace(/\.NS$/i, '');
          if (!sym || activeSet.has(sym)) continue;
          activeSet.add(sym);
          constituents.push({
            symbol: sym,
            companyName: row[1] ? String(row[1]) : undefined,
            industry: row[2] ? String(row[2]) : undefined,
            isin: row[3] ? String(row[3]) : undefined,
          });
        }
        if (activeSet.size >= 100) {
          return { activeSet, source: 'nifty500_active', constituents };
        }
      }
    } catch (e) {
      console.warn('[Nifty500 Universe] Error querying nifty500_active_constituents:', e);
    }
  }

  // 2. Fallback to point-in-time index_universe_history
  if (tables.includes('index_universe_history') && asOfDate) {
    try {
      const stmt = db.prepare(
        `SELECT DISTINCT symbol FROM index_universe_history
         WHERE effective_from <= ? AND (effective_to IS NULL OR effective_to = '' OR effective_to > ?);`
      );
      stmt.bind([asOfDate, asOfDate]);
      const activeSet = new Set<string>();
      const constituents: Nifty500ConstituentMeta[] = [];
      while (stmt.step()) {
        const row = stmt.get();
        const sym = String(row[0] || '')
          .trim()
          .toUpperCase()
          .replace(/\.NS$/i, '');
        if (!sym || activeSet.has(sym)) continue;
        activeSet.add(sym);
        constituents.push({ symbol: sym });
      }
      stmt.free();
      if (activeSet.size >= 100) {
        return { activeSet, source: 'index_universe_history', constituents };
      }
    } catch (e) {
      console.warn('[Nifty500 Universe] Error querying index_universe_history:', e);
    }
  }

  // 3. Final fallback: verified 500-stock baseline list
  const activeSet = new Set<string>();
  const constituents: Nifty500ConstituentMeta[] = [];
  for (const s of INITIAL_NIFTY500_STOCKS) {
    const sym = s.ticker.trim().toUpperCase().replace(/\.NS$/i, '');
    if (!sym || activeSet.has(sym)) continue;
    activeSet.add(sym);
    constituents.push({
      symbol: sym,
      companyName: s.name,
      industry: s.sector,
    });
  }
  return { activeSet, source: 'baseline_nifty500', constituents };
}

/**
 * Reads persisted corporate action alerts from SQLite (populated via EOD delta sync).
 */
export function readCorporateAlertsFromDb(
  db: Database,
  nifty500Set?: Set<string>
): CorporateActionAlertItem[] {
  const tables = getTableNames(db);
  if (!tables.includes('corporate_action_alerts')) return [];

  try {
    const res = db.exec(
      `SELECT symbol, series, subject, action_type, ex_date, ex_date_iso, record_date, ca_broadcast_date, is_macro_instrument, is_nifty500
       FROM corporate_action_alerts;`
    );
    const rows = res[0]?.values || [];
    return rows.map((r) =>
      normalizeCorporateActionAlert(
        {
          symbol: r[0],
          series: r[1],
          subject: r[2],
          action_type: r[3],
          ex_date: r[4],
          ex_date_iso: r[5],
          record_date: r[6],
          ca_broadcast_date: r[7],
          is_macro_instrument: r[8],
          is_nifty500: r[9],
        },
        undefined,
        nifty500Set
      )
    );
  } catch (e) {
    console.warn('[Corporate Alerts DB] Error reading corporate_action_alerts:', e);
    return [];
  }
}
