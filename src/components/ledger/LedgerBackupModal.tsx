import React, { useState } from 'react';
import {
  Download,
  Upload,
  Copy,
  Check,
  X,
  FileText,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import {
  PortfolioLedgerState,
  exportLedgerBackupJson,
  parseAndValidateLedgerJson,
} from '../../utils/portfolioLedgerManager';

interface LedgerBackupModalProps {
  isOpen: boolean;
  onClose: () => void;
  ledger: PortfolioLedgerState;
  onRestoreLedger: (restored: PortfolioLedgerState) => void;
}

export const LedgerBackupModal: React.FC<LedgerBackupModalProps> = ({
  isOpen,
  onClose,
  ledger,
  onRestoreLedger,
}) => {
  const [activeTab, setActiveTab] = useState<'BACKUP' | 'RESTORE'>('BACKUP');
  const [copied, setCopied] = useState(false);
  const [restoreJsonInput, setRestoreJsonInput] = useState('');
  const [restoreError, setRestoreError] = useState<string | null>(null);
  const [restoreSuccess, setRestoreSuccess] = useState<string | null>(null);

  if (!isOpen) return null;

  const backupJsonString = exportLedgerBackupJson(ledger);

  const handleCopyJson = () => {
    navigator.clipboard.writeText(backupJsonString);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadJsonFile = () => {
    const blob = new Blob([backupJsonString], { type: 'application/json;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute(
      'download',
      `moneta_portfolio_ledger_backup_${new Date().toISOString().split('T')[0]}.json`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      setRestoreJsonInput(text);
      setRestoreError(null);
    };
    reader.onerror = () => {
      setRestoreError('Failed to read file from disk');
    };
    reader.readAsText(file);
  };

  const handleApplyRestore = () => {
    setRestoreError(null);
    setRestoreSuccess(null);

    if (!restoreJsonInput.trim()) {
      setRestoreError('Please paste or upload a valid JSON backup file.');
      return;
    }

    const res = parseAndValidateLedgerJson(restoreJsonInput);
    if (!res.success || !res.ledger) {
      setRestoreError(res.error || 'Failed to parse ledger JSON backup.');
      return;
    }

    onRestoreLedger(res.ledger);
    setRestoreSuccess(
      `Successfully restored ledger with ${res.ledger.holdings.length} active positions and ${res.ledger.closedPositions.length} closed records!`
    );
    setTimeout(() => {
      onClose();
    }, 1200);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-xl w-full overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-slate-900 text-emerald-400 flex items-center justify-center shadow-xs">
              <FileText className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-slate-950 text-sm sm:text-base">
                Portfolio Ledger Backup &amp; File Archive
              </h3>
              <p className="text-xs text-slate-500">
                Export, download, or restore complete transaction history &amp; lots
              </p>
            </div>
          </div>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Selector */}
        <div className="flex border-b border-slate-200 px-5 pt-3 bg-white">
          <button
            onClick={() => {
              setActiveTab('BACKUP');
              setRestoreError(null);
              setRestoreSuccess(null);
            }}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'BACKUP'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download &amp; Export Backup</span>
          </button>

          <button
            onClick={() => {
              setActiveTab('RESTORE');
              setRestoreError(null);
              setRestoreSuccess(null);
            }}
            className={`pb-2.5 px-3 text-xs font-bold border-b-2 transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'RESTORE'
                ? 'border-slate-900 text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Restore From File</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto space-y-4 text-xs">
          {activeTab === 'BACKUP' ? (
            <div className="space-y-3">
              <p className="text-slate-600">
                This backup contains the <strong>complete portfolio ledger state</strong>, including all{' '}
                <strong>{ledger.holdings.length} active holdings</strong>, individual purchase lots with entry dates
                and fill prices, and <strong>{ledger.closedPositions.length} historical closed trades</strong>.
              </p>

              {/* JSON preview */}
              <div className="relative">
                <textarea
                  readOnly
                  value={backupJsonString}
                  rows={8}
                  className="w-full p-3 font-mono text-[11px] bg-slate-900 text-emerald-400 rounded-xl border border-slate-800 focus:outline-hidden"
                />
                <button
                  onClick={handleCopyJson}
                  className="absolute right-3 top-3 px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-[11px] font-semibold flex items-center gap-1 cursor-pointer transition-colors shadow-xs"
                >
                  {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                  <span>{copied ? 'Copied!' : 'Copy JSON'}</span>
                </button>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                <span className="text-[11px] text-slate-500 font-mono">
                  Schema: moneta_portfolio_ledger_full_v1
                </span>
                <button
                  onClick={handleDownloadJsonFile}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white font-bold hover:bg-slate-800 transition-colors shadow-xs cursor-pointer"
                >
                  <Download className="w-4 h-4 text-emerald-400" />
                  <span>Download .JSON Backup File</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2.5 text-amber-900">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="text-[11px]">
                  <strong>Warning:</strong> Restoring will replace your current active holdings and closed ledger
                  with the contents of the imported JSON file.
                </div>
              </div>

              {/* File upload trigger */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Upload Backup JSON File:
                </label>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileUpload}
                  className="block w-full text-xs text-slate-500 file:mr-3 file:py-2 file:px-3 file:rounded-xl file:border-0 file:text-xs file:font-semibold file:bg-slate-900 file:text-white hover:file:bg-slate-800 cursor-pointer"
                />
              </div>

              {/* Paste JSON text */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Or Paste JSON Text:
                </label>
                <textarea
                  value={restoreJsonInput}
                  onChange={(e) => {
                    setRestoreJsonInput(e.target.value);
                    setRestoreError(null);
                  }}
                  placeholder="Paste { ... } portfolio ledger JSON backup here..."
                  rows={6}
                  className="w-full p-3 font-mono text-[11px] bg-slate-50 text-slate-900 rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                />
              </div>

              {restoreError && (
                <div className="p-2.5 rounded-xl bg-rose-50 text-rose-800 border border-rose-200 text-xs font-medium">
                  {restoreError}
                </div>
              )}

              {restoreSuccess && (
                <div className="p-2.5 rounded-xl bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs font-medium flex items-center gap-1.5">
                  <Check className="w-4 h-4 text-emerald-600" />
                  <span>{restoreSuccess}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleApplyRestore}
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Restore Ledger</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
