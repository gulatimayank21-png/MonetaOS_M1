import React, { useState, useEffect } from 'react';
import { X, Edit3, Trash2, Plus, Calendar, DollarSign, Layers, Shield, Check } from 'lucide-react';
import { HoldingPosition, HoldingLot } from '../../utils/portfolioLedgerManager';

interface EditPositionModalProps {
  isOpen: boolean;
  onClose: () => void;
  position: HoldingPosition | null;
  onSave: (
    positionId: string,
    updates: {
      ticker?: string;
      name?: string;
      entryDate?: string;
      quantity?: number;
      avgCostPrice?: number;
      sector?: string;
      lots?: HoldingLot[];
    }
  ) => void;
  onDelete?: (position: HoldingPosition) => void;
}

export const EditPositionModal: React.FC<EditPositionModalProps> = ({
  isOpen,
  onClose,
  position,
  onSave,
  onDelete,
}) => {
  if (!isOpen || !position) return null;

  const [name, setName] = useState(position.name || '');
  const [sector, setSector] = useState(position.sector || '');
  const [lots, setLots] = useState<HoldingLot[]>(() => {
    if (position.lots && position.lots.length > 0) {
      return position.lots.map((l) => ({ ...l }));
    }
    return [
      {
        id: `lot_${position.id}`,
        date: position.entryDate,
        quantity: position.quantity,
        price: position.avgCostPrice,
      },
    ];
  });

  // Reset state when position changes
  useEffect(() => {
    setName(position.name || '');
    setSector(position.sector || '');
    if (position.lots && position.lots.length > 0) {
      setLots(position.lots.map((l) => ({ ...l })));
    } else {
      setLots([
        {
          id: `lot_${position.id}`,
          date: position.entryDate,
          quantity: position.quantity,
          price: position.avgCostPrice,
        },
      ]);
    }
  }, [position]);

  const totalQuantity = lots.reduce((sum, l) => sum + (Number(l.quantity) || 0), 0);
  const totalCost = lots.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.price) || 0), 0);
  const avgPrice = totalQuantity > 0 ? totalCost / totalQuantity : 0;
  const currentValue = totalQuantity * position.currentPrice;
  const unrealizedPnL = currentValue - totalCost;
  const unrealizedPnLPct = totalCost > 0 ? (unrealizedPnL / totalCost) * 100 : 0;
  const isGain = unrealizedPnL >= 0;

  const handleLotChange = (index: number, field: keyof HoldingLot, value: any) => {
    setLots((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        [field]: value,
      };
      return next;
    });
  };

  const handleAddLot = () => {
    setLots((prev) => [
      ...prev,
      {
        id: `lot_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`,
        date: new Date().toISOString().split('T')[0],
        quantity: 10,
        price: position.currentPrice || 100,
      },
    ]);
  };

  const handleDeleteLot = (index: number) => {
    if (lots.length <= 1) {
      return; // Keep at least one lot
    }
    setLots((prev) => prev.filter((_, i) => i !== index));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (totalQuantity <= 0) return;

    // Filter valid lots
    const validLots = lots.map((l) => ({
      ...l,
      quantity: Math.max(1, parseInt(String(l.quantity), 10) || 1),
      price: Math.max(0.01, parseFloat(String(l.price)) || 0.01),
      date: l.date || new Date().toISOString().split('T')[0],
    }));

    const sortedDates = validLots.map((l) => l.date).sort();
    const earliestDate = sortedDates[0] || position.entryDate;

    onSave(position.id, {
      name,
      sector,
      entryDate: earliestDate,
      quantity: totalQuantity,
      avgCostPrice: Number(avgPrice.toFixed(2)),
      lots: validLots,
    });
    onClose();
  };

  const isGold = position.assetClass === 'GOLDBEES' || position.ticker === 'GOLDBEES';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-xl w-full overflow-hidden my-8">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs ${
                isGold
                  ? 'bg-amber-100 text-amber-900 border border-amber-300'
                  : 'bg-slate-900 text-white'
              }`}
            >
              {isGold ? <Shield className="w-4 h-4" /> : position.ticker.substring(0, 2)}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-slate-950 text-base font-mono">{position.ticker}</h3>
                <span className="px-2 py-0.5 rounded-sm bg-slate-200 text-slate-700 text-[10px] font-mono font-semibold">
                  {lots.length} Transaction Lot{lots.length > 1 ? 's' : ''}
                </span>
              </div>
              <p className="text-xs text-slate-500">Edit transaction fill prices, shares, and lot dates</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-slate-600 p-1.5 rounded-lg hover:bg-slate-100 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-5">
          {/* Stock Info (Name & Sector) */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Company / Asset Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sector / Category</label>
              <input
                type="text"
                value={sector}
                onChange={(e) => setSector(e.target.value)}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900"
              />
            </div>
          </div>

          {/* Individual Purchase Lots Section */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-blue-600" />
                <span>Transaction Purchase Lots &amp; Fill Prices</span>
              </label>
              <button
                type="button"
                onClick={handleAddLot}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-blue-50 text-blue-700 hover:bg-blue-100 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Lot</span>
              </button>
            </div>

            <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
              {lots.map((lot, idx) => {
                const lotCapital = (Number(lot.quantity) || 0) * (Number(lot.price) || 0);

                return (
                  <div
                    key={lot.id || idx}
                    className="p-3 bg-slate-50 rounded-xl border border-slate-200 space-y-2 relative group"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-mono font-bold text-slate-700">
                        Lot #{idx + 1}
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-slate-500 text-[11px]">
                          Capital: ₹{Math.round(lotCapital).toLocaleString('en-IN')}
                        </span>
                        {lots.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleDeleteLot(idx)}
                            className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Remove this lot"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {/* Date */}
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                          Date Bought
                        </label>
                        <input
                          type="date"
                          value={lot.date}
                          onChange={(e) => handleLotChange(idx, 'date', e.target.value)}
                          required
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-slate-300 bg-white focus:outline-hidden focus:ring-1 focus:ring-slate-900"
                        />
                      </div>

                      {/* Shares */}
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                          Shares / Qty
                        </label>
                        <input
                          type="number"
                          min="1"
                          value={lot.quantity}
                          onChange={(e) => handleLotChange(idx, 'quantity', parseInt(e.target.value, 10) || '')}
                          required
                          className="w-full px-2.5 py-1.5 text-xs font-mono font-bold text-right rounded-lg border border-slate-300 bg-white focus:outline-hidden focus:ring-1 focus:ring-slate-900"
                        />
                      </div>

                      {/* Buy Fill Price */}
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-500 mb-0.5">
                          Buy Fill Price (₹)
                        </label>
                        <input
                          type="number"
                          step="0.05"
                          min="0.01"
                          value={lot.price}
                          onChange={(e) => handleLotChange(idx, 'price', parseFloat(e.target.value) || '')}
                          required
                          className="w-full px-2.5 py-1.5 text-xs font-mono font-bold text-right rounded-lg border border-emerald-500 bg-white focus:outline-hidden focus:ring-1 focus:ring-emerald-600"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Recalculation Summary */}
          <div className="p-4 rounded-xl bg-slate-900 text-white space-y-2 font-mono text-xs">
            <div className="flex items-center justify-between text-slate-300">
              <span>Total Shares:</span>
              <strong className="text-white font-bold">{totalQuantity}</strong>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>Blended Avg Buy Price:</span>
              <strong className="text-emerald-400 font-bold">₹{avgPrice.toFixed(2)}</strong>
            </div>
            <div className="flex items-center justify-between text-slate-300">
              <span>Total Capital Deployed:</span>
              <strong className="text-white">₹{Math.round(totalCost).toLocaleString('en-IN')}</strong>
            </div>
            <div className="flex items-center justify-between text-slate-300 pt-2 border-t border-slate-800">
              <span>Current Market Value (@ ₹{position.currentPrice.toFixed(2)}):</span>
              <strong className="text-white">₹{Math.round(currentValue).toLocaleString('en-IN')}</strong>
            </div>
            <div className="flex items-center justify-between pt-1">
              <span>Unrealized P&amp;L:</span>
              <span className={`font-bold ${isGain ? 'text-emerald-400' : 'text-rose-400'}`}>
                {isGain ? '+' : ''}₹{Math.round(unrealizedPnL).toLocaleString('en-IN')} ({isGain ? '+' : ''}
                {unrealizedPnLPct.toFixed(1)}%)
              </span>
            </div>
          </div>

          {/* Modal Actions */}
          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
            {onDelete ? (
              <button
                type="button"
                onClick={() => {
                  onDelete(position);
                  onClose();
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-rose-600 hover:bg-rose-50 hover:text-rose-700 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Position</span>
              </button>
            ) : (
              <div />
            )}

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition-colors shadow-xs cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 text-emerald-400" />
                <span>Save Changes</span>
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
