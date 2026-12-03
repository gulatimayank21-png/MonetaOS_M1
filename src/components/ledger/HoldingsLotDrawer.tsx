import React, { useState } from 'react';
import { PlusCircle, Layers, Edit2, Trash2, Check, X, Shield } from 'lucide-react';
import { HoldingPosition, HoldingLot } from '../../utils/portfolioLedgerManager';

interface HoldingsLotDrawerProps {
  position: HoldingPosition;
  onAddLot: (position: HoldingPosition) => void;
  onEditLot?: (
    positionId: string,
    lotId: string,
    updatedLot: { date?: string; quantity?: number; price?: number }
  ) => void;
  onDeleteLot?: (positionId: string, lotId: string) => void;
  onOpenEditModal?: (position: HoldingPosition) => void;
}

export const HoldingsLotDrawer: React.FC<HoldingsLotDrawerProps> = ({
  position,
  onAddLot,
  onEditLot,
  onDeleteLot,
  onOpenEditModal,
}) => {
  const lots = position.lots && position.lots.length > 0
    ? position.lots
    : [{ id: `lot_${position.id}`, date: position.entryDate, quantity: position.quantity, price: position.avgCostPrice }];

  const [editingLotId, setEditingLotId] = useState<string | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editQty, setEditQty] = useState('');
  const [editPrice, setEditPrice] = useState('');

  const [deleteLotTarget, setDeleteLotTarget] = useState<{ id: string; name: string } | null>(null);

  const startEditing = (lot: HoldingLot) => {
    setEditingLotId(lot.id);
    setEditDate(lot.date);
    setEditQty(String(lot.quantity));
    setEditPrice(String(lot.price));
  };

  const saveEditing = (lotId: string) => {
    const q = parseInt(editQty, 10);
    const p = parseFloat(editPrice);
    if (!isNaN(q) && q > 0 && !isNaN(p) && p > 0 && onEditLot) {
      onEditLot(position.id, lotId, {
        date: editDate || undefined,
        quantity: q,
        price: p,
      });
    }
    setEditingLotId(null);
  };

  const cancelEditing = () => {
    setEditingLotId(null);
  };

  const totalCostBasis = lots.reduce((acc, l) => acc + l.quantity * l.price, 0);
  const totalQty = lots.reduce((acc, l) => acc + l.quantity, 0);
  const blendedAvg = totalQty > 0 ? totalCostBasis / totalQty : position.avgCostPrice;
  const currentTotalVal = totalQty * position.currentPrice;
  const totalUnrealizedPnL = currentTotalVal - totalCostBasis;
  const totalPnLPct = totalCostBasis > 0 ? (totalUnrealizedPnL / totalCostBasis) * 100 : 0;

  return (
    <div className="bg-slate-50/90 p-4 rounded-xl border border-slate-200 shadow-inner space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-slate-200">
        <div className="flex items-center gap-2">
          <div className="w-5 h-5 rounded-md bg-slate-900 text-emerald-400 flex items-center justify-center">
            <Layers className="w-3 h-3" />
          </div>
          <span className="text-xs font-bold text-slate-900 font-mono">
            Transaction Lots &amp; Cost Basis Breakdown for {position.ticker}
          </span>
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 font-mono font-semibold">
            {lots.length} Lot{lots.length > 1 ? 's' : ''}
          </span>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          {onOpenEditModal && (
            <button
              onClick={() => onOpenEditModal(position)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer border border-slate-300"
              title="Edit all lots in position modal"
            >
              <Edit2 className="w-3.5 h-3.5 text-slate-600" />
              <span>Edit All Lots</span>
            </button>
          )}
          <button
            onClick={() => onAddLot(position)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer shadow-xs"
          >
            <PlusCircle className="w-3.5 h-3.5" />
            <span>Add Purchase Lot</span>
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs font-mono">
          <thead>
            <tr className="text-[10px] uppercase text-slate-500 border-b border-slate-200 bg-slate-100/70">
              <th className="py-2 px-3">Lot Order</th>
              <th className="py-2 px-3">Date Bought</th>
              <th className="py-2 px-3 text-right">Shares</th>
              <th className="py-2 px-3 text-right">Buy Fill Price (₹)</th>
              <th className="py-2 px-3 text-right">Lot Capital (₹)</th>
              <th className="py-2 px-3 text-right">Last Close (₹)</th>
              <th className="py-2 px-3 text-right">Current Value (₹)</th>
              <th className="py-2 px-3 text-right">Lot Unrealized P&amp;L</th>
              <th className="py-2 px-3 text-center">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80 bg-white">
            {lots.map((lot, idx) => {
              const isEditing = editingLotId === lot.id;
              const lotCost = (isEditing ? (parseInt(editQty, 10) || 0) * (parseFloat(editPrice) || 0) : lot.quantity * lot.price);
              const lotVal = (isEditing ? (parseInt(editQty, 10) || 0) : lot.quantity) * position.currentPrice;
              const lotPnL = lotVal - lotCost;
              const lotPnLPct = lotCost > 0 ? (lotPnL / lotCost) * 100 : 0;
              const isWin = lotPnL >= 0;

              return (
                <tr key={lot.id || idx} className="hover:bg-slate-50/80">
                  <td className="py-2 px-3 font-semibold text-slate-600">
                    <span className="px-1.5 py-0.5 rounded-sm bg-slate-100 border border-slate-200 text-[10px]">
                      Lot #{idx + 1}
                    </span>
                  </td>

                  {/* Date Bought */}
                  <td className="py-2 px-3 text-slate-800">
                    {isEditing ? (
                      <input
                        type="date"
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                        className="px-1.5 py-0.5 text-xs font-mono border border-emerald-500 rounded bg-white focus:outline-hidden"
                      />
                    ) : (
                      <span>{lot.date}</span>
                    )}
                  </td>

                  {/* Shares / Qty */}
                  <td className="py-2 px-3 text-right font-bold text-slate-950">
                    {isEditing ? (
                      <input
                        type="number"
                        min="1"
                        value={editQty}
                        onChange={(e) => setEditQty(e.target.value)}
                        className="w-16 px-1.5 py-0.5 text-xs font-mono font-bold text-right border border-emerald-500 rounded bg-white focus:outline-hidden"
                      />
                    ) : (
                      <span>{lot.quantity}</span>
                    )}
                  </td>

                  {/* Buy Fill Price */}
                  <td className="py-2 px-3 text-right text-slate-700">
                    {isEditing ? (
                      <input
                        type="number"
                        step="0.05"
                        min="0.01"
                        value={editPrice}
                        onChange={(e) => setEditPrice(e.target.value)}
                        className="w-20 px-1.5 py-0.5 text-xs font-mono font-bold text-right border border-emerald-500 rounded bg-white focus:outline-hidden"
                      />
                    ) : (
                      <span className="font-bold text-emerald-800">₹{lot.price.toFixed(2)}</span>
                    )}
                  </td>

                  {/* Lot Capital */}
                  <td className="py-2 px-3 text-right text-slate-600">
                    ₹{Math.round(lotCost).toLocaleString('en-IN')}
                  </td>

                  {/* CMP */}
                  <td className="py-2 px-3 text-right text-slate-700">₹{position.currentPrice.toFixed(2)}</td>

                  {/* Current Value */}
                  <td className="py-2 px-3 text-right font-bold text-slate-950">
                    ₹{Math.round(lotVal).toLocaleString('en-IN')}
                  </td>

                  {/* Lot Unrealized P&L */}
                  <td className={`py-2 px-3 text-right font-bold ${isWin ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {isWin ? '+' : ''}₹{Math.round(lotPnL).toLocaleString('en-IN')} ({isWin ? '+' : ''}
                    {lotPnLPct.toFixed(1)}%)
                  </td>

                  {/* Actions Column */}
                  <td className="py-2 px-3 text-center">
                    <div className="flex items-center justify-center gap-1">
                      {isEditing ? (
                        <>
                          <button
                            onClick={() => saveEditing(lot.id)}
                            className="p-1 rounded text-emerald-600 hover:text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                            title="Save changes to this lot"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={cancelEditing}
                            className="p-1 rounded text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                            title="Cancel editing"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            onClick={() => startEditing(lot)}
                            className="p-1 rounded text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="Edit this purchase lot fill price and shares"
                          >
                            <Edit2 className="w-3 h-3" />
                          </button>
                          {onDeleteLot && (
                            <button
                              onClick={() => setDeleteLotTarget({ id: lot.id, name: `Lot #${idx + 1} (${lot.quantity} @ ₹${lot.price.toFixed(2)})` })}
                              className="p-1 rounded text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title="Delete this purchase lot"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="bg-slate-100/90 font-bold border-t border-slate-300 text-slate-900">
              <td colSpan={2} className="py-2 px-3 text-slate-700">
                Blended Summary ({totalQty} total shares)
              </td>
              <td className="py-2 px-3 text-right">{totalQty}</td>
              <td className="py-2 px-3 text-right text-emerald-800">₹{blendedAvg.toFixed(2)} (avg)</td>
              <td className="py-2 px-3 text-right">₹{Math.round(totalCostBasis).toLocaleString('en-IN')}</td>
              <td className="py-2 px-3 text-right text-slate-700">₹{position.currentPrice.toFixed(2)}</td>
              <td className="py-2 px-3 text-right">₹{Math.round(currentTotalVal).toLocaleString('en-IN')}</td>
              <td className={`py-2 px-3 text-right ${totalUnrealizedPnL >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {totalUnrealizedPnL >= 0 ? '+' : ''}₹{Math.round(totalUnrealizedPnL).toLocaleString('en-IN')} ({totalUnrealizedPnL >= 0 ? '+' : ''}
                {totalPnLPct.toFixed(1)}%)
              </td>
              <td className="py-2 px-3 text-center" />
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Delete Lot Confirmation Modal */}
      {deleteLotTarget && onDeleteLot && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl max-w-sm w-full p-5 space-y-3">
            <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto shadow-xs">
              <Trash2 className="w-5 h-5 text-rose-600" />
            </div>
            <div className="text-center space-y-1">
              <h4 className="font-bold text-slate-900 text-sm">Delete Purchase Lot?</h4>
              <p className="text-xs text-slate-500">
                Remove {deleteLotTarget.name} from {position.ticker}? Remaining lots will be automatically re-blended.
              </p>
            </div>
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeleteLotTarget(null)}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  onDeleteLot(position.id, deleteLotTarget.id);
                  setDeleteLotTarget(null);
                }}
                className="flex-1 px-3 py-2 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1"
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
