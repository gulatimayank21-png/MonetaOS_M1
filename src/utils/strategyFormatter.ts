import {
  BacktestConfig,
  CircuitBreakersConfig,
  RebalanceCadence,
  InvestmentMode,
  DefensiveAssetOption,
} from '../types';

export interface FormattedInvestmentMode {
  title: string;
  subtitle: string;
  badge: string;
  mode: InvestmentMode;
  amountText: string;
}

export interface FormattedRebalanceCadence {
  label: string;
  shortLabel: string;
  description: string;
  isWeekly: boolean;
}

export interface Formatted52WProximity {
  label: string;
  shortLabel: string;
  isEnforced: boolean;
  maxDistancePct: number;
}

export interface FormattedCircuitBreakers {
  isEnabled: boolean;
  logic: 'OR' | 'AND';
  conditions: string[];
  summaryText: string;
  shortBadge: string;
  breadthRuleText?: string;
  trendRuleText?: string;
  vixRuleText?: string;
}

export interface FormattedDefensiveCash {
  assetName: string;
  yieldPct: number;
  fullText: string;
}

/**
 * Formats the Investment Inflow Mode (SIP vs Lump Sum vs Hybrid)
 */
export function formatInvestmentMode(config: Partial<BacktestConfig>): FormattedInvestmentMode {
  const mode: InvestmentMode = config.investmentMode || 'lumpsum';
  const sipAmount = config.sipMonthlyAmount ?? 25000;
  const initialCap = config.initialCapital ?? 1000000;
  const day = config.sipDayOfMonth ?? 1;
  const stepUp = config.sipAnnualStepUpPct ?? 0;

  if (mode === 'sip') {
    return {
      mode: 'sip',
      title: 'Systematic Investment Plan (SIP)',
      subtitle: `₹${sipAmount.toLocaleString('en-IN')}/month on Day ${day}${stepUp > 0 ? ` • +${stepUp}% annual step-up` : ''}`,
      badge: `SIP ₹${(sipAmount / 1000).toFixed(0)}k/mo (Day ${day})`,
      amountText: `₹${sipAmount.toLocaleString('en-IN')} / month`,
    };
  }

  if (mode === 'hybrid') {
    return {
      mode: 'hybrid',
      title: 'Hybrid (Lump Sum + Monthly SIP)',
      subtitle: `₹${(initialCap / 100000).toFixed(1)}L upfront + ₹${sipAmount.toLocaleString('en-IN')}/mo SIP (Day ${day})`,
      badge: `Hybrid: ₹${(initialCap / 100000).toFixed(1)}L + ₹${(sipAmount / 1000).toFixed(0)}k/mo`,
      amountText: `₹${initialCap.toLocaleString('en-IN')} initial + ₹${sipAmount.toLocaleString('en-IN')}/mo`,
    };
  }

  return {
    mode: 'lumpsum',
    title: 'Lump Sum Investment',
    subtitle: `Initial portfolio capital outlay of ₹${(initialCap / 100000).toFixed(1)} Lakhs`,
    badge: `Lump Sum ₹${(initialCap / 100000).toFixed(1)}L`,
    amountText: `₹${initialCap.toLocaleString('en-IN')} one-time`,
  };
}

/**
 * Formats Rebalance Cadence (Weekly vs Monthly vs Bi-weekly)
 */
export function formatRebalanceCadence(cadence?: RebalanceCadence): FormattedRebalanceCadence {
  const c = cadence || 'first_day_monthly';
  switch (c) {
    case 'weekly_wednesday':
      return {
        label: 'Weekly (Every Wednesday Close)',
        shortLabel: 'Weekly (Wed)',
        description: 'Rebalance weekly every Wednesday close — high responsiveness to momentum rank shifts',
        isWeekly: true,
      };
    case 'first_day_monthly':
      return {
        label: 'Monthly (1st Trading Day of Month)',
        shortLabel: 'Monthly (1st Day)',
        description: 'Rebalance once a month on the first active trading session',
        isWeekly: false,
      };
    case 'first_wednesday_monthly':
      return {
        label: 'Monthly (1st Wednesday of Month)',
        shortLabel: 'Monthly (1st Wed)',
        description: 'Rebalance once a month on the first Wednesday',
        isWeekly: false,
      };
    case 'biweekly':
      return {
        label: 'Fortnightly (Every 2 Weeks)',
        shortLabel: 'Bi-Weekly (14-Day)',
        description: 'Rebalance every two weeks',
        isWeekly: false,
      };
    case 'daily_continuous':
      return {
        label: 'Daily Continuous Dynamic',
        shortLabel: 'Daily Dynamic',
        description: 'Continuous daily monitoring with instant replacement upon rank breach',
        isWeekly: false,
      };
    case 'quarterly':
      return {
        label: 'Quarterly (Every 90 Days)',
        shortLabel: 'Quarterly',
        description: 'Rebalance once every quarter (Jan, Apr, Jul, Oct)',
        isWeekly: false,
      };
    default:
      return {
        label: 'Monthly Rebalance',
        shortLabel: 'Monthly',
        description: 'Monthly rebalancing cadence',
        isWeekly: false,
      };
  }
}

/**
 * Formats 52-Week High Proximity Filter
 */
export function format52WProximity(enforce?: boolean, maxDistancePct?: number): Formatted52WProximity {
  const isEnforced = enforce !== false;
  const dist = maxDistancePct ?? 15;

  if (isEnforced) {
    return {
      label: `Within ${dist}% of 52-Week High (Enforced Strict Momentum)`,
      shortLabel: `≤${dist}% from 52W High`,
      isEnforced: true,
      maxDistancePct: dist,
    };
  }

  return {
    label: 'Unconstrained (All Universe Stocks Eligible regardless of 52W proximity)',
    shortLabel: '52W High Filter Off',
    isEnforced: false,
    maxDistancePct: dist,
  };
}

/**
 * Formats Defensive Cash Yield Destination
 */
export function formatDefensiveCash(asset?: DefensiveAssetOption | string, yieldPct?: number): FormattedDefensiveCash {
  const y = yieldPct ?? 6.5;
  const a = asset || 'liquid_fund';

  let name = 'Liquid Mutual Fund';
  let fullText = `${name} (${y}% p.a. yield)`;

  if (a === 'cash_zero') {
    name = 'Idle Uninvested Cash';
    fullText = `${name} (0.0% p.a. - Cash Drag)`;
  } else if (a === 'fixed_deposit') {
    name = 'Bank Fixed Deposit';
    fullText = `${name} (${y}% p.a. interest)`;
  } else if (a === 'gold_etf') {
    name = 'Gold ETF (GOLDBEES)';
    fullText = `${name} (Real NAV / ~${y}% p.a. Hist. CAGR)`;
  } else if (a === 'custom') {
    name = 'Custom Money Market';
    fullText = `${name} (${y}% p.a. yield)`;
  }

  return {
    assetName: name,
    yieldPct: y,
    fullText,
  };
}

/**
 * Formats Macro Circuit Breakers with 100% transparency of every condition
 */
export function formatCircuitBreakers(cb?: CircuitBreakersConfig): FormattedCircuitBreakers {
  if (!cb || !cb.enabled) {
    return {
      isEnabled: false,
      logic: 'OR',
      conditions: ['Disabled: Always 100% invested in equities (no macro cash exits)'],
      summaryText: 'Circuit Breakers: Disabled (Always 100% Equity)',
      shortBadge: 'Breakers Off',
    };
  }

  const logic = cb.logic || 'OR';
  const conditions: string[] = [];
  let trendRuleText: string | undefined;
  let vixRuleText: string | undefined;
  let breadthRuleText: string | undefined;

  // 1. Benchmark Trend Condition
  if (cb.benchmarkTrend?.enabled) {
    const idx = cb.benchmarkTrend.index || 'NIFTY500';
    const ind = (cb.benchmarkTrend.indicator || '200_EMA').replace('_', ' ');
    trendRuleText = `${idx} < ${ind}`;
    conditions.push(trendRuleText);
  }

  // 2. Volatility Spike Condition
  if (cb.vixSpike?.enabled) {
    const thresh = cb.vixSpike.threshold ?? 30;
    vixRuleText = `India VIX > ${thresh}`;
    conditions.push(vixRuleText);
  }

  // 3. Market Breadth Health Condition
  if (cb.marketBreadth?.enabled) {
    const ind = (cb.marketBreadth.indicator || '50_EMA').replace('_', ' ');
    const exitThresh = cb.marketBreadth.thresholdPct ?? 40;
    const reEntryThresh = cb.marketBreadth.reEntryThresholdPct ?? exitThresh;
    
    if (exitThresh === reEntryThresh) {
      breadthRuleText = `Market Breadth < ${exitThresh}% stocks above ${ind} (Exit & Re-entry: ${exitThresh}%)`;
    } else {
      breadthRuleText = `Market Breadth: Exit when < ${exitThresh}% of stocks above ${ind} (Re-enter at ≥ ${reEntryThresh}%)`;
    }
    conditions.push(breadthRuleText);
  }

  // 4. Rapid Drawdown Condition
  if (cb.rapidDrawdown?.enabled) {
    const drop = cb.rapidDrawdown.dropPct ?? 6;
    const dropText = `Benchmark > ${drop}% drop from 20-day peak`;
    conditions.push(dropText);
  }

  if (conditions.length === 0) {
    return {
      isEnabled: true,
      logic,
      conditions: ['Active: No specific conditions activated'],
      summaryText: 'Circuit Breakers Active (Default)',
      shortBadge: 'Active',
    };
  }

  const summaryText = `[${logic} Logic - Exit to Cash if ${logic === 'OR' ? 'ANY' : 'ALL'} trigger]: ${conditions.join(` ${logic} `)}`;
  const shortBadge = `${logic}: ${conditions.length} rule${conditions.length === 1 ? '' : 's'} (${conditions[0]}${conditions.length > 1 ? '...' : ''})`;

  return {
    isEnabled: true,
    logic,
    conditions,
    summaryText,
    shortBadge,
    trendRuleText,
    vixRuleText,
    breadthRuleText,
  };
}

/**
 * Generates an exhaustive, faithful text description of a strategy
 */
export function generateComprehensiveStrategyDescription(config: BacktestConfig): string {
  const inv = formatInvestmentMode(config);
  const reb = formatRebalanceCadence(config.rebalanceCadence);
  const prox = format52WProximity(config.enforce52WHigh, config.maxDistance52WHighPct);
  const cb = formatCircuitBreakers(config.circuitBreakers);
  const cash = formatDefensiveCash(config.defensiveAssetType, config.defensiveCashYieldPct);

  const lines = [
    `• Mode: ${inv.title} (${inv.subtitle})`,
    `• Cadence: ${reb.label}`,
    `• 52W Proximity: ${prox.label}`,
    `• Risk Exits: Stop Loss -${config.stopLossPct}%, Target Gain +${config.targetGainPct}% (${config.stopLossMode || 'static'})`,
    `• Retention Buffer: Rank <= ${config.retentionBufferRank ?? 25}`,
    `• Circuit Breakers: ${cb.isEnabled ? cb.summaryText : 'Disabled (100% Equity)'}`,
    `• Defensive Yield: ${cash.fullText}`,
  ];

  return lines.join('\n');
}
