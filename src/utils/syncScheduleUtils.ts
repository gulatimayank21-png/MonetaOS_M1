/**
 * Utilities for NSE Daily 6:30 PM IST Bhavcopy Schedule & Database Session Verification
 */

export interface SyncScheduleDetails {
  currentIstTime: string;
  isBeforeDailySync: boolean; // True if before 6:30 PM IST today
  expectedLatestTradingDate: string; // Latest expected NSE trading session YYYY-MM-DD in IST
  dbTradeDate: string; // e.g. "2026-09-15"
  dbTradeDateFormatted: string; // e.g. "Tuesday, 15 Sep 2026"
  headlineMessage: string;
  detailedScheduleNote: string;
  syncTimestampFormatted: string;
}

export interface ISTTimeInfo {
  year: number;
  month: number;
  day: number;
  dayOfWeek: number; // 0 = Sun, 1 = Mon, ..., 5 = Fri, 6 = Sat
  hour: number;
  minute: number;
  isBeforeDailySync: boolean;
  todayYMD: string;
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000; // Asia/Kolkata is fixed UTC+05:30 (no DST)

/**
 * Returns current IST time components deterministically using UTC+05:30 offset.
 * Immune to user's local browser timezone, DST, or Intl hour12/midnight quirks.
 */
export function getISTTimeInfo(now: Date = new Date()): ISTTimeInfo {
  const istDate = new Date(now.getTime() + IST_OFFSET_MS);

  const year = istDate.getUTCFullYear();
  const month = istDate.getUTCMonth() + 1;
  const day = istDate.getUTCDate();
  const dayOfWeek = istDate.getUTCDay();
  const hour = istDate.getUTCHours();
  const minute = istDate.getUTCMinutes();

  // Daily sync takes place at 18:30 IST (6:30 PM IST)
  const isBeforeDailySync = hour < 18 || (hour === 18 && minute < 30);
  const todayYMD = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

  return {
    year,
    month,
    day,
    dayOfWeek,
    hour,
    minute,
    isBeforeDailySync,
    todayYMD,
  };
}

/**
 * Computes the latest expected finalized NSE trading date (YYYY-MM-DD) in IST.
 *
 * Rules & Timezone Edge-Case Handling:
 * - Uses Asia/Kolkata (UTC+05:30) regardless of the client's local OS timezone.
 * - On weekdays (Mon-Fri) before 18:30 IST, today's Bhavcopy is not yet published,
 *   so the latest expected finalized session is the previous weekday (rolling Fri on Mon morning).
 * - On weekdays at or after 18:30 IST, today's EOD session is expected.
 * - On weekends (Sat/Sun), rolls back to Friday regardless of time of day.
 */
export function getExpectedLatestTradingDateIST(
  now: Date = new Date(),
  syncCutoffHour = 18,
  syncCutoffMinute = 30
): string {
  const ist = getISTTimeInfo(now);
  const cursor = new Date(Date.UTC(ist.year, ist.month - 1, ist.day));

  const isBeforeCutoff =
    ist.hour < syncCutoffHour || (ist.hour === syncCutoffHour && ist.minute < syncCutoffMinute);

  const isWeekday = ist.dayOfWeek >= 1 && ist.dayOfWeek <= 5;
  if (isWeekday && isBeforeCutoff) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  // Roll back weekends (Sunday = 0, Saturday = 6) to Friday
  while (cursor.getUTCDay() === 0 || cursor.getUTCDay() === 6) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
  }

  const y = cursor.getUTCFullYear();
  const m = String(cursor.getUTCMonth() + 1).padStart(2, '0');
  const d = String(cursor.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats a YYYY-MM-DD or ISO date string into a friendly Indian Standard Time string
 */
export function formatTradeDateFriendly(dateStr?: string): string {
  if (!dateStr || dateStr === 'N/A') return '15 Sep 2026';
  try {
    // If format is YYYY-MM-DD
    if (/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
      const [y, m, d] = dateStr.split('-').map(Number);
      const dateObj = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
      return new Intl.DateTimeFormat('en-IN', {
        timeZone: 'Asia/Kolkata',
        weekday: 'long',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }).format(dateObj);
    }

    const dateObj = new Date(dateStr);
    if (isNaN(dateObj.getTime())) return dateStr;
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      weekday: 'long',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(dateObj);
  } catch {
    return dateStr;
  }
}

/**
 * Computes complete sync schedule and verification explanation for UI
 */
export function getSyncScheduleDetails(
  dbMaxDate = '2026-09-15',
  fetchedAtIso?: string
): SyncScheduleDetails {
  const now = new Date();
  const istInfo = getISTTimeInfo(now);
  const expectedLatestTradingDate = getExpectedLatestTradingDateIST(now);
  const formattedTradeDate = formatTradeDateFriendly(dbMaxDate);

  // Determine if database date matches today or latest expected NSE session
  const isDbUpToDateWithToday = dbMaxDate === istInfo.todayYMD;
  const isDbUpToDateWithExpected = dbMaxDate >= expectedLatestTradingDate;

  let headlineMessage = '';
  let detailedScheduleNote = '';

  if (isDbUpToDateWithExpected && isDbUpToDateWithToday && !istInfo.isBeforeDailySync) {
    headlineMessage = `Calculations updated with today's finalized market close data (${formattedTradeDate})`;
    detailedScheduleNote = `Daily 6:30 PM IST Bhavcopy sync complete. All momentum rankings and 52W metrics reflect today's finalized market close.`;
  } else {
    headlineMessage = `Calculations are based on the latest finalized market session in database: ${formattedTradeDate}`;
    detailedScheduleNote = `NSE Bhavcopy is synced daily at 6:30 PM IST after market close. Until the 6:30 PM sync runs, all momentum cards and rankings reflect yesterday's / last finalized trading session (${formattedTradeDate}).`;
  }

  // Format the fetch/sync time
  let syncTimestampFormatted = `${formattedTradeDate}, 06:30 PM IST`;
  if (fetchedAtIso) {
    try {
      const d = new Date(fetchedAtIso);
      if (!isNaN(d.getTime())) {
        syncTimestampFormatted = new Intl.DateTimeFormat('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: 'numeric',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        }).format(d) + ' IST';
      }
    } catch {
      // fallback
    }
  }

  return {
    currentIstTime: `${String(istInfo.hour).padStart(2, '0')}:${String(istInfo.minute).padStart(2, '0')} IST`,
    isBeforeDailySync: istInfo.isBeforeDailySync,
    expectedLatestTradingDate,
    dbTradeDate: dbMaxDate,
    dbTradeDateFormatted: formattedTradeDate,
    headlineMessage,
    detailedScheduleNote,
    syncTimestampFormatted,
  };
}
