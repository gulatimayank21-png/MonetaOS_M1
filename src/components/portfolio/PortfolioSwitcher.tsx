import React, { useState } from 'react';
import {
  Users,
  Plus,
  Cloud,
  CloudOff,
  RefreshCw,
  Check,
  Shield,
  Trash2,
  Edit2,
  Sparkles,
} from 'lucide-react';
import { PortfolioMeta, CloudSyncStatus } from '../../services/multiPortfolioStore';
import { PortfolioLedgerState } from '../../utils/portfolioLedgerManager';

export interface PortfolioSwitcherProps {
  portfolios: PortfolioMeta[];
  activePortfolioId: string;
  activeMeta: PortfolioMeta;
  activeLedger: PortfolioLedgerState;
  syncStatus: CloudSyncStatus;
  lastSyncTime: Date | null;
  onSwitch: (id: string) => void;
  onCreate: (meta: Partial<PortfolioMeta>) => Promise<PortfolioMeta>;
  onUpdateMeta: (id: string, updates: Partial<PortfolioMeta>) => Promise<PortfolioMeta>;
  onDelete: (id: string) => Promise<void>;
  onCloseMenu?: () => void;
}

export const PortfolioSwitcher: React.FC<PortfolioSwitcherProps> = ({
  portfolios,
  activePortfolioId,
  activeMeta,
  activeLedger,
  syncStatus,
  lastSyncTime,
  onSwitch,
  onCreate,
  onUpdateMeta,
  onDelete,
  onCloseMenu,
}) => {
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingPortfolio, setEditingPortfolio] = useState<PortfolioMeta | null>(null);
  const [deletingPortfolio, setDeletingPortfolio] = useState<PortfolioMeta | null>(null);

  // Form states for new portfolio creation
  const [newName, setNewName] = useState('');
  const [newOwner, setNewOwner] = useState('');
  const [newCapital, setNewCapital] = useState(500000);
  const [newSip, setNewSip] = useState(25000);
  const [newBenchmark, setNewBenchmark] = useState('NIFTY 500');
  const [newNotes, setNewNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Calculate active portfolio total value
  const totalStockValue = activeLedger.holdings.reduce(
    (sum, h) => sum + h.quantity * (h.currentPrice || h.avgCostPrice),
    0
  );
  const activeNetWorth = totalStockValue + activeLedger.availableCash;

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setIsSubmitting(true);
    try {
      await onCreate({
        name: newName.trim(),
        ownerName: newOwner.trim() || 'Family Member',
        initialCapital: Number(newCapital) || 500000,
        monthlySipAmount: Number(newSip) || 25000,
        benchmark: newBenchmark,
        notes: newNotes.trim(),
      });
      setIsCreateModalOpen(false);
      setNewName('');
      setNewOwner('');
      setNewCapital(500000);
      setNewSip(25000);
      setNewNotes('');
      if (onCloseMenu) onCloseMenu();
    } catch (err) {
      console.error('Failed creating portfolio:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleEditSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPortfolio) return;
    setIsSubmitting(true);
    try {
      await onUpdateMeta(editingPortfolio.id, {
        name: editingPortfolio.name,
        ownerName: editingPortfolio.ownerName,
        initialCapital: editingPortfolio.initialCapital,
        monthlySipAmount: editingPortfolio.monthlySipAmount,
        notes: editingPortfolio.notes,
      });
      setIsEditModalOpen(false);
      setEditingPortfolio(null);
      if (onCloseMenu) onCloseMenu();
    } catch (err) {
      console.error('Failed editing portfolio:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="w-full">
      {/* Portfolio Section Header inside Tools Dropdown */}
      <div className="px-3 py-2 bg-slate-900 text-white rounded-t-xl flex items-center justify-between">
        <div className="flex items-center gap-1.5">
          <Users className="w-3.5 h-3.5 text-emerald-400" />
          <span className="text-[11px] font-bold tracking-tight uppercase text-slate-200">
            Family Portfolios
          </span>
        </div>

        {/* Cloud Sync Telemetry Badge */}
        <div
          className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-[10px] font-mono text-slate-300"
          title={
            syncStatus === 'synced'
              ? `Cloud Firestore Synced • ${lastSyncTime ? lastSyncTime.toLocaleTimeString() : 'Live'}`
              : syncStatus === 'syncing'
              ? 'Syncing changes to Firestore Cloud...'
              : 'Offline Mode: Changes saved to local storage'
          }
        >
          {syncStatus === 'synced' ? (
            <>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span className="text-emerald-400 font-semibold flex items-center gap-1">
                <Cloud className="w-2.5 h-2.5 inline" />
                Cloud Live
              </span>
            </>
          ) : syncStatus === 'syncing' ? (
            <>
              <RefreshCw className="w-2.5 h-2.5 text-blue-400 animate-spin" />
              <span className="text-blue-400">Syncing...</span>
            </>
          ) : (
            <>
              <CloudOff className="w-2.5 h-2.5 text-amber-400" />
              <span className="text-amber-400">Local</span>
            </>
          )}
        </div>
      </div>

      {/* List of Accounts */}
      <div className="p-2 space-y-1 bg-slate-950/80 border-x border-b border-slate-800 max-h-56 overflow-y-auto">
        {portfolios.map((p) => {
          const isActive = p.id === activePortfolioId;
          return (
            <div
              key={p.id}
              className={`flex items-center justify-between p-2 rounded-lg transition-all ${
                isActive
                  ? 'bg-emerald-500/15 border border-emerald-500/40 text-white'
                  : 'hover:bg-slate-800/70 text-slate-300 border border-transparent'
              }`}
            >
              <button
                onClick={() => {
                  onSwitch(p.id);
                  if (onCloseMenu) onCloseMenu();
                }}
                className="flex-1 text-left flex items-center gap-2 cursor-pointer min-w-0"
              >
                <div
                  className={`w-6 h-6 rounded-md flex items-center justify-center text-[10px] font-bold shrink-0 ${
                    isActive
                      ? 'bg-emerald-500 text-slate-950 shadow-xs'
                      : 'bg-slate-800 text-slate-300 border border-slate-700'
                  }`}
                >
                  {p.ownerName ? p.ownerName.charAt(0).toUpperCase() : 'P'}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-bold truncate flex items-center gap-1">
                    <span className="truncate">{p.name}</span>
                    {isActive && <Check className="w-3 h-3 text-emerald-400 shrink-0" />}
                  </div>
                  <div className="text-[9px] text-slate-400 font-mono truncate">
                    {p.ownerName} {isActive ? `• ₹${(activeNetWorth / 100000).toFixed(1)}L` : `• ₹${(p.initialCapital / 100000).toFixed(1)}L Cap`}
                  </div>
                </div>
              </button>

              {/* Action buttons (Edit / Delete) */}
              <div className="flex items-center gap-1 ml-1.5 shrink-0">
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setEditingPortfolio(p);
                    setIsEditModalOpen(true);
                  }}
                  className="p-1 rounded-md text-slate-400 hover:text-white hover:bg-slate-700 transition-colors"
                  title="Edit Portfolio Settings"
                >
                  <Edit2 className="w-3 h-3" />
                </button>

                {portfolios.length > 1 && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      setDeletingPortfolio(p);
                    }}
                    className="p-1 rounded-md text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 transition-colors"
                    title="Delete Portfolio"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {/* "+ Add New Family Portfolio" Action Button */}
        <button
          onClick={() => setIsCreateModalOpen(true)}
          className="w-full mt-1.5 flex items-center justify-center gap-1.5 py-1.5 rounded-lg text-[11px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>+ Add Family Portfolio</span>
        </button>
      </div>

      {/* CREATE NEW PORTFOLIO MODAL */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden text-white font-sans animate-in zoom-in-95">
            <div className="p-4 sm:p-5 border-b border-slate-800 bg-slate-950/70 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-400" />
                  Create New Family Portfolio
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Set up a separate momentum compounding ledger in Cloud Firestore.
                </p>
              </div>
              <button
                onClick={() => setIsCreateModalOpen(false)}
                className="text-slate-400 hover:text-white text-lg font-bold px-2 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-4 sm:p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Portfolio Name *
                </label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Spouse Portfolio, Parents Corpus, HUF Account"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-hidden focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Owner / Member Name
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Priya Gulati"
                    value={newOwner}
                    onChange={(e) => setNewOwner(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-hidden focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Benchmark Index
                  </label>
                  <select
                    value={newBenchmark}
                    onChange={(e) => setNewBenchmark(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-hidden focus:border-emerald-500"
                  >
                    <option value="NIFTY 500">Nifty 500</option>
                    <option value="NIFTY 50">Nifty 50</option>
                    <option value="NIFTY MIDCAP 150">Nifty Midcap 150</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Starting Capital (₹)
                  </label>
                  <input
                    type="number"
                    step="10000"
                    min="10000"
                    value={newCapital}
                    onChange={(e) => setNewCapital(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-hidden focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Monthly SIP (₹)
                  </label>
                  <input
                    type="number"
                    step="5000"
                    min="0"
                    value={newSip}
                    onChange={(e) => setNewSip(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-hidden focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Notes / Investment Mandate
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Long term retirement corpus with weekly Wednesday rebalancing"
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-hidden focus:border-emerald-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !newName.trim()}
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors shadow-md disabled:opacity-50 cursor-pointer"
                >
                  {isSubmitting ? 'Creating...' : 'Create Portfolio'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EDIT PORTFOLIO MODAL */}
      {isEditModalOpen && editingPortfolio && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden text-white font-sans animate-in zoom-in-95">
            <div className="p-4 sm:p-5 border-b border-slate-800 bg-slate-950/70 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-white flex items-center gap-2">
                  <Edit2 className="w-4 h-4 text-emerald-400" />
                  Edit Portfolio Settings
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Update metadata and investment parameters.
                </p>
              </div>
              <button
                onClick={() => {
                  setIsEditModalOpen(false);
                  setEditingPortfolio(null);
                }}
                className="text-slate-400 hover:text-white text-lg font-bold px-2 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleEditSubmit} className="p-4 sm:p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Portfolio Name
                </label>
                <input
                  type="text"
                  required
                  value={editingPortfolio.name}
                  onChange={(e) =>
                    setEditingPortfolio({ ...editingPortfolio, name: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-hidden focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Owner / Member Name
                  </label>
                  <input
                    type="text"
                    value={editingPortfolio.ownerName}
                    onChange={(e) =>
                      setEditingPortfolio({ ...editingPortfolio, ownerName: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-hidden focus:border-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Monthly SIP (₹)
                  </label>
                  <input
                    type="number"
                    step="5000"
                    min="0"
                    value={editingPortfolio.monthlySipAmount}
                    onChange={(e) =>
                      setEditingPortfolio({
                        ...editingPortfolio,
                        monthlySipAmount: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white font-mono focus:outline-hidden focus:border-emerald-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">Notes</label>
                <textarea
                  rows={2}
                  value={editingPortfolio.notes || ''}
                  onChange={(e) =>
                    setEditingPortfolio({ ...editingPortfolio, notes: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-700 text-xs text-white focus:outline-hidden focus:border-emerald-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setIsEditModalOpen(false);
                    setEditingPortfolio(null);
                  }}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition-colors shadow-md cursor-pointer"
                >
                  {isSubmitting ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* DELETE PORTFOLIO CONFIRM MODAL */}
      {deletingPortfolio && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl w-full max-w-sm shadow-2xl p-5 text-white font-sans space-y-4">
            <div className="w-10 h-10 rounded-xl bg-rose-500/20 text-rose-400 border border-rose-500/30 flex items-center justify-center mx-auto">
              <Trash2 className="w-5 h-5 text-rose-400" />
            </div>
            <div className="text-center space-y-1">
              <h4 className="font-bold text-sm text-white">Delete Portfolio?</h4>
              <p className="text-xs text-slate-400">
                Are you sure you want to delete portfolio "{deletingPortfolio.name}"? This action cannot be undone.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setDeletingPortfolio(null)}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-400 hover:text-white transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const targetId = deletingPortfolio.id;
                  setDeletingPortfolio(null);
                  await onDelete(targetId);
                }}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-500 text-white transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
