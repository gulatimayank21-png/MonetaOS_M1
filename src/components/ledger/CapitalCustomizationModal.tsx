import React, { useState } from 'react';
import {
  DollarSign,
  PlusCircle,
  MinusCircle,
  RotateCcw,
  Sparkles,
  X,
  Check,
  Shield,
  Briefcase,
  Layers,
  ArrowRight,
} from 'lucide-react';
import {
  PortfolioLedgerState,
  adjustCashReserve,
  depositCash,
  withdrawCash,
} from '../../utils/portfolioLedgerManager';

interface CapitalCustomizationModalProps {
  isOpen: boolean;
  onClose: () => void;
  ledger: PortfolioLedgerState;
  onUpdateLedger: (updated: PortfolioLedgerState) => void;
}

export const CapitalCustomizationModal: React.FC<CapitalCustomizationModalProps> = ({
  isOpen,
  onClose,
  ledger,
  onUpdateLedger,
}) => {
  const [activeTab, setActiveTab] = useState<'SET' | 'DEPOSIT' | 'WITHDRAW'>('SET');
  const [amountInput, setAmountInput] = useState<string>(String(ledger.availableCash));

  if (!isOpen) return null;

  const holdingsVal = ledger.holdings.reduce(
    (acc, h) => acc + h.quantity * (h.currentPrice || h.avgCostPrice),
    0
  );
  const holdingsCost = ledger.holdings.reduce(
    (acc, h) => acc + h.quantity * h.avgCostPrice,
    0
  );

  const numVal = Math.max(0, parseFloat(amountInput) || 0);

  // Compute preview values
  let previewCash = ledger.availableCash;
  if (activeTab === 'SET') {
    previewCash = numVal;
  } else if (activeTab === 'DEPOSIT') {
    previewCash = ledger.availableCash + numVal;
  } else if (activeTab === 'WITHDRAW') {
    previewCash = Math.max(0, ledger.availableCash - numVal);
  }

  const previewTotalValue = holdingsVal + previewCash;
  const previewNetInvested = holdingsCost + previewCash;

  const handleApply = (e: React.FormEvent) => {
    e.preventDefault();
    let updated: PortfolioLedgerState;

    if (activeTab === 'SET') {
      updated = adjustCashReserve(ledger, numVal);
    } else if (activeTab === 'DEPOSIT') {
      updated = depositCash(ledger, numVal);
    } else {
      updated = withdrawCash(ledger, numVal);
    }

    onUpdateLedger(updated);
    onClose();
  };

  const PRESETS = [
    { label: '₹0 (Pure SIP Base)', value: 0 },
    { label: '₹25,000 (1M SIP)', value: 25000 },
    { label: '₹50,000 (2M SIP)', value: 50000 },
    { label: '₹1,00,000', value: 100000 },
    { label: '₹5,00,000', value: 500000 },
    { label: '₹10,00,000', value: 1000000 },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/70 backdrop-blur-xs animate-in fade-in">
      <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl max-w-lg w-full overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-5 border-b border-slate-100 flex items-center justify-between bg-gradient-to-r from-slate-900 to-slate-950 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <DollarSign className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white tracking-tight">
                Customize Capital &amp; Cash Balance
              </h3>
              <p className="text-xs text-slate-300">
                Adjust starting base, deposit monthly SIP tranches, or reset cash
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-xl bg-slate-800 text-slate-400 hover:text-white flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleApply} className="p-6 space-y-5">
          {/* Current vs New Metric Snapshot */}
          <div className="grid grid-cols-2 gap-3 p-3.5 bg-slate-50 border border-slate-200/80 rounded-2xl">
            <div className="space-y-1">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider font-mono">
                Current Available Cash
              </span>
              <div className="text-lg font-black text-slate-900 font-mono">
                ₹{ledger.availableCash.toLocaleString('en-IN')}
              </div>
            </div>
            <div className="space-y-1 text-right">
              <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider font-mono">
                Holdings Capital
              </span>
              <div className="text-lg font-black text-slate-900 font-mono">
                ₹{Math.round(holdingsVal).toLocaleString('en-IN')}
              </div>
            </div>
          </div>

          {/* Action Tabs */}
          <div className="flex items-center gap-1.5 p-1 bg-slate-100 rounded-xl text-xs font-semibold">
            <button
              type="button"
              onClick={() => {
                setActiveTab('SET');
                setAmountInput(String(ledger.availableCash));
              }}
              className={`flex-1 py-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'SET'
                  ? 'bg-white text-slate-950 font-bold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <RotateCcw className="w-3.5 h-3.5 text-blue-600" />
              <span>Set Exact Cash</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('DEPOSIT');
                setAmountInput('25000');
              }}
              className={`flex-1 py-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'DEPOSIT'
                  ? 'bg-white text-slate-950 font-bold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5 text-emerald-600" />
              <span>+ Deposit SIP</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('WITHDRAW');
                setAmountInput('25000');
              }}
              className={`flex-1 py-2 rounded-lg transition-all cursor-pointer flex items-center justify-center gap-1.5 ${
                activeTab === 'WITHDRAW'
                  ? 'bg-white text-slate-950 font-bold shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <MinusCircle className="w-3.5 h-3.5 text-rose-600" />
              <span>- Withdraw</span>
            </button>
          </div>

          {/* Amount Input */}
          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 flex items-center justify-between">
              <span>
                {activeTab === 'SET' && 'New Available Cash Reserve (₹)'}
                {activeTab === 'DEPOSIT' && 'SIP Deposit Tranche Amount (₹)'}
                {activeTab === 'WITHDRAW' && 'Withdrawal Amount (₹)'}
              </span>
              <span className="text-[11px] font-mono text-slate-500 font-normal">
                {activeTab === 'SET' && 'Pure SIP Default = ₹0'}
                {activeTab === 'DEPOSIT' && 'Monthly Standard = ₹25,000'}
              </span>
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400 font-mono">
                ₹
              </span>
              <input
                type="number"
                min="0"
                step="500"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="0"
                className="w-full pl-8 pr-4 py-2.5 rounded-xl border border-slate-300 font-mono text-base font-bold text-slate-900 focus:outline-hidden focus:border-slate-900 focus:ring-2 focus:ring-slate-900/10"
              />
            </div>
          </div>

          {/* Quick Presets */}
          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider font-mono">
              Quick Tranche Presets
            </span>
            <div className="flex flex-wrap gap-2">
              {PRESETS.map((preset) => (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setAmountInput(String(preset.value))}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-xs font-semibold font-mono text-slate-700 transition-colors cursor-pointer"
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {/* Impact Preview Card */}
          <div className="p-3.5 bg-emerald-50/70 border border-emerald-200/80 rounded-2xl space-y-2">
            <span className="text-[11px] font-bold text-emerald-900 uppercase tracking-wider font-mono flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
              <span>Projected Portfolio Impact</span>
            </span>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <span className="text-slate-500">Updated Idle Cash:</span>
                <div className="font-bold font-mono text-emerald-800 text-sm">
                  ₹{previewCash.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="text-right">
                <span className="text-slate-500">New Portfolio Value:</span>
                <div className="font-bold font-mono text-slate-900 text-sm">
                  ₹{Math.round(previewTotalValue).toLocaleString('en-IN')}
                </div>
              </div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2.5 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 transition-colors shadow-xs cursor-pointer flex items-center gap-1.5"
            >
              <Check className="w-4 h-4 text-emerald-400" />
              <span>Save &amp; Update Capital</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
