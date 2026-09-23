import React from 'react';
import { Trash2, X, AlertTriangle } from 'lucide-react';
import { HoldingPosition } from '../../utils/portfolioLedgerManager';

interface DeleteConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  position: HoldingPosition | null;
  onConfirm: (position: HoldingPosition) => void;
}

export const DeleteConfirmModal: React.FC<DeleteConfirmModalProps> = ({
  isOpen,
  onClose,
  position,
  onConfirm,
}) => {
  if (!isOpen || !position) return null;

  const totalVal = position.quantity * (position.currentPrice || position.avgCostPrice);
  const isGold = position.assetClass === 'GOLDBEES' || position.ticker === 'GOLDBEES';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-md w-full overflow-hidden p-6 space-y-4">
        {/* Icon & Title */}
        <div className="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center mx-auto shadow-xs">
          <Trash2 className="w-6 h-6 text-rose-600" />
        </div>

        <div className="text-center space-y-2">
          <h3 className="text-base font-bold text-slate-950">
            Remove {position.ticker} from Holdings?
          </h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            Are you sure you want to remove <strong>{position.name || position.ticker}</strong> from your active ledger? This will delete the recorded position and its purchase lots without generating a realized P/L transaction.
          </p>
        </div>

        {/* Position snapshot preview */}
        <div className="p-3.5 bg-slate-50 rounded-xl border border-slate-200 font-mono text-xs space-y-1.5">
          <div className="flex justify-between text-slate-600">
            <span>Instrument:</span>
            <strong className="text-slate-900">{position.ticker} ({isGold ? 'Safe Haven ETF' : 'Equity'})</strong>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Shares / Lots:</span>
            <strong className="text-slate-900">{position.quantity} shares ({position.lots?.length || 1} lot{ (position.lots?.length || 1) > 1 ? 's' : ''})</strong>
          </div>
          <div className="flex justify-between text-slate-600">
            <span>Avg Buy Price:</span>
            <strong className="text-slate-900">₹{position.avgCostPrice.toFixed(2)}</strong>
          </div>
          <div className="flex justify-between text-slate-900 font-bold pt-1 border-t border-slate-200">
            <span>Current Valuation:</span>
            <span>₹{Math.round(totalVal).toLocaleString('en-IN')}</span>
          </div>
        </div>

        {/* Action buttons */}
        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => {
              onConfirm(position);
              onClose();
            }}
            className="flex-1 px-4 py-2.5 rounded-xl text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 transition-colors shadow-xs cursor-pointer flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Confirm Remove</span>
          </button>
        </div>
      </div>
    </div>
  );
};
