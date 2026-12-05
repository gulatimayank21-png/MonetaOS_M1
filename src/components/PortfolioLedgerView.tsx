import React, { useState, useMemo } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Briefcase,
  DollarSign,
  PlusCircle,
  Search,
  Filter,
  ArrowUpDown,
  MoreVertical,
  Check,
  X,
  Edit2,
  Trash2,
  PieChart,
  Shield,
  Download,
  Upload,
  RefreshCw,
  Clock,
  ChevronDown,
  ChevronUp,
  ChevronRight,
  AlertCircle,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  History,
  FileText,
  BookOpen,
  RotateCcw,
  CalendarClock,
} from 'lucide-react';
import {
  PortfolioLedgerState,
  HoldingPosition,
  ClosedPositionRecord,
  addManualPosition,
  updatePositionInline,
  editPositionDetails,
  editLotInPosition,
  deleteLotFromPosition,
  addLotToPosition,
  sellOrTrimPosition,
  deletePosition,
  generateTradebookCsv,
  clearAllPortfolioLedgerTransactions,
} from '../utils/portfolioLedgerManager';
import { CorporateActionAlertItem, FilterSettings, StockRecord } from '../types';
import { evaluateUniverseMomentum } from '../utils/quantEngine';
import { HoldingsLotDrawer } from './ledger/HoldingsLotDrawer';
import { TradebookHistoryView } from './ledger/TradebookHistoryView';
import { LedgerBackupModal } from './ledger/LedgerBackupModal';
import { CapitalCustomizationModal } from './ledger/CapitalCustomizationModal';
import { EditPositionModal } from './ledger/EditPositionModal';
import { DeleteConfirmModal } from './ledger/DeleteConfirmModal';
import { TickerAutocompleteInput, TickerCandidate } from './ledger/TickerAutocompleteInput';
import { CorporateActionBadge } from './CorporateActionBadge';
import { formatCorporateActionExLabel } from '../utils/corporateActionsFeed';

interface PortfolioLedgerViewProps {
  ledger: PortfolioLedgerState;
  onUpdateLedger: (updated: PortfolioLedgerState) => void;
  universeStocks: StockRecord[];
  universeFilters?: Partial<FilterSettings>;
  onNavigateToCockpit?: () => void;
  corporateActionsMap?: Map<string, CorporateActionAlertItem[]>;
  onNavigateToCorporateActions?: () => void;
}

export const PortfolioLedgerView: React.FC<PortfolioLedgerViewProps> = ({
  ledger,
  onUpdateLedger,
  universeStocks,
  universeFilters,
  onNavigateToCockpit,
  corporateActionsMap,
  onNavigateToCorporateActions,
}) => {
  // Navigation View Tab: Holdings vs Tradebook vs Closed
  const [activeLedgerTab, setActiveLedgerTab] = useState<'HOLDINGS' | 'TRADEBOOK' | 'CLOSED'>('HOLDINGS');
  const [expandedLotIds, setExpandedLotIds] = useState<Set<string>>(new Set());
  const [toastNotification, setToastNotification] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(null);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [assetFilter, setAssetFilter] = useState<'ALL' | 'EQUITY' | 'GOLDBEES'>('ALL');
  const [perfFilter, setPerfFilter] = useState<'ALL' | 'GAINERS' | 'LOSERS'>('ALL');
  const [sortField, setSortField] = useState<'value' | 'allocation' | 'pnl' | 'ticker' | 'dayChange' | 'rank'>('value');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isBackupModalOpen, setIsBackupModalOpen] = useState(false);
  const [isResetConfirmOpen, setIsResetConfirmOpen] = useState(false);
  const [resetCashInput, setResetCashInput] = useState<string>('0');
  const [isCapitalModalOpen, setIsCapitalModalOpen] = useState(false);
  const [sellModalPosition, setSellModalPosition] = useState<HoldingPosition | null>(null);
  const [addLotModalPosition, setAddLotModalPosition] = useState<HoldingPosition | null>(null);
  const [editPositionModalPosition, setEditPositionModalPosition] = useState<HoldingPosition | null>(null);
  const [deleteModalPosition, setDeleteModalPosition] = useState<HoldingPosition | null>(null);

  const upcomingPortfolioAlerts = useMemo(() => {
    if (!corporateActionsMap || corporateActionsMap.size === 0) return [];
    const list: Array<{ ticker: string; alert: CorporateActionAlertItem }> = [];
    for (const h of ledger.holdings) {
      if (h.quantity <= 0) continue;
      const key = h.ticker.toUpperCase().replace(/\.NS$/i, '');
      const alerts = corporateActionsMap.get(key);
      if (alerts && alerts.length > 0) {
        list.push({ ticker: key, alert: alerts[0] });
      }
    }
    return list;
  }, [ledger.holdings, corporateActionsMap]);
  const [isRealizedLedgerExpanded, setIsRealizedLedgerExpanded] = useState(true);

  // Inline editing state: { positionId, field: 'quantity' | 'cost', value: number }
  const [inlineEditing, setInlineEditing] = useState<{
    id: string;
    field: 'quantity' | 'cost';
    val: string;
  } | null>(null);

  // Form states for Add Position Modal
  const [newTicker, setNewTicker] = useState('');
  const [newName, setNewName] = useState('');
  const [newAssetClass, setNewAssetClass] = useState<'EQUITY' | 'GOLDBEES'>('EQUITY');
  const [newEntryDate, setNewEntryDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [newQuantity, setNewQuantity] = useState<string>('50');
  const [newFillPrice, setNewFillPrice] = useState<string>('500');

  // Form states for Sell/Trim Modal
  const [sellQty, setSellQty] = useState<string>('');
  const [sellPrice, setSellPrice] = useState<string>('');
  const [sellExitReason, setSellExitReason] = useState<string>('Rebalance Exit');
  const [sellExitDate, setSellExitDate] = useState(() => new Date().toISOString().split('T')[0]);

  // Form states for Add Lot Modal
  const [lotDate, setLotDate] = useState(() => new Date().toISOString().split('T')[0]);
  const [lotQty, setLotQty] = useState<string>('20');
  const [lotPrice, setLotPrice] = useState<string>('');

  // 1. Calculate Top Metrics Bar (KPIs)
  const metrics = useMemo(() => {
    let holdingsCurrentValue = 0;
    let holdingsTotalCost = 0;
    let goldbeesValue = 0;

    ledger.holdings.forEach((h) => {
      const cmp = h.currentPrice || h.avgCostPrice;
      const val = h.quantity * cmp;
      const cost = h.quantity * h.avgCostPrice;
      holdingsCurrentValue += val;
      holdingsTotalCost += cost;
      if (h.assetClass === 'GOLDBEES' || h.ticker === 'GOLDBEES') {
        goldbeesValue += val;
      }
    });

    const totalPortfolioValue = holdingsCurrentValue + ledger.availableCash;
    const netInvestedCapital = holdingsTotalCost + ledger.availableCash;
    const unrealizedPnL = holdingsCurrentValue - holdingsTotalCost;
    const unrealizedPnLPct = holdingsTotalCost > 0 ? (unrealizedPnL / holdingsTotalCost) * 100 : 0;

    const lifetimeRealizedPnL = ledger.closedPositions.reduce((acc, c) => acc + c.realizedPnL, 0);
    const totalClosedTrades = ledger.closedPositions.length;
    const winningClosedTrades = ledger.closedPositions.filter((c) => c.realizedPnL > 0).length;
    const closedWinRate = totalClosedTrades > 0 ? (winningClosedTrades / totalClosedTrades) * 100 : 0;

    // Total Idle & Defensive Reserve = Liquid Cash + GOLDBEES
    const totalDefensiveReserve = ledger.availableCash + goldbeesValue;

    return {
      totalPortfolioValue,
      netInvestedCapital,
      unrealizedPnL,
      unrealizedPnLPct,
      lifetimeRealizedPnL,
      totalClosedTrades,
      closedWinRate,
      availableCash: ledger.availableCash,
      goldbeesValue,
      totalDefensiveReserve,
    };
  }, [ledger]);

  // Handle auto-complete fill from universe stock selector
  const handleSelectUniverseStock = (ticker: string) => {
    setNewTicker(ticker);
    const stock = universeStocks.find((s) => s.ticker.toUpperCase() === ticker.toUpperCase());
    if (stock) {
      setNewName(stock.name);
      setNewFillPrice(String(stock.cmp || stock.lastClose));
      setNewAssetClass(stock.ticker === 'GOLDBEES' ? 'GOLDBEES' : 'EQUITY');
    }
  };

  // Evaluate canonical Momentum Universe qualified ranks & sector tailwinds (100% synced with Momentum Universe & Strategy Cockpit)
  const { rankByTicker, tailwindBySector, rankedStocks } = useMemo(() => {
    return evaluateUniverseMomentum(universeStocks, universeFilters);
  }, [universeStocks, universeFilters]);
  const qualifiedPoolSize = rankedStocks.length;

  // Filtered and Sorted Active Holdings
  const processedHoldings = useMemo(() => {
    let result = ledger.holdings.map((h) => {
      const cmp = h.currentPrice || h.avgCostPrice;
      const totalCost = h.quantity * h.avgCostPrice;
      const currentValue = h.quantity * cmp;
      const unrealizedPnL = currentValue - totalCost;
      const unrealizedPnLPct = totalCost > 0 ? (unrealizedPnL / totalCost) * 100 : 0;
      const allocationPct = metrics.totalPortfolioValue > 0 ? (currentValue / metrics.totalPortfolioValue) * 100 : 0;

      const lastClose = h.lastClosePrice || h.avgCostPrice;
      const dayChangePct = lastClose > 0 ? ((cmp - lastClose) / lastClose) * 100 : 0;

      const isGoldAsset = h.assetClass === 'GOLDBEES' || h.ticker.toUpperCase() === 'GOLDBEES';
      const rankInfo = isGoldAsset ? undefined : rankByTicker.get(h.ticker.toUpperCase());
      const resolvedSector =
        rankInfo?.stock.sector ||
        (h.sector && h.sector !== 'General' ? h.sector : undefined) ||
        h.sector;
      const tailwindInfo = !isGoldAsset && resolvedSector ? tailwindBySector.get(resolvedSector) : undefined;
      const hasTailwind = Boolean(tailwindInfo?.isTailwind);

      return {
        ...h,
        resolvedSector,
        currentValue,
        totalCost,
        unrealizedPnL,
        unrealizedPnLPct,
        allocationPct,
        dayChangePct,
        momentumRank: rankInfo?.rank ?? null,
        isInNifty500: Boolean(rankInfo),
        disqualificationReason: rankInfo?.disqualificationReason ?? null,
        compositeMomentumScore: rankInfo?.compositeScore ?? null,
        bufferZone: rankInfo?.bufferZone ?? null,
        hasTailwind,
        tailwindInfo,
      };
    });

    // Search query
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase().trim();
      result = result.filter(
        (h) =>
          h.ticker.toLowerCase().includes(q) ||
          h.name.toLowerCase().includes(q) ||
          (h.resolvedSector && h.resolvedSector.toLowerCase().includes(q))
      );
    }

    // Asset filter
    if (assetFilter === 'EQUITY') {
      result = result.filter((h) => h.assetClass === 'EQUITY');
    } else if (assetFilter === 'GOLDBEES') {
      result = result.filter((h) => h.assetClass === 'GOLDBEES' || h.ticker === 'GOLDBEES');
    }

    // Performance filter
    if (perfFilter === 'GAINERS') {
      result = result.filter((h) => h.unrealizedPnL >= 0);
    } else if (perfFilter === 'LOSERS') {
      result = result.filter((h) => h.unrealizedPnL < 0);
    }

    // Sorting
    result.sort((a, b) => {
      if (sortField === 'rank') {
        const rankA = a.momentumRank ?? (a.isInNifty500 ? Number.MAX_SAFE_INTEGER - 1 : Number.MAX_SAFE_INTEGER);
        const rankB = b.momentumRank ?? (b.isInNifty500 ? Number.MAX_SAFE_INTEGER - 1 : Number.MAX_SAFE_INTEGER);
        if (rankA === rankB) {
          return a.ticker.localeCompare(b.ticker);
        }
        // Keep unranked / disqualified / GOLDBEES below qualified ranks regardless of sort direction
        if (a.momentumRank === null && b.momentumRank !== null) return 1;
        if (b.momentumRank === null && a.momentumRank !== null) return -1;
        if (a.momentumRank === null && b.momentumRank === null) return rankA - rankB;
        const diff = rankA - rankB;
        return sortDirection === 'asc' ? diff : -diff;
      }

      let diff = 0;
      if (sortField === 'value') diff = a.currentValue - b.currentValue;
      else if (sortField === 'allocation') diff = a.allocationPct - b.allocationPct;
      else if (sortField === 'pnl') diff = a.unrealizedPnL - b.unrealizedPnL;
      else if (sortField === 'dayChange') diff = a.dayChangePct - b.dayChangePct;
      else if (sortField === 'ticker') diff = a.ticker.localeCompare(b.ticker);

      return sortDirection === 'desc' ? -diff : diff;
    });

    return result;
  }, [
    ledger.holdings,
    searchQuery,
    assetFilter,
    perfFilter,
    sortField,
    sortDirection,
    metrics.totalPortfolioValue,
    rankByTicker,
    tailwindBySector,
  ]);

  // Commit inline edit
  const handleSaveInlineEdit = () => {
    if (!inlineEditing) return;
    const num = parseFloat(inlineEditing.val);
    if (isNaN(num) || num <= 0) {
      setInlineEditing(null);
      return;
    }

    if (inlineEditing.field === 'quantity') {
      const updated = updatePositionInline(ledger, inlineEditing.id, { quantity: Math.round(num) });
      onUpdateLedger(updated);
    } else if (inlineEditing.field === 'cost') {
      const updated = updatePositionInline(ledger, inlineEditing.id, { avgCostPrice: Number(num.toFixed(2)) });
      onUpdateLedger(updated);
    }
    setInlineEditing(null);
  };

  // Add Manual Position Submission
  const handleAddManualPositionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTicker.trim()) return;
    const qty = parseInt(newQuantity, 10);
    const price = parseFloat(newFillPrice);
    if (isNaN(qty) || qty <= 0 || isNaN(price) || price <= 0) return;

    const updated = addManualPosition(ledger, {
      ticker: newTicker.trim().toUpperCase(),
      name: newName.trim() || newTicker.trim().toUpperCase(),
      assetClass: newAssetClass,
      entryDate: newEntryDate,
      quantity: qty,
      fillPrice: price,
      sector: newAssetClass === 'GOLDBEES' ? 'Defensive Safe Haven' : undefined,
    });

    onUpdateLedger(updated);
    setIsAddModalOpen(false);
    setNewTicker('');
    setNewName('');
    setNewQuantity('50');
    setNewFillPrice('500');
  };

  // Sell / Trim Position Submission
  const handleSellSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!sellModalPosition) return;
    const qty = parseInt(sellQty, 10);
    const price = parseFloat(sellPrice);
    if (isNaN(qty) || qty <= 0 || isNaN(price) || price <= 0) return;

    const updated = sellOrTrimPosition(
      ledger,
      sellModalPosition.id,
      qty,
      price,
      sellExitReason,
      sellExitDate
    );

    onUpdateLedger(updated);
    setSellModalPosition(null);
  };

  // Add Lot Submission
  const handleAddLotSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addLotModalPosition) return;
    const qty = parseInt(lotQty, 10);
    const price = parseFloat(lotPrice);
    if (isNaN(qty) || qty <= 0 || isNaN(price) || price <= 0) return;

    const updated = addLotToPosition(ledger, addLotModalPosition.id, {
      date: lotDate,
      quantity: qty,
      price,
    });

    onUpdateLedger(updated);
    setAddLotModalPosition(null);
    setToastNotification({
      type: 'success',
      message: `Added purchase lot to ${addLotModalPosition.ticker}.`,
    });
  };

  // Edit Position / Lots Handler
  const handleSaveEditPosition = (
    positionId: string,
    updates: {
      ticker?: string;
      name?: string;
      entryDate?: string;
      quantity?: number;
      avgCostPrice?: number;
      sector?: string;
      lots?: any[];
    }
  ) => {
    const updated = editPositionDetails(ledger, positionId, updates);
    onUpdateLedger(updated);
    setToastNotification({
      type: 'success',
      message: `Successfully updated position & fill price details.`,
    });
  };

  // Edit Single Lot Handler
  const handleEditLot = (
    positionId: string,
    lotId: string,
    updatedLot: { date?: string; quantity?: number; price?: number }
  ) => {
    const updated = editLotInPosition(ledger, positionId, lotId, updatedLot);
    onUpdateLedger(updated);
    setToastNotification({
      type: 'success',
      message: `Updated purchase lot fill price and shares.`,
    });
  };

  // Delete Single Lot Handler
  const handleDeleteLot = (positionId: string, lotId: string) => {
    const updated = deleteLotFromPosition(ledger, positionId, lotId);
    onUpdateLedger(updated);
    setToastNotification({
      type: 'success',
      message: `Removed purchase lot from position.`,
    });
  };

  // Delete Position confirmation trigger
  const handleDeletePosition = (pos: HoldingPosition) => {
    setDeleteModalPosition(pos);
  };

  // Confirm Position Deletion
  const handleConfirmDeletePosition = (pos: HoldingPosition) => {
    const updated = deletePosition(ledger, pos.id);
    onUpdateLedger(updated);
    setToastNotification({
      type: 'success',
      message: `Removed ${pos.ticker} from active holdings.`,
    });
  };

  // Toggle Lot Expansion for a position
  const toggleLotExpansion = (id: string) => {
    setExpandedLotIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  // Export CSV (Active Holdings)
  const handleExportCSV = () => {
    const headers = [
      'Ticker',
      'Instrument Name',
      'Asset Class',
      'Sector',
      'Momentum Rank',
      'Buffer Status',
      'Sector Tailwind',
      'Entry Date',
      'Quantity',
      'Avg Cost Price',
      'Last Close',
      'Current Value',
      'Unrealized PnL',
      'Unrealized PnL %',
      'Allocation %',
      'Lot Count',
    ];
    const rows = processedHoldings.map((h) => [
      h.ticker,
      `"${h.name}"`,
      h.assetClass,
      `"${h.resolvedSector || ''}"`,
      h.momentumRank !== null ? `#${h.momentumRank} of ${qualifiedPoolSize}` : h.isInNifty500 ? 'Out of Universe' : 'N/A',
      h.momentumRank === null && h.isInNifty500
        ? `"Exit (${h.disqualificationReason || 'Out of Momentum Universe'})"`
        : h.bufferZone === 'TOP_10'
        ? 'Top 10 Leader'
        : h.bufferZone === 'BUFFER_SAFE'
        ? 'Hold Buffer (<=35)'
        : h.bufferZone === 'BUFFER_WATCH'
        ? 'Near #35 Cutoff'
        : h.bufferZone === 'EXIT_ZONE'
        ? 'Exit (>35)'
        : 'N/A',
      h.hasTailwind ? 'Yes' : 'No',
      h.entryDate,
      h.quantity,
      h.avgCostPrice.toFixed(2),
      h.currentPrice.toFixed(2),
      h.currentValue.toFixed(2),
      h.unrealizedPnL.toFixed(2),
      `${h.unrealizedPnLPct.toFixed(2)}%`,
      `${h.allocationPct.toFixed(2)}%`,
      h.lots ? h.lots.length : 1,
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `moneta_portfolio_holdings_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export Full Tradebook CSV
  const handleExportTradebookCSV = () => {
    const csvContent = generateTradebookCsv(ledger);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `moneta_portfolio_tradebook_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-6">
      {/* 1. TOP METRICS BAR (KPI CARDS) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {/* Total Portfolio Value */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider font-mono">Portfolio Value</span>
            <div className="w-8 h-8 rounded-xl bg-slate-900 text-emerald-400 flex items-center justify-center shadow-xs">
              <Briefcase className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-2xl font-black text-slate-950 font-mono tracking-tight">
              ₹{metrics.totalPortfolioValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </div>
            <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5 font-medium">
              <span>Holdings: ₹{(metrics.totalPortfolioValue - metrics.availableCash).toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
              <span>•</span>
              <span className="text-emerald-700 font-semibold">{ledger.holdings.length} Positions</span>
            </div>
          </div>
        </div>

        {/* Net Invested Capital */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between group">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider font-mono">Net Invested</span>
            <div className="flex items-center gap-1.5">
              <button
                onClick={() => setIsCapitalModalOpen(true)}
                className="p-1 rounded-lg text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                title="Customize Net Invested / Starting Capital"
              >
                <Edit2 className="w-3.5 h-3.5" />
              </button>
              <div className="w-8 h-8 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center">
                <DollarSign className="w-4 h-4" />
              </div>
            </div>
          </div>
          <div>
            <div className="flex items-baseline justify-between">
              <div className="text-2xl font-black text-slate-950 font-mono tracking-tight">
                ₹{metrics.netInvestedCapital.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </div>
            </div>
            <div className="text-xs text-slate-500 mt-1 flex items-center justify-between font-medium">
              <div className="flex items-center gap-1.5">
                <span>Cumulative deployed</span>
                <span>•</span>
                <span className="text-blue-700 font-semibold">{metrics.netInvestedCapital === 0 ? 'Pure SIP (₹0 Base)' : 'SIP Base'}</span>
              </div>
              <button
                onClick={() => setIsCapitalModalOpen(true)}
                className="text-[11px] font-bold text-blue-600 hover:underline cursor-pointer"
              >
                Edit
              </button>
            </div>
          </div>
        </div>

        {/* Unrealized P/L */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider font-mono">Unrealized P/L</span>
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center ${
                metrics.unrealizedPnL >= 0 ? 'bg-emerald-50 text-emerald-600' : 'bg-rose-50 text-rose-600'
              }`}
            >
              {metrics.unrealizedPnL >= 0 ? <TrendingUp className="w-4 h-4" /> : <TrendingDown className="w-4 h-4" />}
            </div>
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span
                className={`text-2xl font-black font-mono tracking-tight ${
                  metrics.unrealizedPnL >= 0 ? 'text-emerald-700' : 'text-rose-700'
                }`}
              >
                {metrics.unrealizedPnL >= 0 ? '+' : ''}₹
                {metrics.unrealizedPnL.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </span>
              <span
                className={`px-2 py-0.5 rounded-full text-xs font-bold font-mono ${
                  metrics.unrealizedPnLPct >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                }`}
              >
                {metrics.unrealizedPnLPct >= 0 ? '+' : ''}
                {metrics.unrealizedPnLPct.toFixed(1)}%
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-1 font-medium">Live paper valuation on open slots</div>
          </div>
        </div>

        {/* Realized P/L */}
        <div className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-xs hover:border-slate-300 transition-all flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider font-mono">Realized P/L (FIFO)</span>
            <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center">
              <Check className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span
                className={`text-2xl font-black font-mono tracking-tight ${
                  metrics.lifetimeRealizedPnL >= 0 ? 'text-purple-900' : 'text-rose-700'
                }`}
              >
                {metrics.lifetimeRealizedPnL >= 0 ? '+' : ''}₹
                {metrics.lifetimeRealizedPnL.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </span>
              <span className="px-2 py-0.5 rounded-full text-xs font-bold font-mono bg-purple-100 text-purple-800">
                {metrics.closedWinRate.toFixed(0)}% Win
              </span>
            </div>
            <div className="text-xs text-slate-500 mt-1 flex items-center gap-1.5 font-medium">
              <span>{metrics.totalClosedTrades} Historical Exits</span>
              <span>•</span>
              <span className="text-purple-700 font-semibold">Locked Gains</span>
            </div>
          </div>
        </div>

        {/* Idle Cash & Defensive Reserve */}
        <div className="bg-gradient-to-br from-slate-900 to-slate-950 text-white rounded-2xl border border-slate-800 p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-400 mb-2">
            <span className="text-xs font-semibold uppercase tracking-wider font-mono text-emerald-400">
              Idle Cash &amp; Safe Haven
            </span>
            <button
              onClick={() => setIsCapitalModalOpen(true)}
              className="px-2 py-0.5 rounded-lg bg-slate-800 text-emerald-400 hover:bg-slate-700 text-[10px] font-mono font-bold transition-colors cursor-pointer border border-emerald-500/30"
              title="Deposit SIP / Adjust Cash"
            >
              + Deposit / Set
            </button>
          </div>
          <div>
            <div className="text-2xl font-black text-white font-mono tracking-tight">
              ₹{metrics.totalDefensiveReserve.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
            </div>
            <div className="text-xs text-slate-400 mt-1 flex items-center justify-between font-mono">
              <span>Cash: ₹{metrics.availableCash.toLocaleString('en-IN', { maximumFractionDigits: 0 })}</span>
              <span className="text-amber-300 font-semibold">
                Gold: ₹{metrics.goldbeesValue.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
              </span>
            </div>
          </div>
        </div>
      </div>

      {toastNotification && (
        <div className={`border px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center justify-between shadow-xs animate-in fade-in slide-in-from-top-2 ${
          toastNotification.type === 'error'
            ? 'bg-rose-50 border-rose-200 text-rose-800'
            : toastNotification.type === 'info'
            ? 'bg-blue-50 border-blue-200 text-blue-800'
            : 'bg-emerald-50 border-emerald-200 text-emerald-800'
        }`}>
          <span>{toastNotification.message}</span>
          <button
            onClick={() => setToastNotification(null)}
            className="text-slate-500 hover:text-slate-900 font-bold ml-2 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* 2. NAVIGATION SUB-TABS & GLOBAL ACTIONS */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white p-3 sm:p-3.5 rounded-2xl border border-slate-200/90 shadow-xs">
        {/* Navigation Tabs (Full width on small screens) */}
        <div className="grid grid-cols-3 sm:flex items-center gap-1 sm:gap-1.5 bg-slate-100/90 p-1 rounded-xl text-xs font-semibold w-full lg:w-auto">
          <button
            onClick={() => setActiveLedgerTab('HOLDINGS')}
            className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 rounded-lg transition-all cursor-pointer text-center ${
              activeLedgerTab === 'HOLDINGS'
                ? 'bg-white text-slate-950 font-bold shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span className="truncate">Holdings ({ledger.holdings.length})</span>
          </button>

          <button
            onClick={() => setActiveLedgerTab('TRADEBOOK')}
            className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 rounded-lg transition-all cursor-pointer text-center ${
              activeLedgerTab === 'TRADEBOOK'
                ? 'bg-white text-slate-950 font-bold shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 text-blue-600 shrink-0" />
            <span className="truncate">Tradebook</span>
          </button>

          <button
            onClick={() => setActiveLedgerTab('CLOSED')}
            className={`flex items-center justify-center gap-1.5 sm:gap-2 px-2.5 sm:px-3.5 py-2 rounded-lg transition-all cursor-pointer text-center ${
              activeLedgerTab === 'CLOSED'
                ? 'bg-white text-slate-950 font-bold shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5 text-purple-600 shrink-0" />
            <span className="truncate">Closed ({ledger.closedPositions.length})</span>
          </button>
        </div>

        {/* Global Action Toolbar */}
        <div className="flex items-center gap-2 flex-wrap justify-between sm:justify-end">
          {/* Adjust Capital & SIP */}
          <button
            onClick={() => setIsCapitalModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer flex-1 sm:flex-none justify-center"
            title="Customize starting base, deposit monthly SIP tranches, or reset cash reserve"
          >
            <DollarSign className="w-3.5 h-3.5 text-emerald-700" />
            <span>Adjust Capital</span>
          </button>

          {/* Export Tradebook CSV */}
          <button
            onClick={handleExportTradebookCSV}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
            title="Download complete transaction history to CSV"
          >
            <Download className="w-3.5 h-3.5 text-emerald-600" />
            <span className="hidden sm:inline">CSV</span>
          </button>

          {/* Backup & Restore JSON */}
          <button
            onClick={() => setIsBackupModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
            title="Backup or restore portfolio ledger state via JSON file"
          >
            <FileText className="w-3.5 h-3.5 text-blue-600" />
            <span className="hidden sm:inline">Backup</span>
          </button>

          {/* Reset / Clear All Transactions */}
          <button
            onClick={() => {
              setResetCashInput('0');
              setIsResetConfirmOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-xl text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200/70 transition-colors cursor-pointer"
            title="Clear all transactions and wipe dummy/mock records to start completely clean"
          >
            <Trash2 className="w-3.5 h-3.5 text-rose-600" />
            <span className="hidden lg:inline">Clear</span>
          </button>

          <button
            id="btn-add-manual-position"
            onClick={() => setIsAddModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 active:bg-slate-950 transition-colors shadow-xs cursor-pointer flex-1 sm:flex-none justify-center"
          >
            <PlusCircle className="w-4 h-4 text-emerald-400" />
            <span>Add Position</span>
          </button>
        </div>
      </div>

      {/* 3. CONDITIONAL MAIN VIEW CONTENT */}
      {activeLedgerTab === 'TRADEBOOK' ? (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs p-5">
          <TradebookHistoryView ledger={ledger} />
        </div>
      ) : activeLedgerTab === 'CLOSED' ? (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center font-bold">
                <History className="w-4 h-4" />
              </div>
              <div>
                <h3 className="font-bold text-slate-900 text-sm">Realized P&amp;L Ledger (FIFO Accounting)</h3>
                <p className="text-xs text-slate-500">
                  {ledger.closedPositions.length} historical exits • Net Realized Gains:{' '}
                  <strong className={metrics.lifetimeRealizedPnL >= 0 ? 'text-purple-700' : 'text-rose-700'}>
                    {metrics.lifetimeRealizedPnL >= 0 ? '+' : ''}₹{metrics.lifetimeRealizedPnL.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                  </strong>
                </p>
              </div>
            </div>
          </div>
          <div>
            {/* Mobile Cards for Closed Trades */}
            <div className="block md:hidden divide-y divide-slate-100 p-3 space-y-2.5">
              {ledger.closedPositions.length === 0 ? (
                <div className="py-8 text-center text-slate-400 font-sans text-xs">
                  No closed positions yet. Exited trades will appear here with FIFO accounting.
                </div>
              ) : (
                ledger.closedPositions.map((c) => {
                  const isWin = c.realizedPnL >= 0;
                  return (
                    <div
                      key={c.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2 font-mono text-xs shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-950 font-sans text-sm">{c.ticker}</div>
                          <div className="text-[10px] text-slate-500 font-sans">
                            {c.entryDate} → {c.exitDate} ({c.holdingPeriodDays ?? c.holdingDays ?? 0}d)
                          </div>
                        </div>
                        <div className="text-right">
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold text-xs ${
                              isWin ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {isWin ? '+' : ''}₹{Math.round(c.realizedPnL).toLocaleString('en-IN')}
                          </span>
                          <div className={`text-[10px] font-bold ${isWin ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {isWin ? '+' : ''}{c.realizedPnLPct.toFixed(1)}%
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                        <div>
                          <span className="text-[10px] text-slate-400 font-sans uppercase">Shares Exited</span>
                          <div className="font-bold text-slate-900">{c.quantity} shares</div>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 font-sans uppercase">Buy → Sell Price</span>
                          <div className="font-bold text-slate-900">
                            ₹{(c.entryPrice ?? c.buyPrice ?? 0).toFixed(2)} → ₹{(c.exitPrice ?? c.sellPrice ?? 0).toFixed(2)}
                          </div>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] font-sans">
                        <span className="text-slate-400">Exit Reason:</span>
                        <span className="px-2 py-0.5 rounded-sm bg-slate-100 text-slate-700 font-medium">
                          {c.exitReason}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table for Closed Trades */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-mono text-[11px] uppercase tracking-wider">
                    <th className="py-2.5 px-4 font-semibold">Ticker</th>
                    <th className="py-2.5 px-3 font-semibold">Entry Date</th>
                    <th className="py-2.5 px-3 font-semibold">Exit Date</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Holding Days</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Qty</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Buy Price</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Sell Price</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Realized P/L</th>
                    <th className="py-2.5 px-4 font-semibold">Exit Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {ledger.closedPositions.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400 font-sans">
                        No closed positions yet. Exited trades will appear here with FIFO accounting.
                      </td>
                    </tr>
                  ) : (
                    ledger.closedPositions.map((c) => {
                      const isWin = c.realizedPnL >= 0;
                      return (
                        <tr key={c.id} className="hover:bg-slate-50/80">
                          <td className="py-2.5 px-4 font-bold text-slate-900">{c.ticker}</td>
                          <td className="py-2.5 px-3 text-slate-600">{c.entryDate}</td>
                          <td className="py-2.5 px-3 text-slate-600">{c.exitDate}</td>
                          <td className="py-2.5 px-3 text-right text-slate-500">{c.holdingPeriodDays ?? c.holdingDays}d</td>
                          <td className="py-2.5 px-3 text-right font-semibold text-slate-900">{c.quantity}</td>
                          <td className="py-2.5 px-3 text-right text-slate-600">₹{(c.entryPrice ?? c.buyPrice ?? 0).toFixed(2)}</td>
                          <td className="py-2.5 px-3 text-right text-slate-600">₹{(c.exitPrice ?? c.sellPrice ?? 0).toFixed(2)}</td>
                          <td className={`py-2.5 px-3 text-right font-bold ${isWin ? 'text-purple-700' : 'text-rose-700'}`}>
                            {isWin ? '+' : ''}₹{c.realizedPnL.toFixed(2)} ({isWin ? '+' : ''}
                            {c.realizedPnLPct.toFixed(1)}%)
                          </td>
                          <td className="py-2.5 px-4 text-slate-600 font-sans">{c.exitReason}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        /* ACTIVE HOLDINGS VIEW */
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
          {/* Controls Toolbar */}
          <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 flex-1">
              {/* Search Input */}
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search holdings by ticker, name, or sector..."
                  className="w-full pl-9 pr-3.5 py-2 text-xs rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400 transition-all"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Asset Class Filter */}
              <div className="flex items-center gap-1 bg-slate-100/80 p-1 rounded-xl text-xs font-medium self-start sm:self-auto">
                <button
                  onClick={() => setAssetFilter('ALL')}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                    assetFilter === 'ALL' ? 'bg-white text-slate-900 font-bold shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All ({ledger.holdings.length})
                </button>
                <button
                  onClick={() => setAssetFilter('EQUITY')}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer ${
                    assetFilter === 'EQUITY' ? 'bg-white text-slate-900 font-bold shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Equities
                </button>
                <button
                  onClick={() => setAssetFilter('GOLDBEES')}
                  className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1 ${
                    assetFilter === 'GOLDBEES' ? 'bg-amber-100 text-amber-950 font-bold shadow-xs' : 'text-amber-800 hover:text-amber-950'
                  }`}
                >
                  <Shield className="w-3 h-3 text-amber-600" />
                  GOLDBEES
                </button>
              </div>

              {/* Performance Filter */}
              <div className="flex items-center gap-1 bg-slate-100/80 p-1 rounded-xl text-xs font-medium self-start sm:self-auto">
                <button
                  onClick={() => setPerfFilter('ALL')}
                  className={`px-2.5 py-1.5 rounded-lg transition-all cursor-pointer ${
                    perfFilter === 'ALL' ? 'bg-white text-slate-900 font-bold shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  All PnL
                </button>
                <button
                  onClick={() => setPerfFilter('GAINERS')}
                  className={`px-2.5 py-1.5 rounded-lg transition-all cursor-pointer ${
                    perfFilter === 'GAINERS' ? 'bg-emerald-100 text-emerald-900 font-bold shadow-xs' : 'text-slate-600 hover:text-emerald-700'
                  }`}
                >
                  Gainers
                </button>
                <button
                  onClick={() => setPerfFilter('LOSERS')}
                  className={`px-2.5 py-1.5 rounded-lg transition-all cursor-pointer ${
                    perfFilter === 'LOSERS' ? 'bg-rose-100 text-rose-900 font-bold shadow-xs' : 'text-slate-600 hover:text-rose-700'
                  }`}
                >
                  Losers
                </button>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-2 self-end lg:self-auto">
              <button
                onClick={handleExportCSV}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
                title="Export active holdings to CSV"
              >
                <Download className="w-3.5 h-3.5 text-slate-500" />
                <span className="hidden sm:inline">Export Holdings CSV</span>
              </button>
            </div>
          </div>

          {upcomingPortfolioAlerts.length > 0 && (
            <div className="px-4 sm:px-5 py-2.5 bg-amber-50/90 border-b border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950">
              <div className="flex items-center gap-2 flex-wrap">
                <CalendarClock className="w-4 h-4 text-amber-700 shrink-0" />
                <span className="font-bold">
                  Upcoming Corporate Actions in Your Portfolio ({upcomingPortfolioAlerts.length}):
                </span>
                {upcomingPortfolioAlerts.map(({ ticker, alert }, idx) => (
                  <span key={ticker} className="font-mono text-[11px] font-semibold">
                    {idx > 0 ? '• ' : ''}
                    {ticker} ({alert.actionType} Ex {formatCorporateActionExLabel(alert)})
                  </span>
                ))}
              </div>
              {onNavigateToCorporateActions && (
                <button
                  type="button"
                  onClick={onNavigateToCorporateActions}
                  className="text-[11px] font-bold text-amber-900 hover:text-amber-950 underline shrink-0 self-start sm:self-auto cursor-pointer"
                >
                  View Corp Actions →
                </button>
              )}
            </div>
          )}

        {/* Mobile Holdings Stacked Cards (Visible on Phones and Tablets < md) */}
        <div className="block md:hidden divide-y divide-slate-100 p-3 space-y-3">
          {processedHoldings.length === 0 ? (
            <div className="py-12 text-center px-4">
              <div className="max-w-md mx-auto space-y-3">
                <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center mx-auto shadow-xs">
                  <Briefcase className="w-6 h-6 text-emerald-600" />
                </div>
                <h4 className="font-bold text-slate-900 text-sm">
                  Clean Portfolio Ledger
                </h4>
                <p className="text-xs text-slate-500">
                  {searchQuery
                    ? 'No holdings match your current search query.'
                    : 'Zero false or dummy transactions recorded. Record your actual entry trades or customize starting base.'}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                  <button
                    onClick={() => setIsAddModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white shadow-xs"
                  >
                    <PlusCircle className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Add Position</span>
                  </button>
                  <button
                    onClick={() => setIsCapitalModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200"
                  >
                    <DollarSign className="w-3.5 h-3.5 text-emerald-700" />
                    <span>Adjust Capital</span>
                  </button>
                </div>
              </div>
            </div>
          ) : (
            processedHoldings.map((h) => {
              const isGold = h.assetClass === 'GOLDBEES' || h.ticker === 'GOLDBEES';
              const isGain = h.unrealizedPnL >= 0;
              const isLotsExpanded = expandedLotIds.has(h.id);
              const lotCount = h.lots && h.lots.length > 0 ? h.lots.length : 1;
              const tickerActions = corporateActionsMap?.get(
                h.ticker.toUpperCase().replace(/\.NS$/i, '')
              );
              const hasUpcomingAction = Boolean(tickerActions && tickerActions.length > 0);

              return (
                <div
                  key={h.id}
                  className={`p-3.5 rounded-2xl border transition-all ${
                    hasUpcomingAction
                      ? 'bg-amber-50/45 border-amber-300 border-l-4 border-l-amber-500'
                      : isLotsExpanded
                      ? 'bg-slate-50/80 border-slate-300'
                      : 'bg-white border-slate-200 shadow-2xs'
                  }`}
                >
                  {/* Top Header: Ticker, Badges, and Lot Pill */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-black shrink-0 ${
                          isGold
                            ? 'bg-amber-100 text-amber-900 border border-amber-300'
                            : 'bg-slate-900 text-white'
                        }`}
                      >
                        {isGold ? <Shield className="w-4 h-4" /> : h.ticker.substring(0, 2)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-slate-950 font-mono text-sm">{h.ticker}</span>
                          {isGold ? (
                            <span className="px-1.5 py-0.2 rounded-sm bg-amber-100 text-amber-900 text-[9px] font-bold font-mono">
                              SAFE HAVEN
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.2 rounded-sm bg-slate-100 text-slate-600 text-[9px] font-mono">
                              EQUITY
                            </span>
                          )}
                          <button
                            onClick={() => toggleLotExpansion(h.id)}
                            className="px-1.5 py-0.2 rounded-sm bg-blue-50 hover:bg-blue-100 text-blue-700 text-[9px] font-mono font-semibold flex items-center gap-0.5 border border-blue-200/60"
                          >
                            <Layers className="w-2.5 h-2.5" />
                            <span>{lotCount} lot{lotCount > 1 ? 's' : ''}</span>
                          </button>
                          <CorporateActionBadge alerts={tickerActions} compact />
                        </div>
                        <div className="text-[11px] text-slate-500 font-sans flex items-center gap-1.5 flex-wrap mt-0.5">
                          <span className="truncate max-w-[165px]">
                            {h.name} {h.resolvedSector ? `• ${h.resolvedSector}` : ''}
                          </span>
                          {h.hasTailwind && (
                            <span
                              className="text-[9px] font-semibold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded-sm border border-purple-200 shrink-0"
                              title={`Sector Tailwind: ${h.resolvedSector} (${h.tailwindInfo?.baselineWinnerCount || 0} macro leaders, ${h.tailwindInfo?.overlappingCount || 0} in active filter)`}
                            >
                              Tailwind
                            </span>
                          )}
                        </div>
                        {!isGold && (
                          <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                            {h.momentumRank !== null ? (
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm text-[10px] font-mono font-bold border ${
                                  h.bufferZone === 'TOP_10'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : h.bufferZone === 'BUFFER_SAFE'
                                    ? 'bg-sky-50 text-sky-800 border-sky-200'
                                    : h.bufferZone === 'BUFFER_WATCH'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-rose-50 text-rose-800 border-rose-200'
                                }`}
                                title={`Qualified Momentum Rank #${h.momentumRank} of ${qualifiedPoolSize} • Composite Score: ${h.compositeMomentumScore?.toFixed(1) ?? 'N/A'} • Drop threshold: disqualified or > #35`}
                              >
                                <span>Rank #{h.momentumRank}/{qualifiedPoolSize}</span>
                                <span className="font-sans font-semibold opacity-80">
                                  {h.bufferZone === 'TOP_10'
                                    ? '• Top 10'
                                    : h.bufferZone === 'BUFFER_SAFE'
                                    ? '• Safe (≤35)'
                                    : h.bufferZone === 'BUFFER_WATCH'
                                    ? '• Watch (≤35)'
                                    : '• Exit (>35)'}
                                </span>
                              </span>
                            ) : h.isInNifty500 ? (
                              <span
                                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm text-[10px] font-mono font-bold bg-rose-50 text-rose-800 border border-rose-200"
                                title={`Disqualified from Momentum Universe: ${h.disqualificationReason || 'Failed hard filter'} • Flagged for SELL in Strategy Cockpit`}
                              >
                                <span>Out of Universe</span>
                                <span className="font-sans font-semibold opacity-90">• Exit</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded-sm text-[10px] font-mono bg-slate-100 text-slate-500 border border-slate-200">
                                Outside N500
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Unrealized PnL % badge */}
                    <span
                      className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-bold shrink-0 ${
                        isGain ? 'text-emerald-800 bg-emerald-100/80' : 'text-rose-800 bg-rose-100/80'
                      }`}
                    >
                      {isGain ? '+' : ''}{h.unrealizedPnLPct.toFixed(1)}%
                    </span>
                  </div>

                  {/* Middle Metrics: 2x2 Grid */}
                  <div className="grid grid-cols-2 gap-2 mt-3 pt-2.5 border-t border-slate-100 text-xs font-mono">
                    <div>
                      <span className="text-[10px] text-slate-400 font-sans uppercase">Shares &amp; Avg Cost</span>
                      <div className="font-bold text-slate-900">
                        {h.quantity} shares <span className="font-normal text-slate-500">@ ₹{h.avgCostPrice.toFixed(2)}</span>
                      </div>
                    </div>
                    <div className="text-right">
                      <span className="text-[10px] text-slate-400 font-sans uppercase">Last Close &amp; Valuation</span>
                      <div className="font-bold text-slate-950">
                        ₹{h.currentPrice.toFixed(2)}{' '}
                        <span className="font-normal text-slate-500 text-[11px]">
                          (₹{Math.round(h.currentValue).toLocaleString('en-IN')})
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Allocation and Unrealized P/L */}
                  <div className="mt-2.5 pt-2 border-t border-slate-100 flex items-center justify-between gap-2">
                    <div className="flex-1 max-w-[140px]">
                      <div className="flex items-center justify-between text-[10px] text-slate-500 font-sans mb-1">
                        <span>Weight:</span>
                        <span className="font-bold text-slate-900 font-mono">{h.allocationPct.toFixed(1)}%</span>
                      </div>
                      <div className="w-full bg-slate-100 h-1.5 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full ${isGold ? 'bg-amber-400' : 'bg-emerald-500'}`}
                          style={{ width: `${Math.min(100, h.allocationPct * 4)}%` }}
                        />
                      </div>
                    </div>

                    <div className="text-right font-mono">
                      <div className={`font-black text-sm ${isGain ? 'text-emerald-700' : 'text-rose-700'}`}>
                        {isGain ? '+' : ''}₹{Math.round(h.unrealizedPnL).toLocaleString('en-IN')}
                      </div>
                      <div className={`text-[10px] font-bold ${isGain ? 'text-emerald-600' : 'text-rose-600'}`}>
                        {isGain ? '+' : ''}{h.unrealizedPnLPct.toFixed(1)}% P&amp;L
                      </div>
                    </div>
                  </div>

                  {/* Actions Toolbar on Mobile */}
                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                    <button
                      onClick={() => toggleLotExpansion(h.id)}
                      className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 flex items-center gap-1 cursor-pointer"
                    >
                      {isLotsExpanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      <span>{isLotsExpanded ? 'Hide Lots' : `Lots (${lotCount})`}</span>
                    </button>

                    <div className="flex items-center gap-1.5 font-sans">
                      <button
                        onClick={() => {
                          setAddLotModalPosition(h);
                          setLotQty('20');
                          setLotPrice(String(h.currentPrice));
                          setLotDate(new Date().toISOString().split('T')[0]);
                        }}
                        className="px-2.5 py-1 rounded-lg text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200"
                      >
                        +Lot
                      </button>
                      <button
                        onClick={() => {
                          setSellModalPosition(h);
                          setSellQty(String(h.quantity));
                          setSellPrice(String(h.currentPrice));
                          setSellExitReason('Rebalance Exit');
                        }}
                        className="px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 text-slate-700"
                      >
                        Sell
                      </button>
                      <button
                        onClick={() => setEditPositionModalPosition(h)}
                        className="p-1 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50"
                        title="Edit position"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDeletePosition(h)}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                        title="Delete position"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Expanded Lot Drawer on Mobile */}
                  {isLotsExpanded && (
                    <div className="mt-3 pt-3 border-t border-slate-200 bg-slate-50 -mx-3.5 -mb-3.5 p-3 rounded-b-2xl">
                      <HoldingsLotDrawer
                        position={h}
                        onAddLot={(pos) => {
                          setAddLotModalPosition(pos);
                          setLotQty('20');
                          setLotPrice(String(pos.currentPrice));
                          setLotDate(new Date().toISOString().split('T')[0]);
                        }}
                        onEditLot={handleEditLot}
                        onDeleteLot={handleDeleteLot}
                        onOpenEditModal={(pos) => setEditPositionModalPosition(pos)}
                      />
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table of Active Holdings (Hidden on Mobile, Visible on md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-mono text-[11px] uppercase tracking-wider">
                <th
                  onClick={() => {
                    if (sortField === 'ticker') setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
                    else {
                      setSortField('ticker');
                      setSortDirection('asc');
                    }
                  }}
                  className="py-3 px-4 font-semibold cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Ticker &amp; Instrument</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th
                  onClick={() => {
                    if (sortField === 'rank') setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
                    else {
                      setSortField('rank');
                      setSortDirection('asc');
                    }
                  }}
                  className="py-3 px-3 font-semibold cursor-pointer hover:text-slate-900 whitespace-nowrap"
                  title="Current Nifty 500 Momentum Rank vs Top 35 Retention Buffer"
                >
                  <div className="flex items-center gap-1.5">
                    <span>Rank (≤35)</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th className="py-3 px-3 font-semibold">Entry Date</th>
                <th className="py-3 px-3 font-semibold text-right">Shares / Qty</th>
                <th className="py-3 px-3 font-semibold text-right">Avg Cost (₹)</th>
                <th className="py-3 px-3 font-semibold text-right" title="Valued strictly at latest finalized EOD session close">Last Close (₹)</th>
                <th
                  onClick={() => {
                    if (sortField === 'allocation') setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
                    else {
                      setSortField('allocation');
                      setSortDirection('desc');
                    }
                  }}
                  className="py-3 px-3 font-semibold text-right cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Allocation</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th
                  onClick={() => {
                    if (sortField === 'pnl') setSortDirection((d) => (d === 'asc' ? 'desc' : 'asc'));
                    else {
                      setSortField('pnl');
                      setSortDirection('desc');
                    }
                  }}
                  className="py-3 px-3 font-semibold text-right cursor-pointer hover:text-slate-900"
                >
                  <div className="flex items-center justify-end gap-1.5">
                    <span>Unrealized P/L</span>
                    <ArrowUpDown className="w-3 h-3" />
                  </div>
                </th>
                <th className="py-3 px-4 font-semibold text-center">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {processedHoldings.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-14 text-center px-4">
                    <div className="max-w-md mx-auto space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-200 flex items-center justify-center mx-auto shadow-xs">
                        <Briefcase className="w-6 h-6 text-emerald-600" />
                      </div>
                      <h4 className="font-bold text-slate-900 text-sm sm:text-base">
                        Clean Portfolio Ledger — Ready for Actual Transactions
                      </h4>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        {searchQuery
                          ? 'No holdings match your current search query.'
                          : 'Zero false or dummy transactions recorded. Record your actual entry trades below, import a tradebook CSV/JSON, or review recommended setups in the Strategy Cockpit.'}
                      </p>
                      <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                        <button
                          onClick={() => setIsAddModalOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition-colors cursor-pointer shadow-xs"
                        >
                          <PlusCircle className="w-3.5 h-3.5 text-emerald-400" />
                          <span>Add Real Position</span>
                        </button>
                        <button
                          onClick={() => setIsCapitalModalOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition-colors cursor-pointer"
                        >
                          <DollarSign className="w-3.5 h-3.5 text-emerald-700" />
                          <span>Adjust Capital / Cash</span>
                        </button>
                        <button
                          onClick={() => setIsBackupModalOpen(true)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5 text-blue-600" />
                          <span>Import JSON / Backup</span>
                        </button>
                        {onNavigateToCockpit && (
                          <button
                            onClick={onNavigateToCockpit}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 transition-colors cursor-pointer"
                          >
                            <span>Strategy Cockpit</span>
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </td>
                </tr>
              ) : (
                processedHoldings.map((h) => {
                  const isGold = h.assetClass === 'GOLDBEES' || h.ticker === 'GOLDBEES';
                  const isGain = h.unrealizedPnL >= 0;
                  const isLotsExpanded = expandedLotIds.has(h.id);
                  const lotCount = h.lots && h.lots.length > 0 ? h.lots.length : 1;
                  const tickerActions = corporateActionsMap?.get(
                    h.ticker.toUpperCase().replace(/\.NS$/i, '')
                  );
                  const hasUpcomingAction = Boolean(tickerActions && tickerActions.length > 0);

                  return (
                    <React.Fragment key={h.id}>
                      <tr
                        className={`hover:bg-slate-50/70 transition-colors group ${
                          hasUpcomingAction
                            ? 'bg-amber-50/45 border-l-4 border-l-amber-500'
                            : isLotsExpanded
                            ? 'bg-slate-50/60'
                            : ''
                        }`}
                      >
                        {/* Ticker & Name */}
                        <td className="py-3.5 px-4">
                          <div className="flex items-start gap-2">
                            {/* Expand Lots button */}
                            <button
                              onClick={() => toggleLotExpansion(h.id)}
                              className="mt-1 p-0.5 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 transition-colors cursor-pointer"
                              title={isLotsExpanded ? 'Collapse lots' : 'Expand lot breakdown'}
                            >
                              {isLotsExpanded ? (
                                <ChevronDown className="w-4 h-4 text-slate-700" />
                              ) : (
                                <ChevronRight className="w-4 h-4 text-slate-400" />
                              )}
                            </button>

                            <div
                              className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-black shrink-0 ${
                                isGold
                                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                                  : 'bg-slate-900 text-white'
                              }`}
                            >
                              {isGold ? <Shield className="w-3.5 h-3.5" /> : h.ticker.substring(0, 2)}
                            </div>
                            <div>
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-950 font-mono text-sm">{h.ticker}</span>
                                {isGold ? (
                                  <span className="px-1.5 py-0.5 rounded-sm bg-amber-100 text-amber-900 text-[10px] font-bold font-mono">
                                    SAFE HAVEN
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded-sm bg-slate-100 text-slate-600 text-[10px] font-mono">
                                    EQUITY
                                  </span>
                                )}

                                {/* Lot Count Badge */}
                                <button
                                  onClick={() => toggleLotExpansion(h.id)}
                                  className="px-1.5 py-0.2 rounded-sm bg-blue-50 hover:bg-blue-100 text-blue-700 text-[10px] font-mono font-semibold flex items-center gap-0.5 cursor-pointer border border-blue-200/60"
                                  title="View purchase lots"
                                >
                                  <Layers className="w-2.5 h-2.5" />
                                  <span>{lotCount} lot{lotCount > 1 ? 's' : ''}</span>
                                </button>
                                <CorporateActionBadge alerts={tickerActions} compact />
                              </div>
                              <div className="text-[11px] text-slate-500 truncate max-w-[190px]">
                                {h.name}
                              </div>
                              {(h.resolvedSector || h.hasTailwind) && (
                                <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                  {h.resolvedSector && (
                                    <span className="text-[10px] text-slate-400 font-mono truncate max-w-[140px]">
                                      {h.resolvedSector}
                                    </span>
                                  )}
                                  {h.hasTailwind && (
                                    <span
                                      className="text-[9px] font-semibold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded-sm border border-purple-200 shrink-0"
                                      title={`Sector Tailwind: ${h.resolvedSector} shows institutional momentum (${h.tailwindInfo?.baselineWinnerCount || 0} macro leaders, ${h.tailwindInfo?.overlappingCount || 0} in active filter)`}
                                    >
                                      Tailwind
                                    </span>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                      {/* Momentum Rank & Top 35 Retention Buffer */}
                      <td className="py-3.5 px-3 whitespace-nowrap">
                        {isGold ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-sm bg-amber-50 text-amber-800 border border-amber-200/80 text-[10px] font-mono font-semibold">
                            Safe Haven
                          </span>
                        ) : h.momentumRank !== null ? (
                          <div
                            className="space-y-0.5"
                            title={`Qualified Momentum Rank #${h.momentumRank} of ${qualifiedPoolSize} • Composite Score: ${h.compositeMomentumScore?.toFixed(1) ?? 'N/A'} • Exits if disqualified from Momentum Universe or rank > #35`}
                          >
                            <div className="flex items-center gap-1.5">
                              <span
                                className={`font-mono font-bold text-xs px-1.5 py-0.5 rounded-sm border ${
                                  h.bufferZone === 'TOP_10'
                                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                    : h.bufferZone === 'BUFFER_SAFE'
                                    ? 'bg-sky-50 text-sky-800 border-sky-200'
                                    : h.bufferZone === 'BUFFER_WATCH'
                                    ? 'bg-amber-50 text-amber-800 border-amber-200'
                                    : 'bg-rose-50 text-rose-800 border-rose-200'
                                }`}
                              >
                                #{h.momentumRank}
                              </span>
                              <span
                                className={`text-[10px] font-semibold ${
                                  h.bufferZone === 'TOP_10'
                                    ? 'text-emerald-700'
                                    : h.bufferZone === 'BUFFER_SAFE'
                                    ? 'text-sky-700'
                                    : h.bufferZone === 'BUFFER_WATCH'
                                    ? 'text-amber-700'
                                    : 'text-rose-700'
                                }`}
                              >
                                {h.bufferZone === 'TOP_10'
                                  ? 'Top 10'
                                  : h.bufferZone === 'BUFFER_SAFE'
                                  ? 'Buffer Safe'
                                  : h.bufferZone === 'BUFFER_WATCH'
                                  ? 'Near #35'
                                  : 'Exit (>35)'}
                              </span>
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              of {qualifiedPoolSize}{h.compositeMomentumScore !== null ? ` • Score ${h.compositeMomentumScore.toFixed(1)}` : ''}
                            </div>
                          </div>
                        ) : h.isInNifty500 ? (
                          <div
                            className="space-y-0.5"
                            title={`Disqualified from Momentum Universe (${h.disqualificationReason || 'Failed hard filter'}) • Flagged for SELL in Strategy Cockpit`}
                          >
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-bold text-xs px-1.5 py-0.5 rounded-sm border bg-rose-50 text-rose-800 border-rose-200">
                                Exit
                              </span>
                              <span className="text-[10px] font-semibold text-rose-700">
                                Out of Universe
                              </span>
                            </div>
                            {h.disqualificationReason && (
                              <div className="text-[10px] text-rose-500/90 font-sans truncate max-w-[165px]">
                                {h.disqualificationReason}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[10px] font-mono text-slate-400">Outside N500</span>
                        )}
                      </td>

                      {/* Entry Date */}
                      <td className="py-3.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                        {h.entryDate}
                      </td>

                      {/* Current Shares / Qty (with inline double click) */}
                      <td className="py-3.5 px-3 text-right">
                        {inlineEditing?.id === h.id && inlineEditing.field === 'quantity' ? (
                          <div className="flex items-center justify-end gap-1">
                            <input
                              type="number"
                              value={inlineEditing.val}
                              onChange={(e) => setInlineEditing({ ...inlineEditing, val: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveInlineEdit();
                                if (e.key === 'Escape') setInlineEditing(null);
                              }}
                              autoFocus
                              className="w-20 px-2 py-1 text-right font-mono text-xs border border-emerald-500 rounded-md bg-white focus:outline-hidden ring-2 ring-emerald-500/20"
                            />
                            <button
                              onClick={handleSaveInlineEdit}
                              className="p-1 text-emerald-600 hover:text-emerald-700 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setInlineEditing(null)}
                              className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div
                            onClick={() => setInlineEditing({ id: h.id, field: 'quantity', val: String(h.quantity) })}
                            className="font-mono font-bold text-slate-900 cursor-pointer hover:text-emerald-700 hover:underline flex items-center justify-end gap-1 group/item"
                            title="Click to edit quantity inline"
                          >
                            <span>{h.quantity}</span>
                            <Edit2 className="w-2.5 h-2.5 text-slate-300 opacity-0 group-hover/item:opacity-100" />
                          </div>
                        )}
                      </td>

                      {/* Avg Cost Price (with inline edit) */}
                      <td className="py-3.5 px-3 text-right">
                        {inlineEditing?.id === h.id && inlineEditing.field === 'cost' ? (
                          <div className="flex items-center justify-end gap-1">
                            <input
                              type="number"
                              step="0.05"
                              value={inlineEditing.val}
                              onChange={(e) => setInlineEditing({ ...inlineEditing, val: e.target.value })}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') handleSaveInlineEdit();
                                if (e.key === 'Escape') setInlineEditing(null);
                              }}
                              autoFocus
                              className="w-24 px-2 py-1 text-right font-mono text-xs border border-emerald-500 rounded-md bg-white focus:outline-hidden ring-2 ring-emerald-500/20"
                            />
                            <button
                              onClick={handleSaveInlineEdit}
                              className="p-1 text-emerald-600 hover:text-emerald-700 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => setInlineEditing(null)}
                              className="p-1 text-slate-400 hover:text-slate-600 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ) : (
                          <div
                            onClick={() => setInlineEditing({ id: h.id, field: 'cost', val: String(h.avgCostPrice) })}
                            className="font-mono text-slate-700 cursor-pointer hover:text-emerald-700 hover:underline flex items-center justify-end gap-1 group/item"
                            title="Click to edit average cost inline"
                          >
                            <span>₹{h.avgCostPrice.toFixed(2)}</span>
                            <Edit2 className="w-2.5 h-2.5 text-slate-300 opacity-0 group-hover/item:opacity-100" />
                          </div>
                        )}
                      </td>

                      {/* Last Close Valuation */}
                      <td className="py-3.5 px-3 text-right font-mono">
                        <div className="font-bold text-slate-950">₹{h.currentPrice.toFixed(2)}</div>
                        <div className="text-[10px] text-slate-400">
                          Val: ₹{Math.round(h.currentValue).toLocaleString('en-IN')}
                        </div>
                      </td>

                      {/* Allocation % */}
                      <td className="py-3.5 px-3 text-right">
                        <div className="font-mono font-bold text-slate-900">{h.allocationPct.toFixed(1)}%</div>
                        <div className="w-16 ml-auto bg-slate-100 h-1.5 rounded-full overflow-hidden mt-1">
                          <div
                            className={`h-full rounded-full ${isGold ? 'bg-amber-400' : 'bg-emerald-500'}`}
                            style={{ width: `${Math.min(100, h.allocationPct * 4)}%` }}
                          />
                        </div>
                      </td>

                      {/* Unrealized P/L */}
                      <td className="py-3.5 px-3 text-right font-mono">
                        <div className={`font-bold ${isGain ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {isGain ? '+' : ''}₹{Math.round(h.unrealizedPnL).toLocaleString('en-IN')}
                        </div>
                        <div
                          className={`text-[10px] font-semibold flex items-center justify-end gap-0.5 ${
                            isGain ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          {isGain ? <ArrowUpRight className="w-2.5 h-2.5" /> : <ArrowDownRight className="w-2.5 h-2.5" />}
                          <span>
                            {isGain ? '+' : ''}
                            {h.unrealizedPnLPct.toFixed(1)}%
                          </span>
                        </div>
                      </td>

                      {/* Actions Menu */}
                      <td className="py-3.5 px-4 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          <button
                            onClick={() => setEditPositionModalPosition(h)}
                            className="p-1.5 rounded-md text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="Edit transaction fill price, shares, and lots"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              setSellModalPosition(h);
                              setSellQty(String(h.quantity));
                              setSellPrice(String(h.currentPrice));
                              setSellExitReason('Rebalance Exit');
                            }}
                            className="px-2 py-1 rounded-md text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                            title="Sell or trim position"
                          >
                            Sell/Trim
                          </button>
                          <button
                            onClick={() => {
                              setAddLotModalPosition(h);
                              setLotQty('20');
                              setLotPrice(String(h.currentPrice));
                              setLotDate(new Date().toISOString().split('T')[0]);
                            }}
                            className="px-2 py-1 rounded-md text-[11px] font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 transition-colors cursor-pointer"
                            title="Add lot to position"
                          >
                            +Lot
                          </button>
                          <button
                            onClick={() => handleDeletePosition(h)}
                            className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Remove position from ledger"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                      </tr>

                      {/* Expandable Lot Drawer Sub-Row */}
                      {isLotsExpanded && (
                        <tr className="bg-slate-50/70 border-b border-slate-200">
                          <td colSpan={10} className="p-3 sm:px-6 sm:py-3">
                            <HoldingsLotDrawer
                              position={h}
                              onAddLot={(pos) => {
                                setAddLotModalPosition(pos);
                                setLotQty('20');
                                setLotPrice(String(pos.currentPrice));
                                setLotDate(new Date().toISOString().split('T')[0]);
                              }}
                              onEditLot={handleEditLot}
                              onDeleteLot={handleDeleteLot}
                              onOpenEditModal={(pos) => setEditPositionModalPosition(pos)}
                            />
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {/* 3. REALIZED LEDGER (CLOSED POSITIONS) */}
      <div className="bg-white rounded-2xl border border-slate-200/90 shadow-xs overflow-hidden">
        {/* Collapsible Header */}
        <div
          onClick={() => setIsRealizedLedgerExpanded(!isRealizedLedgerExpanded)}
          className="p-4 sm:p-5 flex items-center justify-between cursor-pointer hover:bg-slate-50/70 transition-colors border-b border-slate-100 select-none"
        >
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center">
              <Check className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-slate-900 text-sm sm:text-base">Realized Ledger (Closed Positions)</h3>
                <span className="px-2 py-0.5 rounded-full text-[11px] font-mono font-bold bg-purple-100 text-purple-800">
                  FIFO Accounting
                </span>
                <span className="text-xs text-slate-400">({ledger.closedPositions.length} historical trades)</span>
              </div>
              <p className="text-xs text-slate-500">
                Lifetime Realized P/L:{' '}
                <strong className={metrics.lifetimeRealizedPnL >= 0 ? 'text-purple-700' : 'text-rose-700'}>
                  {metrics.lifetimeRealizedPnL >= 0 ? '+' : ''}₹{metrics.lifetimeRealizedPnL.toLocaleString('en-IN', { maximumFractionDigits: 0 })}
                </strong>{' '}
                • Win Rate: <strong>{metrics.closedWinRate.toFixed(1)}%</strong>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 text-slate-400">
            <span className="text-xs font-medium hidden sm:inline">
              {isRealizedLedgerExpanded ? 'Collapse' : 'Expand'}
            </span>
            {isRealizedLedgerExpanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </div>
        </div>

        {isRealizedLedgerExpanded && (
          <div>
            {/* Mobile Cards for Realized Closed Positions */}
            <div className="block md:hidden divide-y divide-slate-100 p-3 space-y-2.5">
              {ledger.closedPositions.length === 0 ? (
                <div className="py-8 text-center text-slate-400 font-sans text-xs">
                  No closed positions yet. Exited trades will appear here with FIFO accounting.
                </div>
              ) : (
                ledger.closedPositions.map((c) => {
                  const isWin = c.realizedPnL >= 0;
                  return (
                    <div
                      key={c.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2 font-mono text-xs shadow-2xs"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-slate-950 font-sans text-sm">{c.ticker}</div>
                          <div className="text-[10px] text-slate-500 font-sans">
                            {c.entryDate} → {c.exitDate} ({c.holdingDays ?? c.holdingPeriodDays ?? 0}d)
                          </div>
                        </div>
                        <div className="text-right">
                          <span
                            className={`px-2 py-0.5 rounded-md font-bold text-xs ${
                              isWin ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                            }`}
                          >
                            {isWin ? '+' : ''}₹{Math.round(c.realizedPnL).toLocaleString('en-IN')}
                          </span>
                          <div className={`text-[10px] font-bold ${isWin ? 'text-emerald-700' : 'text-rose-700'}`}>
                            {isWin ? '+' : ''}{c.realizedPnLPct.toFixed(1)}%
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                        <div>
                          <span className="text-[10px] text-slate-400 font-sans uppercase">Shares Exited</span>
                          <div className="font-bold text-slate-900">{c.quantity} shares</div>
                        </div>
                        <div className="text-right">
                          <span className="text-[10px] text-slate-400 font-sans uppercase">Buy → Sell</span>
                          <div className="font-bold text-slate-900">
                            ₹{(c.buyPrice ?? c.entryPrice ?? 0).toFixed(2)} → ₹{(c.sellPrice ?? c.exitPrice ?? 0).toFixed(2)}
                          </div>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] font-sans">
                        <span className="text-slate-400">Exit Reason:</span>
                        <span className="px-2 py-0.5 rounded-sm bg-slate-100 text-slate-700 font-medium">
                          {c.exitReason}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-slate-500 font-mono text-[11px] uppercase tracking-wider">
                    <th className="py-2.5 px-4 font-semibold">Ticker</th>
                    <th className="py-2.5 px-3 font-semibold">Entry Date</th>
                    <th className="py-2.5 px-3 font-semibold">Exit Date</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Holding Days</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Qty</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Buy Price</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Sell Price</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Realized P/L</th>
                    <th className="py-2.5 px-4 font-semibold">Exit Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono">
                  {ledger.closedPositions.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-slate-400 font-sans">
                        No closed positions yet. Exited trades will appear here with FIFO accounting.
                      </td>
                    </tr>
                  ) : (
                    ledger.closedPositions.map((c) => {
                      const isWin = c.realizedPnL >= 0;
                      return (
                        <tr key={c.id} className="hover:bg-slate-50/50 transition-colors">
                          <td className="py-3 px-4 font-bold text-slate-900">{c.ticker}</td>
                          <td className="py-3 px-3 text-slate-600">{c.entryDate}</td>
                          <td className="py-3 px-3 text-slate-600">{c.exitDate}</td>
                          <td className="py-3 px-3 text-right text-slate-700">{c.holdingDays}d</td>
                          <td className="py-3 px-3 text-right text-slate-900 font-bold">{c.quantity}</td>
                          <td className="py-3 px-3 text-right text-slate-600">₹{c.buyPrice.toFixed(2)}</td>
                          <td className="py-3 px-3 text-right text-slate-900 font-bold">₹{c.sellPrice.toFixed(2)}</td>
                          <td className="py-3 px-3 text-right">
                            <span className={`font-bold ${isWin ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {isWin ? '+' : ''}₹{Math.round(c.realizedPnL).toLocaleString('en-IN')}
                            </span>
                            <span
                              className={`ml-1 text-[10px] ${
                                isWin ? 'text-emerald-600' : 'text-rose-600'
                              }`}
                            >
                              ({isWin ? '+' : ''}
                              {c.realizedPnLPct.toFixed(1)}%)
                            </span>
                          </td>
                          <td className="py-3 px-4">
                            <span className="px-2 py-0.5 rounded-sm bg-slate-100 text-slate-700 text-[10px] font-sans font-medium">
                              {c.exitReason}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* MODAL: ADD MANUAL POSITION */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center">
                  <PlusCircle className="w-4 h-4 text-emerald-400" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-950 text-sm">Add Manual Position</h3>
                  <p className="text-xs text-slate-500">Record a manual execution in the ledger</p>
                </div>
              </div>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddManualPositionSubmit} className="p-5 space-y-4">
              {/* Asset Class */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Asset Class</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setNewAssetClass('EQUITY');
                      if (newTicker === 'GOLDBEES') setNewTicker('');
                    }}
                    className={`py-2 px-3 text-xs rounded-xl font-bold border transition-all cursor-pointer ${
                      newAssetClass === 'EQUITY'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    Equity Stock
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewAssetClass('GOLDBEES');
                      setNewTicker('GOLDBEES');
                      setNewName('Nippon India ETF Gold BeES');
                    }}
                    className={`py-2 px-3 text-xs rounded-xl font-bold border transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                      newAssetClass === 'GOLDBEES'
                        ? 'border-amber-500 bg-amber-500 text-slate-950'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    <Shield className="w-3.5 h-3.5 text-amber-900" />
                    GOLDBEES (Safe Haven)
                  </button>
                </div>
              </div>

              {/* Ticker & Name */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Ticker Symbol <span className="text-[10px] text-slate-400 font-normal">(N500 / Portfolio / ETFs)</span>
                  </label>
                  <TickerAutocompleteInput
                    value={newTicker}
                    onChange={(val) => setNewTicker(val)}
                    onSelectCandidate={(cand) => {
                      setNewTicker(cand.ticker);
                      setNewName(cand.name);
                      if (cand.assetClass) {
                        setNewAssetClass(cand.assetClass);
                      } else if (cand.ticker === 'GOLDBEES' || cand.ticker === 'LIQUIDBEES') {
                        setNewAssetClass('GOLDBEES');
                      }
                      if (cand.cmp && cand.cmp > 0) {
                        setNewFillPrice(String(cand.cmp));
                      }
                    }}
                    ledger={ledger}
                    universeStocks={universeStocks}
                    placeholder="e.g. COCHINSHIP, GOLDBEES..."
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Company / Fund Name</label>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Cochin Shipyard"
                    className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                  />
                </div>
              </div>

              {/* Quick autofill from universe */}
              {newAssetClass === 'EQUITY' && universeStocks.length > 0 && (
                <div>
                  <span className="text-[10px] text-slate-400 font-medium">Quick Select Momentum Stock:</span>
                  <div className="flex flex-wrap gap-1.5 mt-1 max-h-20 overflow-y-auto p-1 bg-slate-50 rounded-lg border border-slate-100">
                    {universeStocks.slice(0, 10).map((s) => (
                      <button
                        type="button"
                        key={s.ticker}
                        onClick={() => handleSelectUniverseStock(s.ticker)}
                        className="px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-white border border-slate-200 hover:border-slate-400 text-slate-700 transition-colors cursor-pointer"
                      >
                        {s.ticker}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Buy Date */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Execution / Buy Date</label>
                <input
                  type="date"
                  required
                  value={newEntryDate}
                  onChange={(e) => setNewEntryDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                />
              </div>

              {/* Quantity and Fill Price */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Shares / Quantity</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={newQuantity}
                    onChange={(e) => setNewQuantity(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Fill Price (₹)</label>
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    required
                    value={newFillPrice}
                    onChange={(e) => setNewFillPrice(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                  />
                </div>
              </div>

              {/* Total Cost Preview */}
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-center justify-between">
                <span className="text-slate-500 font-medium">Estimated Deployment:</span>
                <span className="font-mono font-bold text-slate-950">
                  ₹{((parseFloat(newQuantity) || 0) * (parseFloat(newFillPrice) || 0)).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                </span>
              </div>

              {/* Buttons */}
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition-colors shadow-xs cursor-pointer"
                >
                  Commit Position
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SELL / TRIM POSITION */}
      {sellModalPosition && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div>
                <h3 className="font-bold text-slate-950 text-sm">
                  Sell / Trim {sellModalPosition.ticker}
                </h3>
                <p className="text-xs text-slate-500">
                  Available to sell: {sellModalPosition.quantity} shares (Avg Cost: ₹{sellModalPosition.avgCostPrice.toFixed(2)})
                </p>
              </div>
              <button
                onClick={() => setSellModalPosition(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSellSubmit} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Quantity to Sell</label>
                  <input
                    type="number"
                    min="1"
                    max={sellModalPosition.quantity}
                    required
                    value={sellQty}
                    onChange={(e) => setSellQty(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                  />
                  <div className="flex gap-1.5 mt-1">
                    <button
                      type="button"
                      onClick={() => setSellQty(String(Math.ceil(sellModalPosition.quantity / 2)))}
                      className="text-[10px] text-blue-600 hover:underline font-mono"
                    >
                      50% Trim
                    </button>
                    <span className="text-slate-300">•</span>
                    <button
                      type="button"
                      onClick={() => setSellQty(String(sellModalPosition.quantity))}
                      className="text-[10px] text-blue-600 hover:underline font-mono"
                    >
                      100% Exit
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Sell Fill Price (₹)</label>
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    required
                    value={sellPrice}
                    onChange={(e) => setSellPrice(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Exit Date</label>
                <input
                  type="date"
                  required
                  value={sellExitDate}
                  onChange={(e) => setSellExitDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Exit Reason</label>
                <select
                  value={sellExitReason}
                  onChange={(e) => setSellExitReason(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                >
                  <option value="Wednesday Rebalance Exit">Wednesday Rebalance Exit</option>
                  <option value="Rank Dropped Below Top 35">Rank Dropped Below Top 35</option>
                  <option value="Circuit Breaker Cash Out">Circuit Breaker Cash Out (Deploy GOLDBEES)</option>
                  <option value="Manual Profit Trim">Manual Profit Trim</option>
                  <option value="Stop Loss Triggered">Stop Loss Triggered</option>
                  <option value="Capital Reallocation">Capital Reallocation</option>
                </select>
              </div>

              {/* FIFO Realized P/L Preview */}
              {(() => {
                const q = parseInt(sellQty, 10) || 0;
                const p = parseFloat(sellPrice) || 0;
                const cost = q * sellModalPosition.avgCostPrice;
                const proceeds = q * p;
                const pnl = proceeds - cost;
                const pnlPct = cost > 0 ? (pnl / cost) * 100 : 0;
                const isWin = pnl >= 0;

                return (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1.5 font-mono">
                    <div className="flex justify-between text-slate-600">
                      <span>Cash Released to Reserve:</span>
                      <strong className="text-slate-950">₹{proceeds.toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">FIFO Realized P/L:</span>
                      <strong className={isWin ? 'text-emerald-700' : 'text-rose-700'}>
                        {isWin ? '+' : ''}₹{pnl.toLocaleString('en-IN', { maximumFractionDigits: 2 })} ({isWin ? '+' : ''}
                        {pnlPct.toFixed(1)}%)
                      </strong>
                    </div>
                  </div>
                );
              })()}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSellModalPosition(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 transition-colors shadow-xs cursor-pointer"
                >
                  Confirm Exit &amp; Log Realized P/L
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD LOT TO POSITION */}
      {addLotModalPosition && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/50">
              <div>
                <h3 className="font-bold text-slate-950 text-sm">
                  Add Lot to {addLotModalPosition.ticker}
                </h3>
                <p className="text-xs text-slate-500">
                  Current: {addLotModalPosition.quantity} shares @ ₹{addLotModalPosition.avgCostPrice.toFixed(2)}
                </p>
              </div>
              <button
                onClick={() => setAddLotModalPosition(null)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleAddLotSubmit} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Date of Lot</label>
                <input
                  type="date"
                  required
                  value={lotDate}
                  onChange={(e) => setLotDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Additional Shares</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={lotQty}
                    onChange={(e) => setLotQty(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Purchase Price (₹)</label>
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    required
                    value={lotPrice}
                    onChange={(e) => setLotPrice(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
                  />
                </div>
              </div>

              {/* Blended Cost Preview */}
              {(() => {
                const addQ = parseInt(lotQty, 10) || 0;
                const addP = parseFloat(lotPrice) || 0;
                const newTotalQ = addLotModalPosition.quantity + addQ;
                const newTotalCost = addLotModalPosition.quantity * addLotModalPosition.avgCostPrice + addQ * addP;
                const newAvg = newTotalQ > 0 ? newTotalCost / newTotalQ : 0;

                return (
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1 font-mono">
                    <div className="flex justify-between text-slate-600">
                      <span>Capital Required:</span>
                      <strong className="text-slate-950">₹{(addQ * addP).toLocaleString('en-IN', { maximumFractionDigits: 2 })}</strong>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>New Total Shares:</span>
                      <strong className="text-slate-950">{newTotalQ}</strong>
                    </div>
                    <div className="flex justify-between text-emerald-800 font-semibold pt-1 border-t border-slate-200">
                      <span>New Blended Avg Cost:</span>
                      <span>₹{newAvg.toFixed(2)}</span>
                    </div>
                  </div>
                );
              })()}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddLotModalPosition(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition-colors shadow-xs cursor-pointer"
                >
                  Confirm Lot
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT POSITION & LOT DETAILS */}
      <EditPositionModal
        isOpen={!!editPositionModalPosition}
        onClose={() => setEditPositionModalPosition(null)}
        position={editPositionModalPosition}
        onSave={handleSaveEditPosition}
        onDelete={(pos) => {
          setEditPositionModalPosition(null);
          setDeleteModalPosition(pos);
        }}
      />

      {/* MODAL: CONFIRM POSITION REMOVAL */}
      <DeleteConfirmModal
        isOpen={!!deleteModalPosition}
        onClose={() => setDeleteModalPosition(null)}
        position={deleteModalPosition}
        onConfirm={handleConfirmDeletePosition}
      />

      {/* MODAL: BACKUP & RESTORE LEDGER JSON */}
      <LedgerBackupModal
        isOpen={isBackupModalOpen}
        onClose={() => setIsBackupModalOpen(false)}
        ledger={ledger}
        onRestoreLedger={(restored) => {
          onUpdateLedger(restored);
        }}
      />

      {/* MODAL: CUSTOMIZE CAPITAL & CASH BALANCE */}
      <CapitalCustomizationModal
        isOpen={isCapitalModalOpen}
        onClose={() => setIsCapitalModalOpen(false)}
        ledger={ledger}
        onUpdateLedger={(updated) => {
          onUpdateLedger(updated);
        }}
      />

      {/* MODAL: CONFIRM CLEAN SLATE RESET */}
      {isResetConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden p-6 space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto shadow-xs">
              <Trash2 className="w-6 h-6 text-rose-600" />
            </div>

            <div className="text-center space-y-2">
              <h3 className="text-base font-bold text-slate-950">
                Wipe Ledger &amp; Start Clean Slate?
              </h3>
              <p className="text-xs text-slate-500 leading-relaxed">
                This will delete all <strong>{ledger.holdings.length} recorded holdings</strong>, lots, and <strong>{ledger.closedPositions.length} closed transactions</strong> so you can start recording clean, actual transactions with zero false history.
              </p>
            </div>

            {/* Starting Cash Reserve Config */}
            <div className="space-y-2 pt-1">
              <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
                <span>Reset Available Cash To:</span>
                <span className="text-[11px] font-mono text-emerald-700 font-semibold">Pure SIP = ₹0</span>
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400 font-mono">
                  ₹
                </span>
                <input
                  type="number"
                  min="0"
                  step="500"
                  value={resetCashInput}
                  onChange={(e) => setResetCashInput(e.target.value)}
                  className="w-full pl-8 pr-4 py-2 rounded-xl border border-slate-300 font-mono text-sm font-bold text-slate-900 focus:outline-hidden focus:border-slate-900"
                />
              </div>

              {/* Quick Presets */}
              <div className="flex flex-wrap gap-1.5 pt-1">
                {[
                  { label: '₹0 (Pure SIP)', val: '0' },
                  { label: '₹25,000 (1M SIP)', val: '25000' },
                  { label: '₹50,000', val: '50000' },
                  { label: '₹1,00,000', val: '100000' },
                  { label: '₹10,00,000', val: '1000000' },
                ].map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => setResetCashInput(p.val)}
                    className="px-2 py-1 rounded-lg border border-slate-200 hover:bg-slate-100 text-[11px] font-mono font-medium text-slate-700 transition-colors cursor-pointer"
                  >
                    {p.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsResetConfirmOpen(false)}
                className="flex-1 px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetCash = Math.max(0, parseFloat(resetCashInput) || 0);
                  const clean = clearAllPortfolioLedgerTransactions(ledger, targetCash);
                  onUpdateLedger(clean);
                  setIsResetConfirmOpen(false);
                }}
                className="flex-1 px-4 py-2.5 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirm Wipe</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
