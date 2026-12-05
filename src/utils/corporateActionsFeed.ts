import { CorporateActionAlertItem } from '../types';
import { getISTTimeInfo } from './syncScheduleUtils';

export const CORPORATE_ALERTS_REMOTE_URL =
  'https://gulatimayank21-png.github.io/MonetaOS_M1/corporate_alerts.json';

const MONTH_MAP: Record<string, string> = {
  JAN: '01',
  FEB: '02',
  MAR: '03',
  APR: '04',
  MAY: '05',
  JUN: '06',
  JUL: '07',
  AUG: '08',
  SEP: '09',
  OCT: '10',
  NOV: '11',
  DEC: '12',
};

/**
 * Parses NSE corporate action date strings (e.g. '05-Dec-2026', '2026-12-05', '05/12/2026')
 * into canonical 'YYYY-MM-DD' format.
 */
export function parseCorporateActionDateIso(raw?: string | null): string | null {
  if (!raw) return null;
  const s = String(raw).trim();
  if (!s || s === '-' || s.toUpperCase() === 'N/A' || s.toLowerCase() === 'null') {
    return null;
  }

  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return s;
  }

  // DD-Mon-YYYY (e.g., 05-Dec-2026)
  const monMatch = s.match(/^(\d{1,2})[-/\s]([A-Za-z]{3,9})[-/\s](\d{4})$/);
  if (monMatch) {
    const day = monMatch[1].padStart(2, '0');
    const monKey = monMatch[2].slice(0, 3).toUpperCase();
    const month = MONTH_MAP[monKey];
    if (month) {
      return `${monMatch[3]}-${month}-${day}`;
    }
  }

  // DD-MM-YYYY or DD/MM/YYYY
  const dmyMatch = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4})$/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    return `${dmyMatch[3]}-${month}-${day}`;
  }

  return null;
}

export function classifyCorporateActionType(
  subject?: string
): CorporateActionAlertItem['actionType'] {
  const s = (subject || '').toLowerCase();
  if (s.includes('split') || s.includes('sub-division') || s.includes('sub division')) {
    return 'SPLIT';
  }
  if (s.includes('bonus')) return 'BONUS';
  if (s.includes('demerger') || s.includes('spin-off') || s.includes('spin off')) {
    return 'DEMERGER';
  }
  if (s.includes('merger') || s.includes('amalgamation')) return 'MERGER';
  return 'OTHER';
}

function diffCalendarDays(fromYmd: string, toYmd: string): number | null {
  const a = new Date(`${fromYmd}T00:00:00Z`).getTime();
  const b = new Date(`${toYmd}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((b - a) / 86400000);
}

/**
 * Normalizes a raw corporate alert record (from JSON payload or SQLite row)
 * with IST-relative countdown and timing classification.
 */
export function normalizeCorporateActionAlert(
  raw: any,
  todayIstYmd?: string,
  nifty500Tickers?: Set<string>
): CorporateActionAlertItem {
  const todayYmd = todayIstYmd || getISTTimeInfo().todayYMD;
  const symbol = String(raw.symbol || '')
    .trim()
    .toUpperCase()
    .replace(/\.NS$/i, '');
  const subject = String(raw.subject || '').trim();
  const exDate = raw.ex_date ?? raw.exDate ?? undefined;
  const exDateIso =
    (raw.ex_date_iso ?? raw.exDateIso ?? parseCorporateActionDateIso(exDate)) || null;
  const actionType =
    raw.action_type ?? raw.actionType ?? classifyCorporateActionType(subject);

  const daysUntilEx = exDateIso ? diffCalendarDays(todayYmd, exDateIso) : null;
  let timingStatus: CorporateActionAlertItem['timingStatus'] = 'UNKNOWN';
  if (daysUntilEx !== null) {
    if (daysUntilEx === 0) timingStatus = 'TODAY';
    else if (daysUntilEx > 0) timingStatus = 'UPCOMING';
    else timingStatus = 'RECENT';
  }

  const isNifty500 =
    typeof raw.is_nifty500 === 'boolean'
      ? raw.is_nifty500
      : typeof raw.is_nifty500 === 'number'
      ? raw.is_nifty500 === 1
      : typeof raw.isNifty500 === 'boolean'
      ? raw.isNifty500
      : Boolean(nifty500Tickers?.has(symbol));

  return {
    symbol,
    series: raw.series ? String(raw.series) : undefined,
    subject,
    actionType,
    exDate: exDate ? String(exDate) : undefined,
    exDateIso,
    recordDate: raw.record_date ?? raw.recordDate ? String(raw.record_date ?? raw.recordDate) : undefined,
    caBroadcastDate:
      raw.ca_broadcast_date ?? raw.caBroadcastDate
        ? String(raw.ca_broadcast_date ?? raw.caBroadcastDate)
        : undefined,
    isMacroInstrument: Boolean(raw.is_macro_instrument ?? raw.isMacroInstrument),
    isNifty500,
    daysUntilEx,
    timingStatus,
  };
}

/**
 * Deduplicates and sorts corporate alerts (TODAY & UPCOMING first, then RECENT descending).
 */
export function mergeCorporateActionAlerts(
  sources: CorporateActionAlertItem[][],
  todayIstYmd?: string,
  nifty500Tickers?: Set<string>
): CorporateActionAlertItem[] {
  const map = new Map<string, CorporateActionAlertItem>();
  for (const list of sources) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const item = normalizeCorporateActionAlert(raw, todayIstYmd, nifty500Tickers);
      if (!item.symbol || !item.subject) continue;
      const key = `${item.symbol}|${item.exDateIso || item.exDate || ''}|${item.subject.toUpperCase()}`;
      const existing = map.get(key);
      if (!existing || (!existing.isNifty500 && item.isNifty500)) {
        map.set(key, item);
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    const aUpcoming = a.daysUntilEx !== null && a.daysUntilEx >= 0;
    const bUpcoming = b.daysUntilEx !== null && b.daysUntilEx >= 0;
    if (aUpcoming && !bUpcoming) return -1;
    if (!aUpcoming && bUpcoming) return 1;
    if (aUpcoming && bUpcoming) {
      return (a.daysUntilEx ?? 9999) - (b.daysUntilEx ?? 9999);
    }
    // Recent: newest ex-date first
    return (b.exDateIso || '').localeCompare(a.exDateIso || '');
  });
}

/**
 * Builds a ticker -> upcoming/today alerts lookup map for highlighting holdings & momentum candidates.
 */
export function buildUpcomingCorporateActionMap(
  alerts: CorporateActionAlertItem[]
): Map<string, CorporateActionAlertItem[]> {
  const map = new Map<string, CorporateActionAlertItem[]>();
  for (const alert of alerts) {
    if (alert.timingStatus !== 'UPCOMING' && alert.timingStatus !== 'TODAY') {
      continue;
    }
    const key = alert.symbol.toUpperCase().replace(/\.NS$/i, '');
    const list = map.get(key) || [];
    list.push(alert);
    map.set(key, list);
  }
  return map;
}

export function formatCorporateActionExLabel(alert: CorporateActionAlertItem): string {
  if (alert.timingStatus === 'TODAY') return 'Today';
  if (alert.exDateIso) {
    const dt = new Date(`${alert.exDateIso}T00:00:00Z`);
    if (!isNaN(dt.getTime())) {
      return dt.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        timeZone: 'UTC',
      });
    }
  }
  return alert.exDate || 'TBD';
}

/**
 * Fetches corporate action alerts from local static/API endpoints or GitHub Pages.
 */
export async function fetchCorporateActionAlertsFeed(
  nifty500Tickers?: Set<string>
): Promise<{ alerts: CorporateActionAlertItem[]; updatedAt?: string }> {
  const urls = [
    '/api/corporate-actions',
    '/corporate_alerts.json',
    `${CORPORATE_ALERTS_REMOTE_URL}?t=${Date.now()}`,
  ];

  for (const url of urls) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) continue;
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) continue;
      const json = await res.json();
      const rawAlerts = Array.isArray(json?.alerts) ? json.alerts : [];
      if (rawAlerts.length > 0 || json?.updated_at) {
        return {
          alerts: mergeCorporateActionAlerts([rawAlerts], undefined, nifty500Tickers),
          updatedAt: json.updated_at,
        };
      }
    } catch {
      // Try next fallback URL
    }
  }

  return { alerts: [] };
}
