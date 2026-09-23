import React, { useState, useMemo } from 'react';
import {
  Search,
  Filter,
  Download,
  ArrowUpDown,
  TrendingUp,
  TrendingDown,
  Layers,
  ArrowUpRight,
  ArrowDownRight,
  Shield,
  Clock,
  X,
} from 'lucide-react';
import {
  PortfolioLedgerState,
  TradebookTransaction,
  getAllTradebookTransactions,
  generateTradebookCsv,
} from '../../utils/portfolioLedgerManager';

interface TradebookHistoryViewProps {
  ledger: PortfolioLedgerState;
}

export const TradebookHistoryView: React.FC<TradebookHistoryViewProps> = ({ ledger }) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'BUY' | 'ADD LOT' | 'SELL'>('ALL');
  const [sortOrder, setSortOrder] = useState<'desc' | 'asc'>('desc');

  const allTransactions = useMemo(() => getAllTradebookTransactions(ledger), [ledger]);

  const filteredTransactions = useMemo(() => {
    let list = [...allTransactions];

    if (search.trim()) {
      const q = search.toLowerCase().trim();
      list = list.filter(
        (t) => t.ticker.toLowerCase().includes(q) || t.name.toLowerCase().includes(q) || (t.reason && t.reason.toLowerCase().includes(q))
      );
    }

    if (typeFilter !== 'ALL') {
      list = list.filter((t) => t.type === typeFilter);
    }

    if (sortOrder === 'asc') {
      list.reverse();
    }

    return list;
  }, [allTransactions, search, typeFilter, sortOrder]);

  const stats = useMemo(() => {
    let totalBuyCapital = 0;
    let totalSellProceeds = 0;
    let totalRealizedGains = 0;
    let buyCount = 0;
    let sellCount = 0;

    allTransactions.forEach((t) => {
      if (t.type === 'BUY' || t.type === 'ADD LOT') {
        totalBuyCapital += t.tradeValue;
        buyCount++;
      } else if (t.type === 'SELL' || t.type === 'TRIM') {
        totalSellProceeds += t.tradeValue;
        sellCount++;
        if (t.realizedPnL) {
          totalRealizedGains += t.realizedPnL;
        }
      }
    });

    return { totalBuyCapital, totalSellProceeds, totalRealizedGains, buyCount, sellCount };
  }, [allTransactions]);

  const handleDownloadTradebookCSV = () => {
    const csvData = generateTradebookCsv(ledger);
    const blob = new Blob([csvData], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `moneta_tradebook_transactions_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-4">
      {/* KPI Stats Bar for Tradebook */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-slate-50 rounded-xl border border-slate-200 p-3.5">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider font-mono">
            Total Purchase Inflows
          </span>
          <div className="text-lg font-bold font-mono text-slate-900 mt-1">
            ₹{Math.round(stats.totalBuyCapital).toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">{stats.buyCount} Buy &amp; Add Transactions</div>
        </div>

        <div className="bg-slate-50 rounded-xl border border-slate-200 p-3.5">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider font-mono">
            Total Realized Outflows
          </span>
          <div className="text-lg font-bold font-mono text-slate-900 mt-1">
            ₹{Math.round(stats.totalSellProceeds).toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">{stats.sellCount} Sell &amp; Trim Exits</div>
        </div>

        <div className="bg-purple-50/70 rounded-xl border border-purple-200/80 p-3.5">
          <span className="text-[11px] font-semibold text-purple-700 uppercase tracking-wider font-mono">
            Cumulative Realized P&amp;L
          </span>
          <div
            className={`text-lg font-bold font-mono mt-1 ${
              stats.totalRealizedGains >= 0 ? 'text-purple-900' : 'text-rose-700'
            }`}
          >
            {stats.totalRealizedGains >= 0 ? '+' : ''}₹
            {Math.round(stats.totalRealizedGains).toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-purple-600 mt-0.5">Strict FIFO Accounting Audit Trail</div>
        </div>
      </div>

      {/* Filter and Download Toolbar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          {/* Search box */}
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search ticker, stock name, or reason..."
              className="w-full pl-8 pr-7 py-1.5 text-xs rounded-xl border border-slate-200 bg-slate-50/50 focus:bg-white focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-400"
            />
            {search && (
              <button
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3 h-3" />
              </button>
            )}
          </div>

          {/* Type Filter Buttons */}
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-medium">
            <button
              onClick={() => setTypeFilter('ALL')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                typeFilter === 'ALL' ? 'bg-white text-slate-900 font-bold shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({allTransactions.length})
            </button>
            <button
              onClick={() => setTypeFilter('BUY')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                typeFilter === 'BUY' ? 'bg-emerald-100 text-emerald-900 font-bold shadow-xs' : 'text-slate-600 hover:text-emerald-700'
              }`}
            >
              Buys
            </button>
            <button
              onClick={() => setTypeFilter('ADD LOT')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                typeFilter === 'ADD LOT' ? 'bg-blue-100 text-blue-900 font-bold shadow-xs' : 'text-slate-600 hover:text-blue-700'
              }`}
            >
              Add Lots
            </button>
            <button
              onClick={() => setTypeFilter('SELL')}
              className={`px-2.5 py-1 rounded-lg transition-all cursor-pointer ${
                typeFilter === 'SELL' ? 'bg-rose-100 text-rose-900 font-bold shadow-xs' : 'text-slate-600 hover:text-rose-700'
              }`}
            >
              Sells
            </button>
          </div>
        </div>

        {/* Sort & Download CSV */}
        <div className="flex items-center gap-2 self-end sm:self-auto">
          <button
            onClick={() => setSortOrder((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors cursor-pointer"
            title="Toggle Date Ordering"
          >
            <Clock className="w-3.5 h-3.5 text-slate-500" />
            <span>{sortOrder === 'desc' ? 'Newest First' : 'Oldest First'}</span>
          </button>

          <button
            onClick={handleDownloadTradebookCSV}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition-colors shadow-xs cursor-pointer"
            title="Export all individual lots and closed transactions to CSV"
          >
            <Download className="w-3.5 h-3.5 text-emerald-400" />
            <span>Export Tradebook CSV</span>
          </button>
        </div>
      </div>

      {/* Transactions Table & Mobile Stacked Cards */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {/* Mobile Stacked Cards (Visible on Phones & Tablets < md) */}
        <div className="block md:hidden divide-y divide-slate-100 p-3 space-y-2.5">
          {filteredTransactions.length === 0 ? (
            <div className="py-8 text-center text-slate-400 font-sans text-xs">
              No tradebook transactions match the current filter.
            </div>
          ) : (
            filteredTransactions.map((t) => {
              const isBuy = t.type === 'BUY';
              const isAdd = t.type === 'ADD LOT';
              const isSell = t.type === 'SELL' || t.type === 'TRIM';
              const isGold = t.ticker === 'GOLDBEES' || t.assetClass === 'GOLDBEES';

              return (
                <div
                  key={t.id}
                  className="p-3.5 rounded-xl border border-slate-200 bg-white space-y-2 font-mono text-xs shadow-2xs"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-slate-950 font-sans text-sm">{t.ticker}</span>
                        {isBuy && (
                          <span className="px-2 py-0.5 rounded-sm bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            BUY
                          </span>
                        )}
                        {isAdd && (
                          <span className="px-2 py-0.5 rounded-sm bg-blue-100 text-blue-800 text-[10px] font-bold">
                            +ADD LOT
                          </span>
                        )}
                        {isSell && (
                          <span className="px-2 py-0.5 rounded-sm bg-rose-100 text-rose-800 text-[10px] font-bold">
                            SELL / EXIT
                          </span>
                        )}
                        {isGold && (
                          <span className="px-1 py-0.2 bg-amber-100 text-amber-900 text-[9px] rounded-xs font-sans">
                            SAFE HAVEN
                          </span>
                        )}
                      </div>
                      <div className="text-[10px] text-slate-400 font-sans truncate max-w-[190px]">{t.name}</div>
                    </div>

                    <div className="text-right text-slate-500 text-[11px] font-mono">
                      {t.date}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100 text-xs">
                    <div>
                      <span className="text-[10px] text-slate-400 font-sans uppercase">Qty &amp; Price</span>
                      <div className="font-bold text-slate-900">
                        {t.quantity} shares <span className="font-normal text-slate-500">@ ₹{t.price.toFixed(2)}</span>
                      </div>
                    </div>

                    <div className="text-right">
                      <span className="text-[10px] text-slate-400 font-sans uppercase">Trade Value</span>
                      <div className="font-bold text-slate-950">
                        ₹{Math.round(t.tradeValue).toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>

                  {t.realizedPnL !== undefined && (
                    <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-xs">
                      <span className="text-slate-500 text-[11px] font-sans">Realized P&amp;L:</span>
                      <div className="text-right">
                        <span className={`font-bold ${t.realizedPnL >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {t.realizedPnL >= 0 ? '+' : ''}₹{Math.round(t.realizedPnL).toLocaleString('en-IN')}
                        </span>
                        {t.realizedPnLPct !== undefined && (
                          <span className={`ml-1 text-[10px] ${t.realizedPnL >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                            ({t.realizedPnL >= 0 ? '+' : ''}{t.realizedPnLPct.toFixed(1)}%)
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px]">
                    <span className="text-slate-500 font-sans italic truncate max-w-[200px]">
                      {t.reason || (isBuy ? 'Initial Position Entry' : 'Manual Add')}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded-sm text-[10px] font-sans font-semibold shrink-0 ${
                        t.status === 'ACTIVE LOT'
                          ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                          : 'bg-purple-50 text-purple-700 border border-purple-200'
                      }`}
                    >
                      {t.status}
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table (Hidden on Mobile, Visible on md+) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs font-mono">
            <thead>
              <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-500 text-[11px] uppercase tracking-wider">
                <th className="py-2.5 px-3 font-semibold">Date</th>
                <th className="py-2.5 px-3 font-semibold">Type</th>
                <th className="py-2.5 px-3 font-semibold">Ticker &amp; Instrument</th>
                <th className="py-2.5 px-3 font-semibold text-right">Shares</th>
                <th className="py-2.5 px-3 font-semibold text-right">Price (₹)</th>
                <th className="py-2.5 px-3 font-semibold text-right">Trade Value (₹)</th>
                <th className="py-2.5 px-3 font-semibold text-right">Realized P&amp;L</th>
                <th className="py-2.5 px-3 font-semibold">Notes / Reason</th>
                <th className="py-2.5 px-3 font-semibold text-center">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400 font-sans">
                    No tradebook transactions match the current filter.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((t) => {
                  const isBuy = t.type === 'BUY';
                  const isAdd = t.type === 'ADD LOT';
                  const isSell = t.type === 'SELL' || t.type === 'TRIM';
                  const isGold = t.ticker === 'GOLDBEES' || t.assetClass === 'GOLDBEES';

                  return (
                    <tr key={t.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{t.date}</td>
                      <td className="py-2.5 px-3">
                        {isBuy && (
                          <span className="px-2 py-0.5 rounded-sm bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                            BUY
                          </span>
                        )}
                        {isAdd && (
                          <span className="px-2 py-0.5 rounded-sm bg-blue-100 text-blue-800 text-[10px] font-bold">
                            +ADD LOT
                          </span>
                        )}
                        {isSell && (
                          <span className="px-2 py-0.5 rounded-sm bg-rose-100 text-rose-800 text-[10px] font-bold">
                            SELL / EXIT
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-bold text-slate-900">{t.ticker}</span>
                          {isGold && (
                            <span className="px-1 py-0.2 bg-amber-100 text-amber-900 text-[9px] rounded-xs font-sans">
                              SAFE HAVEN
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 font-sans truncate max-w-[160px]">{t.name}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-bold text-slate-900">{t.quantity}</td>
                      <td className="py-2.5 px-3 text-right text-slate-700">₹{t.price.toFixed(2)}</td>
                      <td className="py-2.5 px-3 text-right font-semibold text-slate-900">
                        ₹{Math.round(t.tradeValue).toLocaleString('en-IN')}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        {t.realizedPnL !== undefined ? (
                          <div>
                            <span className={`font-bold ${t.realizedPnL >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {t.realizedPnL >= 0 ? '+' : ''}₹{Math.round(t.realizedPnL).toLocaleString('en-IN')}
                            </span>
                            {t.realizedPnLPct !== undefined && (
                              <span
                                className={`ml-1 text-[10px] ${
                                  t.realizedPnL >= 0 ? 'text-emerald-600' : 'text-rose-600'
                                }`}
                              >
                                ({t.realizedPnL >= 0 ? '+' : ''}
                                {t.realizedPnLPct.toFixed(1)}%)
                              </span>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-600 font-sans text-[11px]">
                        {t.reason || (isBuy ? 'Initial Position Entry' : 'Manual Add')}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <span
                          className={`px-1.5 py-0.5 rounded-sm text-[10px] font-sans font-semibold ${
                            t.status === 'ACTIVE LOT'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-purple-50 text-purple-700 border border-purple-200'
                          }`}
                        >
                          {t.status}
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
    </div>
  );
};
