import React, { useState, useMemo } from 'react';
import {
  CheckCircle2,
  AlertTriangle,
  RotateCcw,
  Clock,
  Layers,
  ArrowRight,
  Shield,
  Zap,
  TrendingUp,
  TrendingDown,
  DollarSign,
  Lock,
  Unlock,
  RefreshCw,
  Trash2,
  PlusCircle,
  Filter,
  Check,
  ExternalLink,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import {
  PortfolioLedgerState,
  StagingRebalanceOrder,
  StagingSignalType,
  ExecutionFailureReason,
  commitRebalanceOrderFills,
} from '../../utils/portfolioLedgerManager';
import { CorporateActionAlertItem, StockRecord } from '../../types';
import { CorporateActionBadge } from '../CorporateActionBadge';

interface RebalanceStagingGridProps {
  ledger: PortfolioLedgerState;
  onUpdateLedger: (updated: PortfolioLedgerState) => void;
  stagingOrders: StagingRebalanceOrder[];
  onUpdateStagingOrders: (orders: StagingRebalanceOrder[]) => void;
  universeStocks: StockRecord[];
  onResetStaging: () => void;
  onNavigateToLedger?: () => void;
  cashPreview: {
    cashReleased: number;
    cashRequired: number;
    netCashFlow: number;
    newAvailableCash: number;
    goldDeployed: number;
    projectedPostRebalanceCash?: number;
    finalBuffer: number;
  };
  additionalCapital?: number;
  eodTradeDate?: string;
  snapshotEodDate?: string;
  corporateActionsMap?: Map<string, CorporateActionAlertItem[]>;
}

export const RebalanceStagingGrid: React.FC<RebalanceStagingGridProps> = ({
  ledger,
  onUpdateLedger,
  stagingOrders,
  onUpdateStagingOrders,
  universeStocks,
  onResetStaging,
  onNavigateToLedger,
  cashPreview,
  additionalCapital = 0,
  eodTradeDate,
  snapshotEodDate,
  corporateActionsMap,
}) => {
  // Tab view: 'RETRY_QUEUE' | 'COMPLETED' | 'ALL'
  const [activeTab, setActiveTab] = useState<'RETRY_QUEUE' | 'COMPLETED' | 'ALL'>('RETRY_QUEUE');
  const [filterReason, setFilterReason] = useState<string>('ALL');
  const [isCompletedExpanded, setIsCompletedExpanded] = useState(true);
  const [isDeleteAllConfirmOpen, setIsDeleteAllConfirmOpen] = useState(false);
  const [isNewCycleConfirmOpen, setIsNewCycleConfirmOpen] = useState(false);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);

  // Group orders
  const pendingRetryOrders = useMemo(() => {
    return stagingOrders.filter((o) => o.status !== 'Executed');
  }, [stagingOrders]);

  const completedOrders = useMemo(() => {
    return stagingOrders.filter((o) => o.status === 'Executed');
  }, [stagingOrders]);

  const lockedCount = useMemo(() => {
    return pendingRetryOrders.filter((o) => o.failureReason !== 'None').length;
  }, [pendingRetryOrders]);

  const readyToCommitCount = useMemo(() => {
    return pendingRetryOrders.filter((o) => o.selected && o.failureReason === 'None').length;
  }, [pendingRetryOrders]);

  // Filtered pending orders based on failure filter
  const displayedPendingOrders = useMemo(() => {
    if (filterReason === 'ALL') return pendingRetryOrders;
    if (filterReason === 'LOCKED') return pendingRetryOrders.filter((o) => o.failureReason !== 'None');
    if (filterReason === 'READY') return pendingRetryOrders.filter((o) => o.failureReason === 'None');
    return pendingRetryOrders.filter((o) => o.failureReason === filterReason);
  }, [pendingRetryOrders, filterReason]);

  // Toggle order selection
  const handleToggleSelect = (orderId: string) => {
    const updated = stagingOrders.map((o) =>
      o.id === orderId ? { ...o, selected: !o.selected } : o
    );
    onUpdateStagingOrders(updated);
  };

  // Toggle select all
  const handleToggleSelectAll = (select: boolean) => {
    const updated = stagingOrders.map((o) => {
      if (o.status === 'Executed' || o.failureReason !== 'None') return o;
      return { ...o, selected: select };
    });
    onUpdateStagingOrders(updated);
  };

  // Update Execution Price (slippage)
  const handleUpdateExecutionPrice = (orderId: string, price: number) => {
    if (isNaN(price) || price <= 0) return;
    const updated = stagingOrders.map((o) =>
      o.id === orderId
        ? { ...o, executionPrice: price, orderValue: Math.abs(o.deltaQty) * price }
        : o
    );
    onUpdateStagingOrders(updated);
  };

  // Reset order execution price to latest EOD Last Close from universe
  const handleSyncLatestCmp = (orderId: string) => {
    const targetOrder = stagingOrders.find((o) => o.id === orderId);
    if (!targetOrder) return;

    const stock = universeStocks.find(
      (s) => s.ticker.toUpperCase() === targetOrder.ticker.toUpperCase()
    );
    const newPrice = stock ? stock.lastClose || stock.cmp : targetOrder.estimatedPrice;

    const updated = stagingOrders.map((o) =>
      o.id === orderId
        ? { ...o, executionPrice: newPrice, orderValue: Math.abs(o.deltaQty) * newPrice }
        : o
    );
    onUpdateStagingOrders(updated);
  };

  // Update Failure Reason dropdown
  const handleUpdateFailureReason = (orderId: string, reason: ExecutionFailureReason) => {
    const updated = stagingOrders.map((o) => {
      if (o.id === orderId) {
        const isFailed = reason !== 'None';
        return {
          ...o,
          failureReason: reason,
          status: isFailed ? ('Skipped / Circuit Locked' as const) : ('Pending Confirmation' as const),
          selected: !isFailed,
        };
      }
      return o;
    });
    onUpdateStagingOrders(updated);
  };

  // 1-Click Retry Today (Unlock circuit / clear failure and sync live price)
  const handleRetryOrderToday = (orderId: string) => {
    const targetOrder = stagingOrders.find((o) => o.id === orderId);
    if (!targetOrder) return;

    const stock = universeStocks.find(
      (s) => s.ticker.toUpperCase() === targetOrder.ticker.toUpperCase()
    );
    const newPrice = stock ? stock.lastClose || stock.cmp : targetOrder.executionPrice;

    const updated = stagingOrders.map((o) => {
      if (o.id === orderId) {
        return {
          ...o,
          failureReason: 'None' as ExecutionFailureReason,
          status: 'Pending Confirmation' as const,
          selected: true,
          executionPrice: newPrice,
          orderValue: Math.abs(o.deltaQty) * newPrice,
          notes: `Retried on ${new Date().toLocaleDateString('en-IN', { month: 'short', day: 'numeric' })} (Circuit/Cash Unlocked)`,
        };
      }
      return o;
    });
    onUpdateStagingOrders(updated);
  };

  // Retry ALL locked orders in bulk
  const handleRetryAllLocked = () => {
    const updated = stagingOrders.map((o) => {
      if (o.status !== 'Executed') {
        const stock = universeStocks.find(
          (s) => s.ticker.toUpperCase() === o.ticker.toUpperCase()
        );
        const newPrice = stock ? stock.lastClose || stock.cmp : o.executionPrice;
        return {
          ...o,
          failureReason: 'None' as ExecutionFailureReason,
          status: 'Pending Confirmation' as const,
          selected: true,
          executionPrice: newPrice,
          orderValue: Math.abs(o.deltaQty) * newPrice,
        };
      }
      return o;
    });
    onUpdateStagingOrders(updated);
  };

  // Dismiss / Cancel single order
  const handleDismissOrder = (orderId: string) => {
    const updated = stagingOrders.filter((o) => o.id !== orderId);
    onUpdateStagingOrders(updated);
  };

  // Delete all cycle orders (both incomplete and completed fills)
  const handleDeleteAllOrders = () => {
    setIsDeleteAllConfirmOpen(true);
  };

  const confirmDeleteAllOrders = () => {
    onUpdateStagingOrders([]);
    setIsDeleteAllConfirmOpen(false);
  };

  // Clear completed fills only
  const handleClearCompletedFills = () => {
    const remaining = stagingOrders.filter((o) => o.status !== 'Executed');
    onUpdateStagingOrders(remaining);
  };

  // Commit Single Order directly
  const handleCommitSingleOrder = (order: StagingRebalanceOrder) => {
    const { updatedLedger } = commitRebalanceOrderFills(ledger, [order]);
    onUpdateLedger(updatedLedger);

    const updatedStaging = stagingOrders.map((o) =>
      o.id === order.id
        ? {
            ...o,
            status: 'Executed' as const,
            selected: false,
            executedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
          }
        : o
    );
    onUpdateStagingOrders(updatedStaging);
  };

  // Commit Selected Fills
  const handleCommitSelectedFills = () => {
    const selectedOrders = stagingOrders.filter(
      (o) => o.selected && o.status !== 'Executed' && o.failureReason === 'None'
    );
    if (selectedOrders.length === 0) {
      setNoticeMessage('No selected pending orders to commit. Please check the checkboxes next to valid orders.');
      setTimeout(() => setNoticeMessage(null), 4000);
      return;
    }

    const { updatedLedger } = commitRebalanceOrderFills(ledger, selectedOrders);
    onUpdateLedger(updatedLedger);

    const updatedStaging = stagingOrders.map((o) => {
      if (o.selected && o.failureReason === 'None') {
        return {
          ...o,
          status: 'Executed' as const,
          selected: false,
          executedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
        };
      }
      return o;
    });
    onUpdateStagingOrders(updatedStaging);
  };

  // Accept & Commit All Ready Orders
  const handleAcceptAndCommitAll = () => {
    const ordersToCommit = stagingOrders.filter(
      (o) => o.status !== 'Executed' && o.failureReason === 'None'
    );
    if (ordersToCommit.length === 0) {
      setNoticeMessage('No valid unblocked orders to commit.');
      setTimeout(() => setNoticeMessage(null), 4000);
      return;
    }

    const { updatedLedger } = commitRebalanceOrderFills(ledger, ordersToCommit);
    onUpdateLedger(updatedLedger);

    const updatedStaging = stagingOrders.map((o) =>
      o.failureReason === 'None'
        ? {
            ...o,
            status: 'Executed' as const,
            selected: false,
            executedAt: new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }),
          }
        : o
    );
    onUpdateStagingOrders(updatedStaging);
  };

  // Helper for signal badge
  const renderSignalBadge = (type: StagingSignalType) => {
    switch (type) {
      case 'BUY':
        return (
          <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-emerald-100 text-emerald-900 border border-emerald-300">
            BUY
          </span>
        );
      case 'SELL':
        return (
          <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-rose-100 text-rose-900 border border-rose-300">
            SELL
          </span>
        );
      case 'REBALANCE WEIGHT':
        return (
          <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-amber-100 text-amber-900 border border-amber-300">
            REBALANCE WEIGHT
          </span>
        );
      case 'PARK TO GOLDBEES':
        return (
          <span className="px-2 py-0.5 rounded-md text-[11px] font-mono font-bold bg-yellow-100 text-yellow-950 border border-yellow-300 flex items-center gap-1">
            <Shield className="w-3 h-3 text-amber-700" />
            PARK TO GOLDBEES
          </span>
        );
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
      {/* 1. Header & Navigation Tabs */}
      <div className="p-4 sm:p-5 border-b border-slate-100 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <h3 className="font-bold text-slate-950 text-base sm:text-lg">
              Wednesday Rebalance Staging Grid
            </h3>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-slate-900 text-emerald-400 inline-flex items-center gap-1">
              <Lock className="w-3 h-3" />
              <span>Locked EOD Snapshot • {snapshotEodDate || eodTradeDate || 'EOD'}</span>
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Reconcile algorithmic signals against your broker. Orders blocked by upper circuit or cash shortfall remain in your daily retry queue until filled.
          </p>
        </div>

        {/* Global Actions */}
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={() => {
              if (pendingRetryOrders.length === 0) {
                onResetStaging();
              } else {
                setIsNewCycleConfirmOpen(true);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors cursor-pointer shadow-2xs"
            title="Re-run quantitative rules and generate fresh Wednesday orders"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            <span>Generate New Cycle / Reset</span>
          </button>

          {lockedCount > 0 && (
            <button
              onClick={handleRetryAllLocked}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-white transition-colors cursor-pointer shadow-2xs"
              title="Unlock all circuit/cash blocked orders with latest market CMP"
            >
              <Unlock className="w-3.5 h-3.5" />
              <span>Retry All Blocked ({lockedCount})</span>
            </button>
          )}

          {stagingOrders.length > 0 && (
            <button
              onClick={handleDeleteAllOrders}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer shadow-2xs"
              title="Delete all cycle orders and completely wipe test actions and completed fills"
            >
              <Trash2 className="w-3.5 h-3.5 text-rose-600" />
              <span>Delete All Cycle Orders</span>
            </button>
          )}
        </div>
      </div>

      {/* 2. Sub-Tabs: Daily Retry Queue vs Completed Fills */}
      <div className="px-4 sm:px-5 pt-3 pb-2 border-b border-slate-200/80 bg-slate-100/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          {/* Tab 1: Incomplete & Daily Retry Queue */}
          <button
            onClick={() => setActiveTab('RETRY_QUEUE')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'RETRY_QUEUE'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-200/70 border border-slate-200/80'
            }`}
          >
            <span>Active &amp; Daily Retry Queue</span>
            {pendingRetryOrders.length > 0 && (
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                  activeTab === 'RETRY_QUEUE'
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-amber-100 text-amber-900'
                }`}
              >
                {pendingRetryOrders.length}
              </span>
            )}
          </button>

          {/* Tab 2: Completed Fills */}
          <button
            onClick={() => setActiveTab('COMPLETED')}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-2 cursor-pointer ${
              activeTab === 'COMPLETED'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-200/70 border border-slate-200/80'
            }`}
          >
            <span>Completed Fills</span>
            <span
              className={`px-1.5 py-0.2 rounded-full text-[10px] font-mono font-bold ${
                activeTab === 'COMPLETED'
                  ? 'bg-emerald-400 text-slate-950'
                  : 'bg-emerald-100 text-emerald-900'
              }`}
            >
              {completedOrders.length}
            </span>
          </button>

          {/* Tab 3: All Cycle Orders */}
          <button
            onClick={() => setActiveTab('ALL')}
            className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'ALL'
                ? 'bg-slate-900 text-white shadow-xs'
                : 'bg-white text-slate-600 hover:bg-slate-200/70 border border-slate-200/80'
            }`}
          >
            <span>All Cycle Orders</span>
            <span className="text-[10px] font-mono opacity-70">({stagingOrders.length})</span>
          </button>
        </div>

        {/* Tab-specific Filter or Quick Select */}
        {activeTab === 'RETRY_QUEUE' && pendingRetryOrders.length > 0 && (
          <div className="flex items-center gap-2 self-start sm:self-auto text-xs">
            <span className="text-slate-400 font-mono text-[11px]">Filter:</span>
            <select
              value={filterReason}
              onChange={(e) => setFilterReason(e.target.value)}
              className="px-2.5 py-1 text-xs rounded-lg border border-slate-300 bg-white font-mono text-slate-700 focus:outline-hidden"
            >
              <option value="ALL">All Incomplete ({pendingRetryOrders.length})</option>
              <option value="READY">Ready to Fill ({pendingRetryOrders.filter((o) => o.failureReason === 'None').length})</option>
              <option value="LOCKED">Circuit / Cash Blocked ({lockedCount})</option>
              <option value="Upper Circuit Hit">Upper Circuit Only</option>
              <option value="Insufficient Cash">Insufficient Cash Only</option>
            </select>
          </div>
        )}
      </div>

      {/* 3. Dynamic Cash Rebalance Preview Box (Only relevant when there are pending orders) */}
      <div className="p-4 bg-slate-900 text-white grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 border-b border-slate-800 text-xs font-mono">
        <div>
          <div className="text-slate-400 text-[11px] uppercase">Cash Released (Sells)</div>
          <div className="text-lg font-bold text-emerald-400 mt-0.5">
            +₹{cashPreview.cashReleased.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
        <div>
          <div className="text-slate-400 text-[11px] uppercase">Cash Required (Buys)</div>
          <div className="text-lg font-bold text-rose-400 mt-0.5">
            -₹{cashPreview.cashRequired.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
        <div>
          <div className="text-slate-400 text-[11px] uppercase">Net Cash Flow Impact</div>
          <div
            className={`text-lg font-bold mt-0.5 ${
              cashPreview.netCashFlow >= 0 ? 'text-emerald-400' : 'text-rose-400'
            }`}
          >
            {cashPreview.netCashFlow >= 0 ? '+' : ''}₹
            {cashPreview.netCashFlow.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
          </div>
        </div>
        <div>
          <div className="text-amber-400 text-[11px] uppercase">
            Projected Cash After Rebalance
          </div>
          {(() => {
            const postCash =
              cashPreview.projectedPostRebalanceCash ??
              ledger.availableCash + additionalCapital + cashPreview.netCashFlow - cashPreview.goldDeployed;
            const isShortfall = postCash < -1;
            return (
              <>
                <div
                  className={`text-lg font-bold mt-0.5 ${
                    isShortfall ? 'text-rose-400' : 'text-amber-300'
                  }`}
                >
                  {postCash < 0 ? '-' : ''}₹
                  {Math.abs(postCash).toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </div>
                <div className="text-[10px] text-slate-400 mt-0.5">
                  {isShortfall
                    ? 'Cash shortfall — check sells or add capital'
                    : additionalCapital > 0
                    ? `Cash ₹${ledger.availableCash.toLocaleString('en-IN', { maximumFractionDigits: 0 })} + New ₹${additionalCapital.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`
                    : `Starting Cash ₹${ledger.availableCash.toLocaleString('en-IN', { maximumFractionDigits: 0 })}`}
                </div>
              </>
            );
          })()}
        </div>
      </div>

      {/* 4. TAB CONTENT: ACTIVE & DAILY RETRY QUEUE */}
      {(activeTab === 'RETRY_QUEUE' || activeTab === 'ALL') && (
        <div className="p-0">
          {/* T+1 Daily Retry Queue Banner */}
          {lockedCount > 0 && activeTab === 'RETRY_QUEUE' && (
            <div className="mx-4 my-3 p-3.5 rounded-xl bg-amber-50/90 border border-amber-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-amber-950">
                    {lockedCount} Incomplete Order{lockedCount > 1 ? 's' : ''} in Daily Retry Queue
                  </div>
                  <div className="text-amber-800 text-[11px] mt-0.5">
                    Orders blocked by Upper Circuit or low cash can be executed any day (Thursday, Friday...) when circuits lift or funds are deposited, rather than waiting for next Wednesday.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
                <button
                  onClick={handleRetryAllLocked}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs transition-colors cursor-pointer shadow-2xs flex items-center gap-1.5"
                >
                  <Unlock className="w-3.5 h-3.5" />
                  <span>Unlock &amp; Sync All</span>
                </button>
              </div>
            </div>
          )}

          {/* Pending Orders Mobile Stacked Cards (Visible on Phones & Small Screens) */}
          <div className="block lg:hidden divide-y divide-slate-100 p-3 space-y-3">
            {displayedPendingOrders.length === 0 ? (
              <div className="py-12 text-center text-slate-500 font-sans px-4">
                <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                <p className="font-bold text-slate-800">
                  {pendingRetryOrders.length === 0
                    ? 'All rebalance orders for this cycle are completely filled!'
                    : 'No orders match the selected filter.'}
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  {pendingRetryOrders.length === 0
                    ? 'Check the "Completed Fills" tab to review historical reconciliations.'
                    : 'Change the filter to see all pending orders.'}
                </p>
              </div>
            ) : (
              displayedPendingOrders.map((order) => {
                const isLocked = order.failureReason !== 'None';
                const isUpperCircuit = order.failureReason === 'Upper Circuit Hit';
                const isLowCash = order.failureReason === 'Insufficient Cash';
                const tickerActions = corporateActionsMap?.get(
                  order.ticker.toUpperCase().replace(/\.NS$/i, '')
                );
                const hasUpcomingAction = Boolean(tickerActions && tickerActions.length > 0);

                return (
                  <div
                    key={order.id}
                    className={`p-3.5 rounded-xl border transition-all ${
                      hasUpcomingAction
                        ? 'bg-amber-50/50 border-amber-300 border-l-4 border-l-amber-500'
                        : isLocked
                        ? 'bg-amber-50/40 border-amber-200'
                        : 'bg-white border-slate-200 shadow-2xs'
                    }`}
                  >
                    {/* Top Row: Checkbox, Ticker, Name, and Signal Badge */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <input
                          type="checkbox"
                          disabled={isLocked}
                          checked={order.selected}
                          onChange={() => handleToggleSelect(order.id)}
                          className="rounded-sm border-slate-300 text-slate-900 focus:ring-0 cursor-pointer disabled:cursor-not-allowed h-4 w-4 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-bold text-slate-950 font-sans text-sm">
                              {order.ticker}
                            </span>
                            <CorporateActionBadge alerts={tickerActions} compact />
                            {isLocked && (
                              <span
                                className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-bold flex items-center gap-0.5 ${
                                  isUpperCircuit
                                    ? 'bg-rose-100 text-rose-800'
                                    : isLowCash
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                <Lock className="w-2.5 h-2.5" />
                                {order.failureReason}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 font-sans truncate max-w-[170px]">
                            {order.name}
                          </div>
                        </div>
                      </div>

                      <div className="shrink-0">{renderSignalBadge(order.signalType)}</div>
                    </div>

                    {/* Middle Metrics: 2x2 Grid */}
                    <div className="grid grid-cols-2 gap-2 mt-3 pt-2.5 border-t border-slate-100 text-xs font-mono">
                      <div>
                        <span className="text-[10px] text-slate-400 font-sans uppercase">
                          Target Shares
                        </span>
                        <div className="font-bold text-slate-900">
                          {order.targetQty}{' '}
                          <span
                            className={`text-[11px] ${
                              order.deltaQty > 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            ({order.deltaQty > 0 ? '+' : ''}
                            {order.deltaQty})
                          </span>
                        </div>
                      </div>

                      <div className="text-right">
                        <span className="text-[10px] text-slate-400 font-sans uppercase">
                          Target Wt / Value
                        </span>
                        <div className="font-bold text-slate-950">
                          ₹{Math.round(order.orderValue).toLocaleString('en-IN')}{' '}
                          <span className="text-[10px] text-slate-500">
                            ({order.targetAllocationPct.toFixed(1)}%)
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Price Input & Sync Button */}
                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 text-xs">
                        <span className="text-slate-500 text-[11px]">Execution Price:</span>
                        <div className="flex items-center bg-slate-50 rounded-lg border border-slate-200 px-1.5 py-0.5">
                          <span className="text-slate-400 text-xs font-mono">₹</span>
                          <input
                            type="number"
                            step="0.05"
                            min="0.05"
                            value={order.executionPrice}
                            onChange={(e) =>
                              handleUpdateExecutionPrice(order.id, parseFloat(e.target.value))
                            }
                            className="w-18 text-right font-mono text-xs bg-transparent focus:outline-hidden font-bold text-slate-900"
                          />
                        </div>
                        <button
                          onClick={() => handleSyncLatestCmp(order.id)}
                          className="p-1 text-slate-400 hover:text-slate-800 rounded transition-colors cursor-pointer"
                          title="Reset to EOD Last Close"
                        >
                          <RefreshCw className="w-3 h-3" />
                        </button>
                      </div>

                      {/* Status / Issue Selector */}
                      <select
                        value={order.failureReason}
                        onChange={(e) =>
                          handleUpdateFailureReason(order.id, e.target.value as ExecutionFailureReason)
                        }
                        className={`text-[11px] px-2 py-1 rounded-lg border font-sans font-medium focus:outline-hidden max-w-[130px] truncate ${
                          isLocked
                            ? 'border-amber-300 bg-amber-50 text-amber-950 font-bold'
                            : 'border-slate-300 bg-white text-slate-700'
                        }`}
                      >
                        <option value="None">Ready (OK)</option>
                        <option value="Upper Circuit Hit">Upper Circuit</option>
                        <option value="Lower Circuit Hit">Lower Circuit</option>
                        <option value="Insufficient Cash">Low Cash</option>
                        <option value="Manual Override">Manual Skip</option>
                      </select>
                    </div>

                    {/* Bottom Actions Row */}
                    <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                      <button
                        onClick={() => handleDismissOrder(order.id)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded cursor-pointer"
                        title="Discard order"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>

                      <div className="flex items-center gap-1.5 font-sans">
                        {isLocked ? (
                          <>
                            <button
                              onClick={() => handleRetryOrderToday(order.id)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs transition-colors shadow-2xs flex items-center gap-1 cursor-pointer"
                            >
                              <Unlock className="w-3 h-3" />
                              <span>Retry Today</span>
                            </button>
                            {isLowCash && onNavigateToLedger && (
                              <button
                                onClick={onNavigateToLedger}
                                className="px-2 py-1.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold text-xs cursor-pointer"
                              >
                                +Cash
                              </button>
                            )}
                          </>
                        ) : (
                          <button
                            onClick={() => handleCommitSingleOrder(order)}
                            className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs transition-colors shadow-2xs flex items-center gap-1.5 cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5 text-emerald-400" />
                            <span>Commit Fill</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Pending Orders Desktop Table (Hidden on Mobile, Visible on lg+) */}
          <div className="hidden lg:block overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-mono text-[11px] uppercase tracking-wider">
                  <th className="py-3 px-3 text-center w-10">
                    <input
                      type="checkbox"
                      checked={
                        displayedPendingOrders.length > 0 &&
                        displayedPendingOrders.every((o) => o.selected)
                      }
                      onChange={(e) => handleToggleSelectAll(e.target.checked)}
                      className="rounded-sm border-slate-300 text-slate-900 focus:ring-0 cursor-pointer"
                    />
                  </th>
                  <th className="py-3 px-3 font-semibold">Signal</th>
                  <th className="py-3 px-3 font-semibold">Ticker &amp; Instrument</th>
                  <th className="py-3 px-3 font-semibold text-right">Target vs Current</th>
                  <th className="py-3 px-3 font-semibold text-right">Target Wt %</th>
                  <th className="py-3 px-3 font-semibold text-right">Execution Price (₹)</th>
                  <th className="py-3 px-4 font-semibold text-right">Order Value</th>
                  <th className="py-3 px-3 font-semibold text-center">Status / Issue</th>
                  <th className="py-3 px-4 font-semibold text-center">Daily Retry Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono">
                {displayedPendingOrders.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-12 text-center text-slate-500 font-sans">
                      <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto mb-2" />
                      <p className="font-bold text-slate-800">
                        {pendingRetryOrders.length === 0
                          ? 'All rebalance orders for this cycle are completely filled!'
                          : 'No orders match the selected filter.'}
                      </p>
                      <p className="text-xs text-slate-400 mt-1">
                        {pendingRetryOrders.length === 0
                          ? 'Check the "Completed Fills" tab to review historical reconciliations.'
                          : 'Change the filter to see all pending orders.'}
                      </p>
                    </td>
                  </tr>
                ) : (
                  displayedPendingOrders.map((order) => {
                    const isLocked = order.failureReason !== 'None';
                    const isUpperCircuit = order.failureReason === 'Upper Circuit Hit';
                    const isLowCash = order.failureReason === 'Insufficient Cash';
                    const tickerActions = corporateActionsMap?.get(
                      order.ticker.toUpperCase().replace(/\.NS$/i, '')
                    );
                    const hasUpcomingAction = Boolean(tickerActions && tickerActions.length > 0);

                    return (
                      <tr
                        key={order.id}
                        className={`hover:bg-slate-50/70 transition-colors ${
                          hasUpcomingAction
                            ? 'bg-amber-50/45 border-l-4 border-l-amber-500'
                            : isLocked
                            ? 'bg-amber-50/30'
                            : ''
                        }`}
                      >
                        {/* Checkbox */}
                        <td className="py-3 px-3 text-center">
                          <input
                            type="checkbox"
                            disabled={isLocked}
                            checked={order.selected}
                            onChange={() => handleToggleSelect(order.id)}
                            className="rounded-sm border-slate-300 text-slate-900 focus:ring-0 cursor-pointer disabled:cursor-not-allowed"
                          />
                        </td>

                        {/* Signal Badge */}
                        <td className="py-3 px-3 whitespace-nowrap">
                          {renderSignalBadge(order.signalType)}
                        </td>

                        {/* Ticker & Name */}
                        <td className="py-3 px-3">
                          <div className="font-bold text-slate-950 font-sans flex items-center gap-1.5 flex-wrap">
                            <span>{order.ticker}</span>
                            <CorporateActionBadge alerts={tickerActions} compact />
                            {isLocked && (
                              <span
                                className={`px-1.5 py-0.2 rounded text-[10px] font-mono font-bold flex items-center gap-0.5 ${
                                  isUpperCircuit
                                    ? 'bg-rose-100 text-rose-800'
                                    : isLowCash
                                    ? 'bg-amber-100 text-amber-900'
                                    : 'bg-slate-100 text-slate-700'
                                }`}
                              >
                                <Lock className="w-2.5 h-2.5" />
                                {order.failureReason}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-400 font-sans truncate max-w-[150px]">
                            {order.name}
                          </div>
                          {order.notes && (
                            <div className="text-[10px] text-slate-500 italic mt-0.5">{order.notes}</div>
                          )}
                        </td>

                        {/* Target vs Current (Delta Qty) */}
                        <td className="py-3 px-3 text-right">
                          <div className="font-bold text-slate-900">
                            {order.targetQty}{' '}
                            <span className="text-[10px] font-normal text-slate-400">
                              (was {order.currentQty})
                            </span>
                          </div>
                          <div
                            className={`text-xs font-bold inline-flex items-center gap-0.5 ${
                              order.deltaQty > 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {order.deltaQty > 0 ? '+' : ''}
                            {order.deltaQty} shares
                          </div>
                        </td>

                        {/* Target Allocation % */}
                        <td className="py-3 px-3 text-right font-bold text-slate-800">
                          {order.targetAllocationPct.toFixed(1)}%
                        </td>

                        {/* Model / Live Price Input */}
                        <td className="py-3 px-3 text-right">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              onClick={() => handleSyncLatestCmp(order.id)}
                              className="p-1 text-slate-400 hover:text-slate-800 hover:bg-slate-100 rounded transition-colors cursor-pointer"
                              title="Reset to EOD Last Close"
                            >
                              <RefreshCw className="w-3 h-3" />
                            </button>
                            <span className="text-slate-400 text-xs">₹</span>
                            <input
                              type="number"
                              step="0.05"
                              min="0.05"
                              value={order.executionPrice}
                              onChange={(e) =>
                                handleUpdateExecutionPrice(order.id, parseFloat(e.target.value))
                              }
                              className="w-22 px-2 py-1 text-right font-mono text-xs border border-slate-300 rounded-md bg-white focus:outline-hidden focus:border-slate-900"
                              title="Editable execution price"
                            />
                          </div>
                        </td>

                        {/* Order Value */}
                        <td className="py-3 px-4 text-right font-bold text-slate-950">
                          ₹{Math.round(order.orderValue).toLocaleString('en-IN')}
                        </td>

                        {/* Status / Issue Dropdown */}
                        <td className="py-3 px-3 text-center">
                          <select
                            value={order.failureReason}
                            onChange={(e) =>
                              handleUpdateFailureReason(order.id, e.target.value as ExecutionFailureReason)
                            }
                            className={`text-xs px-2 py-1 rounded-lg border font-sans font-medium focus:outline-hidden ${
                              isLocked
                                ? 'border-amber-300 bg-amber-50/80 text-amber-950 font-bold'
                                : 'border-slate-300 bg-white text-slate-700'
                            }`}
                          >
                            <option value="None">Ready to Fill (OK)</option>
                            <option value="Upper Circuit Hit">Upper Circuit Hit (Can't Buy)</option>
                            <option value="Lower Circuit Hit">Lower Circuit Hit (Can't Sell)</option>
                            <option value="Insufficient Cash">Insufficient Cash</option>
                            <option value="Manual Override">Manual Skip</option>
                          </select>
                        </td>

                        {/* Daily Retry Actions */}
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          <div className="flex items-center justify-center gap-1.5 font-sans">
                            {isLocked ? (
                              <>
                                <button
                                  onClick={() => handleRetryOrderToday(order.id)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] transition-colors shadow-2xs flex items-center gap-1 cursor-pointer"
                                  title="Circuit opened / cash ready: unlock and fill today"
                                >
                                  <Unlock className="w-3 h-3" />
                                  <span>Retry Today</span>
                                </button>
                                {isLowCash && onNavigateToLedger && (
                                  <button
                                    onClick={onNavigateToLedger}
                                    className="px-2 py-1 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold text-[11px] transition-colors cursor-pointer"
                                    title="Go to Ledger to deposit cash"
                                  >
                                    +Cash
                                  </button>
                                )}
                              </>
                            ) : (
                              <button
                                onClick={() => handleCommitSingleOrder(order)}
                                className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold text-[11px] transition-colors shadow-2xs flex items-center gap-1 cursor-pointer"
                                title="Commit single fill to portfolio ledger"
                              >
                                <Check className="w-3 h-3 text-emerald-400" />
                                <span>Commit Fill</span>
                              </button>
                            )}

                            <button
                              onClick={() => handleDismissOrder(order.id)}
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded transition-colors cursor-pointer"
                              title="Discard/cancel order from staging"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Pending Queue Bottom Controls Bar */}
          {pendingRetryOrders.length > 0 && (
            <div className="p-4 sm:p-5 bg-slate-50 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="text-xs text-slate-600 font-medium text-center sm:text-left">
                <span>Ready to Commit: </span>
                <strong className="text-slate-950 font-mono">
                  {readyToCommitCount} / {pendingRetryOrders.length} Orders
                </strong>
                {lockedCount > 0 && (
                  <span className="text-amber-800 ml-2 font-medium">
                    ({lockedCount} blocked in retry queue)
                  </span>
                )}
              </div>

              <div className="flex items-center gap-3 w-full sm:w-auto">
                <button
                  onClick={handleCommitSelectedFills}
                  disabled={readyToCommitCount === 0}
                  className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl text-xs font-bold bg-slate-800 text-white hover:bg-slate-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shadow-xs cursor-pointer"
                >
                  Commit Selected Fills ({readyToCommitCount})
                </button>

                <button
                  onClick={handleAcceptAndCommitAll}
                  disabled={pendingRetryOrders.filter((o) => o.failureReason === 'None').length === 0}
                  className="flex-1 sm:flex-initial px-5 py-2.5 rounded-xl text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed active:bg-emerald-700 transition-colors shadow-md flex items-center justify-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Accept All Ready Fills</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. TAB CONTENT: COMPLETED & RECONCILED FILLS */}
      {(activeTab === 'COMPLETED' || (activeTab === 'ALL' && completedOrders.length > 0)) && (
        <div className="border-t border-slate-200 bg-white">
          <div
            onClick={() => setIsCompletedExpanded(!isCompletedExpanded)}
            className="p-4 sm:p-5 bg-slate-50/60 border-b border-slate-200/80 flex items-center justify-between cursor-pointer hover:bg-slate-100/70 transition-colors select-none"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-7 h-7 rounded-lg bg-emerald-100 text-emerald-800 flex items-center justify-center font-bold text-xs">
                <Check className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h4 className="font-bold text-slate-900 text-sm">
                    Completed &amp; Reconciled Fills (This Cycle)
                  </h4>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-100 text-emerald-900">
                    {completedOrders.length} Executed
                  </span>
                </div>
                <div className="text-xs text-slate-500">
                  Positions committed to your live portfolio ledger and tradebook.
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {completedOrders.length > 0 && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleClearCompletedFills();
                  }}
                  className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-200 text-slate-600 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 transition-colors flex items-center gap-1 cursor-pointer"
                  title="Clear all completed fills history from staging"
                >
                  <Trash2 className="w-3 h-3 text-rose-500" />
                  <span>Clear Completed</span>
                </button>
              )}
              <div className="text-slate-400">
                {isCompletedExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </div>
            </div>
          </div>

          {isCompletedExpanded && (
            <div>
              {/* Completed Orders Mobile Cards (Phones) */}
              <div className="block lg:hidden divide-y divide-slate-100 p-3 space-y-2.5">
                {completedOrders.length === 0 ? (
                  <div className="py-8 text-center text-slate-400 font-sans text-xs">
                    No orders have been committed yet in this cycle.
                  </div>
                ) : (
                  completedOrders.map((order) => (
                    <div
                      key={order.id}
                      className="p-3 rounded-xl border border-emerald-200/80 bg-emerald-50/20 space-y-2 font-mono text-xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-950 font-sans text-sm">{order.ticker}</div>
                          <div className="text-[10px] text-slate-400 font-sans truncate max-w-[170px]">
                            {order.name}
                          </div>
                        </div>
                        <div className="shrink-0">{renderSignalBadge(order.signalType)}</div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-emerald-100/80 text-xs">
                        <div>
                          <span className="text-[10px] text-slate-400 font-sans uppercase">Shares Filled</span>
                          <div className="font-bold text-emerald-800">
                            {order.deltaQty > 0 ? '+' : ''}{order.deltaQty} shares
                          </div>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 font-sans uppercase">Fill Price / Value</span>
                          <div className="font-bold text-slate-950">
                            ₹{Math.round(order.orderValue).toLocaleString('en-IN')}{' '}
                            <span className="text-[10px] text-slate-500">(@₹{order.executionPrice.toFixed(2)})</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-emerald-100/80">
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 inline-flex items-center gap-1 font-sans">
                          <Check className="w-3 h-3 text-emerald-700" />
                          Committed to Ledger
                        </span>

                        <button
                          onClick={() => handleDismissOrder(order.id)}
                          className="p-1 rounded-md text-slate-400 hover:text-rose-600 cursor-pointer"
                          title="Delete this order record"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* Completed Orders Desktop Table */}
              <div className="hidden lg:block overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-mono text-[11px] uppercase tracking-wider">
                      <th className="py-3 px-4 font-semibold">Signal</th>
                      <th className="py-3 px-4 font-semibold">Ticker &amp; Instrument</th>
                      <th className="py-3 px-4 font-semibold text-right">Shares Filled</th>
                      <th className="py-3 px-4 font-semibold text-right">Fill Price (₹)</th>
                      <th className="py-3 px-4 font-semibold text-right">Total Trade Value</th>
                      <th className="py-3 px-4 font-semibold text-center">Status</th>
                      <th className="py-3 px-4 font-semibold text-right">Executed Time</th>
                      <th className="py-3 px-4 font-semibold text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 font-mono">
                    {completedOrders.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="py-8 text-center text-slate-400 font-sans">
                          No orders have been committed yet in this cycle.
                        </td>
                      </tr>
                    ) : (
                      completedOrders.map((order) => (
                        <tr key={order.id} className="hover:bg-slate-50/50 bg-emerald-50/15">
                          <td className="py-3 px-4 whitespace-nowrap">
                            {renderSignalBadge(order.signalType)}
                          </td>
                          <td className="py-3 px-4">
                            <div className="font-bold text-slate-950 font-sans">{order.ticker}</div>
                            <div className="text-[10px] text-slate-400 font-sans truncate max-w-[170px]">
                              {order.name}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <span className="font-bold text-emerald-800">
                              {order.deltaQty > 0 ? '+' : ''}
                              {order.deltaQty} shares
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-slate-900">
                            ₹{order.executionPrice.toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-slate-950">
                            ₹{Math.round(order.orderValue).toLocaleString('en-IN')}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-900 border border-emerald-300 inline-flex items-center gap-1">
                              <Check className="w-3 h-3 text-emerald-700" />
                              Committed to Ledger
                            </span>
                          </td>
                          <td className="py-3 px-4 text-right text-slate-400 text-[11px]">
                            {order.executedAt || 'Today'}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <button
                              onClick={() => handleDismissOrder(order.id)}
                              className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title="Delete this order record"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Notice Message Toast */}
      {noticeMessage && (
        <div className="fixed bottom-6 right-6 z-50 bg-slate-900 text-white px-4 py-2.5 rounded-xl shadow-lg border border-slate-700 text-xs flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2">
          <AlertTriangle className="w-4 h-4 text-amber-400" />
          <span>{noticeMessage}</span>
        </div>
      )}

      {/* CONFIRM DELETE ALL ORDERS MODAL */}
      {isDeleteAllConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-5 space-y-4">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto">
              <Trash2 className="w-5 h-5 text-rose-600" />
            </div>
            <div className="text-center space-y-1">
              <h4 className="font-bold text-sm text-slate-900">Clear Staging Queue?</h4>
              <p className="text-xs text-slate-500">
                Are you sure you want to delete all cycle orders and clear the staging queue?
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsDeleteAllConfirmOpen(false)}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmDeleteAllOrders}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Clear All</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CONFIRM NEW REBALANCE CYCLE MODAL */}
      {isNewCycleConfirmOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-5 space-y-4">
            <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-600 border border-blue-200 flex items-center justify-center mx-auto">
              <RotateCcw className="w-5 h-5 text-blue-600" />
            </div>
            <div className="text-center space-y-1">
              <h4 className="font-bold text-sm text-slate-900">Generate Fresh Cycle Orders?</h4>
              <p className="text-xs text-slate-500">
                You have pending orders in the retry queue. Generating a fresh cycle will recalculate orders from the latest universe data.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsNewCycleConfirmOpen(false)}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsNewCycleConfirmOpen(false);
                  onResetStaging();
                }}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-bold bg-slate-900 hover:bg-slate-800 text-white transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1"
              >
                <RotateCcw className="w-3.5 h-3.5 text-emerald-400" />
                <span>Generate Fresh</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
