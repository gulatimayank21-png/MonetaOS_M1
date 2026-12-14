import React, { useState } from 'react';
import { Clock, Database, ShieldCheck, AlertCircle, CalendarClock, DownloadCloud, Sparkles, ChevronDown, ChevronUp, Layers, Download, Loader2 } from 'lucide-react';
import { DataFetchInfo } from '../types';
import { getSyncScheduleDetails } from '../utils/syncScheduleUtils';
import { exportAndDownloadMergedDb, ExportedDatabasePayload } from '../utils/dbExport';

interface DataFreshnessBarProps {
  dataFetchInfo: DataFetchInfo;
  isComputing?: boolean;
  onRefreshLive?: () => void;
  activeConstituentsCount?: number;
  dbVersion?: string;
  dbSyncStatus?: string;
  dbSyncProgress?: number;
  dbSyncMessage?: string;
  deltaSyncCount?: number;
  isDbReady?: boolean;
  onExportMergedDb?: () => Promise<ExportedDatabasePayload>;
}

export const DataFreshnessBar: React.FC<DataFreshnessBarProps> = ({
  dataFetchInfo,
  activeConstituentsCount = 500,
  dbVersion = 'v2.1.0',
  dbSyncStatus = 'ready',
  dbSyncProgress = 0,
  dbSyncMessage,
  isDbReady = false,
  onExportMergedDb,
}) => {
  const [isExpanded, setIsExpanded] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const handleDownloadClick = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!onExportMergedDb || !isDbReady || isExporting) return;
    setIsExporting(true);
    try {
      await exportAndDownloadMergedDb(onExportMergedDb);
    } catch (err) {
      console.error('Merged DB export error:', err);
    } finally {
      setIsExporting(false);
    }
  };

  const syncDetails = getSyncScheduleDetails(
    dataFetchInfo.dbTradeDate || '2026-09-15',
    dataFetchInfo.fetchedAt
  );

  const isDownloading = dbSyncStatus === 'downloading';
  const isChecking = dbSyncStatus === 'checking';

  return (
    <div className="w-full bg-slate-900 border border-slate-800 rounded-2xl p-4 sm:p-5 text-slate-200 transition-all space-y-3">
      {/* Top summary row (clickable to expand details) */}
      <div
        onClick={() => setIsExpanded((prev) => !prev)}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 cursor-pointer select-none group"
      >
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 shrink-0">
            <CalendarClock className="w-4 h-4" />
          </div>
          <div className="space-y-0.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <span className="inline-block w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                NSE Bhavcopy EOD Pipeline
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-950 text-emerald-300 border border-emerald-800/60">
                DB {dbVersion}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-800 text-slate-300 border border-slate-700">
                Session: {syncDetails.dbTradeDateFormatted}
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-950/60 text-amber-300 border border-amber-800/50">
                Daily Cadence: 6:30 PM IST
              </span>
            </div>
            <p className="text-[11px] text-slate-400 group-hover:text-slate-200 transition-colors">
              {syncDetails.headlineMessage}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2.5 self-end sm:self-auto shrink-0">
          {onExportMergedDb && (
            <button
              type="button"
              id="btn-download-merged-db-footer"
              onClick={handleDownloadClick}
              disabled={!isDbReady || isExporting}
              title="Download merged SQLite database (.db) containing baseline + all synced EOD deltas"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-slate-700 transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
            >
              {isExporting ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <Download className="w-3 h-3" />
              )}
              <span>{isExporting ? 'Exporting...' : 'Download .db'}</span>
            </button>
          )}
          <span className="text-[11px] text-slate-400 font-medium group-hover:text-emerald-400 transition-colors flex items-center gap-1">
            {isExpanded ? 'Hide Architecture Specs' : 'View Setup & Specs'}
            {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </span>
        </div>
      </div>

      {/* Expanded Architecture and Source Specification */}
      {isExpanded && (
        <div className="pt-3 border-t border-slate-800 text-xs space-y-2.5 animate-in fade-in slide-in-from-top-1">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="bg-slate-800/70 border border-slate-700/60 rounded-xl p-3 space-y-1">
              <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider font-mono flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-amber-400" />
                <span>Sync Cadence</span>
              </div>
              <p className="text-slate-200 leading-snug">
                {syncDetails.detailedScheduleNote}
              </p>
            </div>

            <div className="bg-slate-800/70 border border-slate-700/60 rounded-xl p-3 space-y-1">
              <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider font-mono flex items-center gap-1.5">
                <Database className="w-3.5 h-3.5 text-emerald-400" />
                <span>Data Ingestion</span>
              </div>
              <p className="text-slate-200 leading-snug">
                Official Bhavcopy &amp; constituent weights across {activeConstituentsCount} active stocks.
              </p>
            </div>

            <div className="bg-slate-800/70 border border-slate-700/60 rounded-xl p-3 space-y-1">
              <div className="text-[11px] font-semibold text-slate-400 uppercase tracking-wider font-mono flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-indigo-400" />
                <span>Integrity &amp; Audit</span>
              </div>
              <p className="text-slate-200 leading-snug">
                Verified Database Trade Date: <strong className="text-emerald-300 font-mono">{syncDetails.dbTradeDate}</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 pt-1">
            <span>
              Source: <span className="text-slate-200 font-medium">{dataFetchInfo.source}</span>
            </span>
            <span>
              Last Ingestion Check: <span className="text-slate-200 font-mono">{syncDetails.syncTimestampFormatted}</span>
            </span>
          </div>
        </div>
      )}

      {/* Download / Sync Progress Bar */}
      {(isDownloading || isChecking) && (
        <div className="bg-slate-800/90 border border-slate-700 rounded-lg p-3 space-y-2 animate-in fade-in duration-200">
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span className="flex items-center gap-1.5 font-medium text-emerald-400">
              <DownloadCloud className="w-4 h-4 animate-bounce" />
              {dbSyncMessage || (isDownloading ? 'Downloading latest database release...' : 'Checking database version...')}
            </span>
            <span className="font-mono text-slate-400">{dbSyncProgress > 0 ? `${dbSyncProgress}%` : ''}</span>
          </div>
          {isDownloading && (
            <div className="w-full bg-slate-700 rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-emerald-500 h-full transition-all duration-300 ease-out rounded-full"
                style={{ width: `${Math.max(dbSyncProgress, 5)}%` }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
