import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Sparkles,
  ShieldCheck,
  Flame,
  Compass,
  Target,
  Coins,
  Repeat,
  Layers,
  Scale,
  ShieldAlert,
  Calendar,
  CheckCircle2,
  TrendingUp,
  Info,
} from 'lucide-react';

interface SummaryComparisonGuideProps {
  defaultOpen?: boolean;
  className?: string;
}

export const SummaryComparisonGuide: React.FC<SummaryComparisonGuideProps> = ({
  defaultOpen = false,
  className = '',
}) => {
  const [isOpen, setIsOpen] = useState(defaultOpen);

  return (
    <div className={`bg-white text-slate-900 rounded-2xl shadow-xs border border-slate-200/90 p-4 transition-all ${className}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2 rounded-xl bg-indigo-50 text-indigo-700 border border-indigo-100 shrink-0">
            <Sparkles className="w-4 h-4 text-emerald-600" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 flex items-center gap-2">
              Strategy Rules &amp; Matrix
              <span className="text-[11px] font-semibold text-indigo-800 bg-indigo-50 border border-indigo-200/70 px-2 py-0.5 rounded-full">
                Quant Alpha Blueprint
              </span>
            </h2>
            <p className="text-xs text-slate-500 font-medium">
              Multi-timeframe momentum, Pure SIP rules, sizing mechanics, and macro circuit breakers
            </p>
          </div>
        </div>

        <button
          id="btn-toggle-guide"
          onClick={() => setIsOpen(!isOpen)}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-slate-100 border border-slate-200 transition-colors shadow-2xs cursor-pointer"
        >
          <span>{isOpen ? 'Hide Rules' : 'Strategy Rules & Matrix'}</span>
          {isOpen ? <ChevronUp className="w-3.5 h-3.5 text-slate-500" /> : <ChevronDown className="w-3.5 h-3.5 text-slate-500" />}
        </button>
      </div>

      {isOpen && (
        <div className="mt-4 pt-4 border-t border-slate-100 space-y-5">
          {/* SECTION 1: Summary Matrix Table */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-indigo-600" />
                1. Multi-Timeframe Overlapping Momentum Matrix
              </h3>
              <span className="text-[10px] font-mono text-slate-500">Universe: NIFTY 500</span>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-2xs">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50/80">
                  <tr className="border-b border-slate-200 text-slate-500 font-semibold uppercase tracking-wider text-[10px]">
                    <th className="py-2.5 px-3">Timeframe</th>
                    <th className="py-2.5 px-3">Quant Phenomenon</th>
                    <th className="py-2.5 px-3">What It Solves / Captures</th>
                    <th className="py-2.5 px-3 text-right">Lookback</th>
                    <th className="py-2.5 px-3 text-right">Threshold</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-slate-700 bg-white">
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-emerald-700 flex items-center gap-1.5">
                      <Compass className="w-3.5 h-3.5 text-emerald-600" /> 1 Year (1Y)
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">Structural Macro Trend</td>
                    <td className="py-2.5 px-3 text-slate-600">
                      Identifies companies systematically winning over the broader economic and sector cycle.
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-500">~252 Days</td>
                    <td className="py-2.5 px-3 text-right font-mono font-medium text-emerald-700">Top 25%</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-indigo-700 flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-indigo-600" /> 3 Months (3M)
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">Institutional Accumulation</td>
                    <td className="py-2.5 px-3 text-slate-600">
                      Filters for institutional smart money and mutual fund accumulation blocks.
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-500">~63 Days</td>
                    <td className="py-2.5 px-3 text-right font-mono font-medium text-indigo-700">Top 25%</td>
                  </tr>
                  <tr>
                    <td className="py-2.5 px-3 font-semibold text-amber-700 flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-amber-600" /> 1 Month (1M)
                    </td>
                    <td className="py-2.5 px-3 font-medium text-slate-900">Breakout Heat &amp; Demand</td>
                    <td className="py-2.5 px-3 text-slate-600">
                      Captures immediate supply-demand imbalance and explosive momentum acceleration.
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-500">~21 Days</td>
                    <td className="py-2.5 px-3 text-right font-mono font-medium text-amber-700">Top 25%</td>
                  </tr>
                  <tr className="bg-emerald-50/60 font-semibold border-t border-emerald-200/80">
                    <td className="py-2.5 px-3 text-emerald-900 flex items-center gap-1.5">
                      <Target className="w-3.5 h-3.5 text-emerald-700" /> 1M ∩ 3M ∩ 1Y Overlap
                    </td>
                    <td className="py-2.5 px-3 text-emerald-950">The Alpha Sweet Spot</td>
                    <td className="py-2.5 px-3 text-emerald-800">
                      Eliminates short pump-and-dumps and exhausted legacy winners. Highest probability of sustained outperformance.
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-emerald-900 font-bold">Triple Horizon</td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-900">Top 25% All 3</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          {/* SECTION 2: Complete Canonical Strategy Specification Grid */}
          <div>
            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-2.5 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              2. Strategy Parameters &amp; Execution Blueprint
            </h3>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {/* Card 1: Pure SIP Mechanics */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-slate-300 transition-colors">
                <div className="flex items-center gap-2 mb-2">
                  <div className="p-1.5 rounded-lg bg-emerald-100 text-emerald-800">
                    <Coins className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Pure SIP Ingestion</h4>
                    <span className="text-[10px] text-emerald-700 font-semibold">Monthly Systematic Compounding</span>
                  </div>
                </div>
                <ul className="text-[11px] space-y-1.5 text-slate-600 pt-1">
                  <li className="flex justify-between border-b border-slate-200/60 pb-1">
                    <span className="text-slate-500">Monthly Inflow:</span>
                    <strong className="font-mono text-slate-900 font-semibold">₹25,000 / month</strong>
                  </li>
                  <li className="flex justify-between border-b border-slate-200/60 pb-1">
                    <span className="text-slate-500">Ingestion Day:</span>
                    <strong className="font-mono text-slate-900 font-semibold">1st of every month</strong>
                  </li>
                  <li className="flex justify-between">
                    <span className="text-slate-500">Annual Step-Up:</span>
                    <strong className="font-mono text-emerald-700 font-semibold">+10% annual increase</strong>
                  </li>
                </ul>
              </div>

              {/* Card 2: Slots, Sizing & Cap */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-slate-300 transition-colors">
                <div className="flex items-center gap-2 mb-2">
                  <div className="p-1.5 rounded-lg bg-indigo-100 text-indigo-800">
                    <Scale className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Portfolio Slots &amp; Sizing</h4>
                    <span className="text-[10px] text-indigo-700 font-semibold">Rank-Decay Allocation</span>
                  </div>
                </div>
                <ul className="text-[11px] space-y-1.5 text-slate-600 pt-1">
                  <li className="flex justify-between border-b border-slate-200/60 pb-1">
                    <span className="text-slate-500">Target Slots:</span>
                    <strong className="font-mono text-slate-900 font-semibold">10 Leaders</strong>
                  </li>
                  <li className="flex justify-between border-b border-slate-200/60 pb-1">
                    <span className="text-slate-500">Max Single-Stock Cap:</span>
                    <strong className="font-mono text-slate-900 font-semibold">25% Max Cap</strong>
                  </li>
                  <li className="flex justify-between">
                    <span className="text-slate-500">Weight Strategy:</span>
                    <strong className="font-mono text-indigo-700 font-semibold text-[10px]">Rank Decay (1/Rank^0.65)</strong>
                  </li>
                </ul>
              </div>

              {/* Card 3: Retention Buffer & 52W Proximity */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-slate-300 transition-colors">
                <div className="flex items-center gap-2 mb-2">
                  <div className="p-1.5 rounded-lg bg-blue-100 text-blue-800">
                    <Repeat className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Buffer &amp; 52W Proximity</h4>
                    <span className="text-[10px] text-blue-700 font-semibold">Hysteresis Churn Filter</span>
                  </div>
                </div>
                <ul className="text-[11px] space-y-1.5 text-slate-600 pt-1">
                  <li className="flex justify-between border-b border-slate-200/60 pb-1">
                    <span className="text-slate-500">Retention Buffer:</span>
                    <strong className="font-mono text-slate-900 font-semibold">Top 35 Rank</strong>
                  </li>
                  <li className="flex justify-between border-b border-slate-200/60 pb-1">
                    <span className="text-slate-500">52W Proximity:</span>
                    <strong className="font-mono text-slate-900 font-semibold">&le; 15% from 52W High</strong>
                  </li>
                  <li className="flex justify-between">
                    <span className="text-slate-500">Buffer Rationale:</span>
                    <span className="text-[10px] text-slate-600 font-medium">Prevents churn &amp; friction</span>
                  </li>
                </ul>
              </div>

              {/* Card 4: Stop Loss & Profit Target */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-slate-300 transition-colors">
                <div className="flex items-center gap-2 mb-2">
                  <div className="p-1.5 rounded-lg bg-teal-100 text-teal-800">
                    <TrendingUp className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Exits &amp; Profit Capture</h4>
                    <span className="text-[10px] text-teal-700 font-semibold">Unconstrained Super-Trends</span>
                  </div>
                </div>
                <ul className="text-[11px] space-y-1.5 text-slate-600 pt-1">
                  <li className="flex justify-between border-b border-slate-200/60 pb-1">
                    <span className="text-slate-500">Stop Loss:</span>
                    <strong className="font-mono text-slate-900 font-semibold">No Stop Loss (0%)</strong>
                  </li>
                  <li className="flex justify-between border-b border-slate-200/60 pb-1">
                    <span className="text-slate-500">Profit Target:</span>
                    <strong className="font-mono text-emerald-700 font-semibold">Let Run (Uncapped)</strong>
                  </li>
                  <li className="flex justify-between">
                    <span className="text-slate-500">Exit Driver:</span>
                    <span className="text-[10px] text-slate-600 font-medium">Slipping &gt; Rank 35 or Breaker</span>
                  </li>
                </ul>
              </div>

              {/* Card 5: Rebalance Schedule */}
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 hover:border-slate-300 transition-colors">
                <div className="flex items-center gap-2 mb-2">
                  <div className="p-1.5 rounded-lg bg-purple-100 text-purple-800">
                    <Calendar className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-slate-900">Rebalancing Schedule</h4>
                    <span className="text-[10px] text-purple-700 font-semibold">Weekly Execution</span>
                  </div>
                </div>
                <ul className="text-[11px] space-y-1.5 text-slate-600 pt-1">
                  <li className="flex justify-between border-b border-slate-200/60 pb-1">
                    <span className="text-slate-500">Cadence:</span>
                    <strong className="font-mono text-purple-700 font-semibold">Every Week — Wednesday</strong>
                  </li>
                  <li className="flex justify-between border-b border-slate-200/60 pb-1">
                    <span className="text-slate-500">Execution Day:</span>
                    <strong className="font-mono text-slate-900 font-semibold">Wednesday Close / Next Open</strong>
                  </li>
                  <li className="flex justify-between">
                    <span className="text-slate-500">Why Wednesday:</span>
                    <span className="text-[10px] text-slate-600 font-medium">Avoids Mon/Fri volatility</span>
                  </li>
                </ul>
              </div>

              {/* Card 6: Idle Cash & Defensive Deployment */}
              <div className="p-3.5 rounded-xl bg-amber-50/60 border border-amber-200/80 hover:border-amber-300 transition-colors">
                <div className="flex items-center gap-2 mb-2">
                  <div className="p-1.5 rounded-lg bg-amber-100 text-amber-800">
                    <Coins className="w-4 h-4 text-amber-700" />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-amber-950">Defensive Deployment</h4>
                    <span className="text-[10px] text-amber-800 font-semibold">Yield While in Cash</span>
                  </div>
                </div>
                <ul className="text-[11px] space-y-1.5 text-slate-700 pt-1">
                  <li className="flex justify-between border-b border-amber-200/60 pb-1">
                    <span className="text-slate-600">Defensive Vehicle:</span>
                    <strong className="font-mono text-amber-950 font-bold">GOLDBEES (Gold ETF)</strong>
                  </li>
                  <li className="flex justify-between border-b border-amber-200/60 pb-1">
                    <span className="text-slate-600">Deployment Trigger:</span>
                    <strong className="font-mono text-slate-900 font-semibold">Breakers Active / Unused SIP</strong>
                  </li>
                  <li className="flex justify-between">
                    <span className="text-slate-600">Defensive Yield:</span>
                    <span className="text-[10px] text-amber-900 font-semibold">Gold NAV Growth (~12% p.a.)</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          {/* SECTION 3: Macro Circuit Breakers (Capital Protection Shield) */}
          <div className="p-4 rounded-xl bg-rose-50/40 border border-rose-200/80">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-rose-600" />
                <h3 className="text-xs font-bold text-rose-950 uppercase tracking-wider">
                  3. Triple-Gate Macro Circuit Breakers (OR Logic)
                </h3>
              </div>
              <span className="text-[10px] font-semibold text-rose-800 bg-rose-100/70 border border-rose-300/60 px-2 py-0.5 rounded-full">
                100% Cash / GOLDBEES Rotation on Trigger
              </span>
            </div>
            <p className="text-[11px] text-slate-600 mb-3">
              If <strong>ANY</strong> of these 3 conditions are breached, the entire portfolio exits all equity positions into <strong>GOLDBEES</strong> to preserve capital during systemic market drawdowns:
            </p>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              <div className="p-2.5 rounded-lg bg-white border border-rose-200/90 shadow-2xs">
                <div className="text-[11px] font-bold text-slate-900 mb-0.5 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                  1. Benchmark Trend Breakdown
                </div>
                <div className="text-xs font-mono font-bold text-rose-700 mb-1">
                  NIFTY 500 &lt; 200 SMA
                </div>
                <p className="text-[10px] text-slate-500 leading-tight">
                  Exits equity regime when broader NIFTY 500 index closes below its 200-day simple moving average.
                </p>
              </div>

              <div className="p-2.5 rounded-lg bg-white border border-rose-200/90 shadow-2xs">
                <div className="text-[11px] font-bold text-slate-900 mb-0.5 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                  2. Volatility / Fear Spike
                </div>
                <div className="text-xs font-mono font-bold text-rose-700 mb-1">
                  India VIX &gt; 30
                </div>
                <p className="text-[10px] text-slate-500 leading-tight">
                  Shields capital from severe market panic, liquidity shocks, and extreme intraday volatility spikes.
                </p>
              </div>

              <div className="p-2.5 rounded-lg bg-white border border-rose-200/90 shadow-2xs">
                <div className="text-[11px] font-bold text-slate-900 mb-0.5 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-rose-500"></span>
                  3. Market Breadth Health
                </div>
                <div className="text-xs font-mono font-bold text-rose-700 mb-1">
                  Exit &lt; 40% | Re-Entry &ge; 40%
                </div>
                <p className="text-[10px] text-slate-500 leading-tight">
                  Exits when fewer than 40% of NIFTY 500 stocks trade above their 50 EMA. Re-enters equities once breadth recovers to &ge; 40%.
                </p>
              </div>
            </div>
          </div>

          {/* SECTION 4: Quant Pricing Standard Clarity Banner */}
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start gap-2.5 text-[11px] text-slate-600">
            <Info className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5" />
            <div className="leading-relaxed">
              <strong className="text-slate-900">Quant Calculation &amp; Execution Standard:</strong> All timeframe momentum returns (1M, 3M, 1Y), percentile rankings, 52-Week High distance, and circuit breaker metrics are computed strictly against the <strong className="text-slate-900">Last Completed Trading Session EOD Close</strong>. This eliminates intraday tick noise from triggering false execution signals. The live <strong className="text-slate-900">CMP (15m Delay)</strong> stream provides real-time monitoring and indicative portfolio valuation.
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

