import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Search,
  Shield,
  Briefcase,
  ChevronDown,
  X,
  Droplets,
  TrendingUp,
  Check,
} from 'lucide-react';
import { INITIAL_NIFTY500_STOCKS } from '../../data/nifty500Data';
import { StockRecord } from '../../types';
import { PortfolioLedgerState } from '../../utils/portfolioLedgerManager';

export interface TickerCandidate {
  ticker: string;
  name: string;
  cmp?: number;
  lastClose?: number;
  sector?: string;
  category?: string;
  source: 'portfolio' | 'nifty500' | 'goldbees' | 'liquidbees';
  assetClass: 'EQUITY' | 'GOLDBEES';
  sharesHeld?: number;
  avgCostPrice?: number;
}

interface TickerAutocompleteInputProps {
  value: string;
  onChange: (ticker: string) => void;
  onSelectCandidate?: (candidate: TickerCandidate) => void;
  ledger?: PortfolioLedgerState;
  universeStocks?: StockRecord[];
  placeholder?: string;
  className?: string;
  id?: string;
  required?: boolean;
}

export const TickerAutocompleteInput: React.FC<TickerAutocompleteInputProps> = ({
  value,
  onChange,
  onSelectCandidate,
  ledger,
  universeStocks = [],
  placeholder = 'e.g. COCHINSHIP, GOLDBEES, TCS...',
  className = '',
  id = 'ticker-autocomplete-input',
  required = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const containerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);

  // Build unified candidates pool
  const candidatePool = useMemo(() => {
    const map = new Map<string, TickerCandidate>();

    // 1. Safe haven & Liquid ETFs
    map.set('GOLDBEES', {
      ticker: 'GOLDBEES',
      name: 'Nippon India ETF Gold BeES',
      cmp: 84.5,
      lastClose: 84.5,
      sector: 'Defensive Safe Haven',
      category: 'Gold ETF',
      source: 'goldbees',
      assetClass: 'GOLDBEES',
    });

    map.set('LIQUIDBEES', {
      ticker: 'LIQUIDBEES',
      name: 'Nippon India ETF Liquid BeES',
      cmp: 1000.0,
      lastClose: 1000.0,
      sector: 'Overnight Cash / Liquid Reserve',
      category: 'Liquid ETF',
      source: 'liquidbees',
      assetClass: 'GOLDBEES',
    });

    // 2. Active Portfolio Holdings
    if (ledger?.holdings) {
      ledger.holdings.forEach((h) => {
        const key = h.ticker.toUpperCase();
        map.set(key, {
          ticker: key,
          name: h.name || key,
          cmp: h.currentPrice || h.avgCostPrice,
          lastClose: h.currentPrice || h.avgCostPrice,
          sector: h.sector || (h.assetClass === 'GOLDBEES' ? 'Safe Haven' : 'Portfolio Holding'),
          category: 'Active Holding',
          source: 'portfolio',
          assetClass: h.assetClass,
          sharesHeld: h.quantity,
          avgCostPrice: h.avgCostPrice,
        });
      });
    }

    // 3. Universe Stocks passed via props (Live prices)
    universeStocks.forEach((s) => {
      const key = s.ticker.toUpperCase();
      const existing = map.get(key);
      if (existing) {
        // Enrich existing with latest live CMP if not set
        if (s.cmp) existing.cmp = s.cmp;
        if (s.sector && !existing.sector) existing.sector = s.sector;
      } else {
        map.set(key, {
          ticker: key,
          name: s.name || key,
          cmp: s.cmp || s.lastClose,
          lastClose: s.lastClose || s.cmp,
          sector: s.sector,
          category: s.category || (s.isNifty50 ? 'Nifty 50' : s.isNiftyMidcap150 ? 'Midcap 150' : 'Nifty 500'),
          source: 'nifty500',
          assetClass: 'EQUITY',
        });
      }
    });

    // 4. Full Official Nifty 500 Master List
    INITIAL_NIFTY500_STOCKS.forEach((s) => {
      const key = s.ticker.toUpperCase();
      if (!map.has(key)) {
        map.set(key, {
          ticker: key,
          name: s.name || key,
          cmp: s.cmp || s.lastClose,
          lastClose: s.lastClose || s.cmp,
          sector: s.sector,
          category: s.category || (s.isNifty50 ? 'Nifty 50' : s.isNiftyMidcap150 ? 'Midcap 150' : 'Nifty 500'),
          source: 'nifty500',
          assetClass: 'EQUITY',
        });
      }
    });

    return Array.from(map.values());
  }, [ledger?.holdings, universeStocks]);

  // Filter and score candidates based on current input query
  const filteredCandidates = useMemo(() => {
    const q = value.trim().toUpperCase();
    if (!q) {
      // Empty input: prioritize Portfolio holdings -> Safe Haven / Liquid ETFs -> Top Momentum N500
      const portfolioItems = candidatePool.filter((c) => c.source === 'portfolio');
      const etfs = candidatePool.filter((c) => c.source === 'goldbees' || c.source === 'liquidbees');
      const topUniverse = candidatePool
        .filter((c) => c.source === 'nifty500')
        .slice(0, 15);

      const uniqueSet = new Set<string>();
      const initial: TickerCandidate[] = [];
      [...portfolioItems, ...etfs, ...topUniverse].forEach((c) => {
        if (!uniqueSet.has(c.ticker)) {
          uniqueSet.add(c.ticker);
          initial.push(c);
        }
      });
      return initial;
    }

    const matched = candidatePool.filter((c) => {
      const ticker = c.ticker.toUpperCase();
      const name = c.name.toUpperCase();
      return ticker.includes(q) || name.includes(q);
    });

    // Rank matching results
    matched.sort((a, b) => {
      const aTicker = a.ticker.toUpperCase();
      const bTicker = b.ticker.toUpperCase();
      const aName = a.name.toUpperCase();
      const bName = b.name.toUpperCase();

      // Exact match first
      if (aTicker === q && bTicker !== q) return -1;
      if (bTicker === q && aTicker !== q) return 1;

      // Starts with query in ticker
      const aStartsTicker = aTicker.startsWith(q);
      const bStartsTicker = bTicker.startsWith(q);
      if (aStartsTicker && !bStartsTicker) return -1;
      if (!aStartsTicker && bStartsTicker) return 1;

      // Portfolio holdings priority
      if (a.source === 'portfolio' && b.source !== 'portfolio') return -1;
      if (b.source === 'portfolio' && a.source !== 'portfolio') return 1;

      // Starts with query in name
      const aStartsName = aName.startsWith(q);
      const bStartsName = bName.startsWith(q);
      if (aStartsName && !bStartsName) return -1;
      if (!aStartsName && bStartsName) return 1;

      return aTicker.localeCompare(bTicker);
    });

    return matched.slice(0, 30);
  }, [value, candidatePool]);

  // Click outside listener
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Reset highlight index when results change
  useEffect(() => {
    setHighlightedIndex(0);
  }, [filteredCandidates]);

  // Scroll active item into view
  useEffect(() => {
    if (isOpen && listRef.current) {
      const activeEl = listRef.current.children[highlightedIndex] as HTMLElement;
      if (activeEl) {
        activeEl.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [highlightedIndex, isOpen]);

  const handleSelect = (candidate: TickerCandidate) => {
    onChange(candidate.ticker);
    if (onSelectCandidate) {
      onSelectCandidate(candidate);
    }
    setIsOpen(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) {
      if (e.key === 'ArrowDown' || e.key === 'Enter') {
        setIsOpen(true);
        e.preventDefault();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev < filteredCandidates.length - 1 ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : filteredCandidates.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filteredCandidates[highlightedIndex]) {
        handleSelect(filteredCandidates[highlightedIndex]);
      }
    } else if (e.key === 'Escape') {
      setIsOpen(false);
    } else if (e.key === 'Tab') {
      if (filteredCandidates[highlightedIndex]) {
        handleSelect(filteredCandidates[highlightedIndex]);
      }
    }
  };

  return (
    <div ref={containerRef} className="relative w-full">
      <div className="relative flex items-center">
        <input
          ref={inputRef}
          id={id}
          type="text"
          required={required}
          value={value}
          onChange={(e) => {
            onChange(e.target.value.toUpperCase());
            if (!isOpen) setIsOpen(true);
          }}
          onFocus={() => setIsOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          className={`w-full pl-8 pr-8 py-2 text-xs font-mono uppercase rounded-xl border border-slate-300 focus:outline-hidden focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-all ${className}`}
        />
        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
        
        {value ? (
          <button
            type="button"
            onClick={() => {
              onChange('');
              inputRef.current?.focus();
            }}
            className="absolute right-2.5 p-0.5 rounded-md text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
            title="Clear"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setIsOpen(!isOpen)}
            className="absolute right-2.5 p-0.5 rounded-md text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>

      {/* Auto-suggestion Dropdown Popover */}
      {isOpen && (
        <div className="absolute z-50 left-0 right-0 top-full mt-1.5 bg-white rounded-2xl border border-slate-200 shadow-xl overflow-hidden max-h-72 flex flex-col animate-in fade-in slide-in-from-top-1 duration-150">
          <div className="px-3 py-1.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-[10px] font-mono font-semibold text-slate-500 uppercase tracking-wider">
            <span>
              {value.trim() ? `Matching Suggestions (${filteredCandidates.length})` : 'Popular & Portfolio Assets'}
            </span>
            <span className="text-slate-400 font-normal">N500 • Portfolio • ETFs</span>
          </div>

          <ul ref={listRef} className="overflow-y-auto flex-1 divide-y divide-slate-50 py-1">
            {filteredCandidates.length === 0 ? (
              <li className="px-4 py-3 text-xs text-slate-500 text-center font-mono">
                No matching constituent found for &ldquo;{value}&rdquo;
              </li>
            ) : (
              filteredCandidates.map((candidate, idx) => {
                const isSelected = idx === highlightedIndex;
                const isExact = candidate.ticker.toUpperCase() === value.trim().toUpperCase();

                return (
                  <li
                    key={candidate.ticker}
                    onClick={() => handleSelect(candidate)}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    className={`px-3 py-2 text-xs flex items-center justify-between cursor-pointer transition-colors ${
                      isSelected ? 'bg-slate-900 text-white' : 'hover:bg-slate-50 text-slate-900'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 pr-2">
                      {/* Icon badge */}
                      {candidate.source === 'goldbees' && (
                        <div
                          className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-amber-400 text-slate-950' : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          <Shield className="w-3.5 h-3.5" />
                        </div>
                      )}
                      {candidate.source === 'liquidbees' && (
                        <div
                          className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-cyan-400 text-slate-950' : 'bg-cyan-100 text-cyan-800'
                          }`}
                        >
                          <Droplets className="w-3.5 h-3.5" />
                        </div>
                      )}
                      {candidate.source === 'portfolio' && (
                        <div
                          className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-emerald-400 text-slate-950' : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          <Briefcase className="w-3.5 h-3.5" />
                        </div>
                      )}
                      {candidate.source === 'nifty500' && (
                        <div
                          className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 ${
                            isSelected ? 'bg-blue-400 text-slate-950' : 'bg-blue-50 text-blue-700'
                          }`}
                        >
                          <TrendingUp className="w-3.5 h-3.5" />
                        </div>
                      )}

                      {/* Ticker & Name */}
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span
                            className={`font-mono font-bold tracking-tight ${
                              isSelected ? 'text-white' : 'text-slate-950'
                            }`}
                          >
                            {candidate.ticker}
                          </span>

                          {candidate.source === 'portfolio' && (
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-semibold ${
                                isSelected ? 'bg-emerald-500/30 text-emerald-200' : 'bg-emerald-100 text-emerald-800'
                              }`}
                            >
                              Held ({candidate.sharesHeld} shs)
                            </span>
                          )}

                          {candidate.source === 'goldbees' && (
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-semibold ${
                                isSelected ? 'bg-amber-500/30 text-amber-200' : 'bg-amber-100 text-amber-900'
                              }`}
                            >
                              Safe Haven ETF
                            </span>
                          )}

                          {candidate.source === 'liquidbees' && (
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9px] font-mono font-semibold ${
                                isSelected ? 'bg-cyan-500/30 text-cyan-200' : 'bg-cyan-100 text-cyan-900'
                              }`}
                            >
                              Liquid ETF
                            </span>
                          )}

                          {candidate.category && candidate.source === 'nifty500' && (
                            <span
                              className={`px-1.5 py-0.2 rounded text-[9px] font-mono ${
                                isSelected ? 'bg-slate-800 text-slate-300' : 'bg-slate-100 text-slate-600'
                              }`}
                            >
                              {candidate.category}
                            </span>
                          )}
                        </div>

                        <div
                          className={`text-[11px] truncate ${
                            isSelected ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          {candidate.name}
                          {candidate.sector ? ` • ${candidate.sector}` : ''}
                        </div>
                      </div>
                    </div>

                    {/* Price column */}
                    <div className="text-right shrink-0 pl-2 font-mono">
                      {typeof candidate.cmp === 'number' && candidate.cmp > 0 && (
                        <div
                          className={`font-bold text-xs ${
                            isSelected ? 'text-emerald-300' : 'text-slate-900'
                          }`}
                        >
                          ₹{candidate.cmp.toLocaleString('en-IN', { maximumFractionDigits: 2 })}
                        </div>
                      )}
                      {isExact && (
                        <div className="text-[10px] text-emerald-500 flex items-center justify-end gap-0.5">
                          <Check className="w-3 h-3" />
                          <span>Exact</span>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })
            )}
          </ul>

          <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-100 text-[10px] font-mono text-slate-400 flex items-center justify-between">
            <span>Use ↑ ↓ to navigate, Enter to select</span>
            <span>Esc to close</span>
          </div>
        </div>
      )}
    </div>
  );
};
