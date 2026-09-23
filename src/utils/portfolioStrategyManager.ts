import {
  SavedStrategy,
  UserPortfolio,
  BacktestConfig,
  BacktestSummary,
  PortfolioAllocation,
  PortfolioWeightStrategy,
  InvestmentMode,
  RebalanceCadence,
  StopLossMode,
  TrailingStopRule,
  DefensiveAssetOption,
  BacktestWeightStrategy,
} from '../types';
import { generateComprehensiveStrategyDescription } from './strategyFormatter';

const STRATEGIES_STORAGE_KEY = 'moneta_saved_strategies_v1';
const PORTFOLIOS_STORAGE_KEY = 'moneta_user_portfolios_v1';
const ACTIVE_PORTFOLIO_ID_KEY = 'moneta_active_portfolio_id_v1';

export const DEFAULT_LIVE_PORTFOLIO_ID = 'live_portfolio_primary';

export const DEFAULT_LIVE_PORTFOLIO: UserPortfolio = {
  id: DEFAULT_LIVE_PORTFOLIO_ID,
  name: 'Live Active Portfolio',
  isLive: true,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: new Date().toISOString(),
  allocation: {
    totalCapital: 1000000, // Initial base / milestone value
    topNStocks: 10,
    weightStrategy: 'rank_decay',
    maxPositionWeightPct: 25,
    tailwindBoostPct: 25,
    stopLossPct: 0,
    targetGainPct: 0,
  },
  strategyParams: {
    investmentMode: 'sip',
    initialCapital: 0,
    sipMonthlyAmount: 25000,
    sipDayOfMonth: 1,
    sipAnnualStepUpPct: 10,
    rebalanceCadence: 'weekly_wednesday',
    enforce52WHigh: true,
    maxDistance52WHighPct: 15,
    retentionBufferRank: 35,
    stopLossMode: 'none',
    trailingRule: 'none',
    defensiveAssetType: 'gold_etf',
    defensiveCashYieldPct: 12.0,
    circuitBreakers: {
      enabled: true,
      logic: 'OR',
      benchmarkTrend: { enabled: true, index: 'NIFTY500', indicator: '200_DMA' },
      vixSpike: { enabled: true, threshold: 30 },
      marketBreadth: { enabled: true, indicator: '50_EMA', thresholdPct: 40, reEntryThresholdPct: 40 },
      rapidDrawdown: { enabled: false, dropPct: 6 },
    },
    weightStrategy: 'rank_decay',
  },
  notes: 'Moneta OS Quantitative SIP Momentum Strategy (Weekly Wednesday Rebalance, 10 Slots, 25% Max Cap, Top 35 Retention, Breadth 40% Gate).',
};

/**
 * Maps a BacktestWeightStrategy to a PortfolioWeightStrategy
 */
export function mapBacktestWeightToPortfolio(bWeight?: string): PortfolioWeightStrategy {
  switch (bWeight) {
    case 'atr_momentum_parity':
      return 'atr_momentum_parity';
    case 'atr_inverse_vol':
      return 'atr_inverse_vol';
    case 'multi_factor':
      return 'multi_factor';
    case 'composite_score':
      return 'composite_score';
    case 'rank_decay':
      return 'rank_decay';
    case 'equal_weight':
    default:
      return 'equal_weight';
  }
}

/**
 * Retrieve all saved strategies from localStorage
 */
export function getSavedStrategies(): SavedStrategy[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(STRATEGIES_STORAGE_KEY);
    if (!raw) return [];
    return JSON.parse(raw);
  } catch (e) {
    console.error('Failed to parse saved strategies from localStorage', e);
    return [];
  }
}

/**
 * Save a new or updated strategy profile
 */
export function saveStrategy(data: {
  id?: string;
  name: string;
  description?: string;
  config: BacktestConfig;
  summary: BacktestSummary;
}): SavedStrategy {
  const isSipOrHybrid = data.config.investmentMode === 'sip' || data.config.investmentMode === 'hybrid';
  const cagrOrXirr = isSipOrHybrid
    ? (data.summary.strategyXirr ?? data.summary.strategyCagr)
    : data.summary.strategyCagr;
  const benchmarkCagrOrXirr = isSipOrHybrid
    ? (data.summary.benchmarkXirr ?? data.summary.benchmarkCagr)
    : data.summary.benchmarkCagr;

  const strategy: SavedStrategy = {
    id: data.id || `strategy_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    name: data.name.trim() || `Strategy (Top ${data.config.portfolioSize})`,
    description: data.description?.trim() || generateComprehensiveStrategyDescription(data.config),
    createdAt: new Date().toISOString(),
    config: JSON.parse(JSON.stringify(data.config)),
    metrics: {
      cagrOrXirr,
      isXirr: isSipOrHybrid,
      benchmarkCagrOrXirr,
      maxDrawdown: data.summary.strategyMaxDrawdown,
      benchmarkMaxDrawdown: data.summary.benchmarkMaxDrawdown,
      sharpeRatio: data.summary.sharpeRatio,
      sortinoRatio: data.summary.sortinoRatio,
      winRate: data.summary.winRate,
      profitFactor: data.summary.profitFactor,
      totalTrades: data.summary.totalTrades,
      strategyMoic: data.summary.strategyMoic,
      investmentMode: data.config.investmentMode,
    },
  };

  const existing = getSavedStrategies();
  const filtered = existing.filter((s) => s.id !== strategy.id);
  const updated = [strategy, ...filtered];

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STRATEGIES_STORAGE_KEY, JSON.stringify(updated));
  }

  return strategy;
}

/**
 * Delete a saved strategy
 */
export function deleteStrategy(id: string): void {
  if (typeof localStorage === 'undefined') return;
  const existing = getSavedStrategies();
  const updated = existing.filter((s) => s.id !== id);
  localStorage.setItem(STRATEGIES_STORAGE_KEY, JSON.stringify(updated));
}

/**
 * Retrieve all user portfolios from localStorage
 */
export function getPortfolios(): UserPortfolio[] {
  if (typeof localStorage === 'undefined') return [DEFAULT_LIVE_PORTFOLIO];
  try {
    const raw = localStorage.getItem(PORTFOLIOS_STORAGE_KEY);
    if (!raw) {
      // Seed default live portfolio
      localStorage.setItem(PORTFOLIOS_STORAGE_KEY, JSON.stringify([DEFAULT_LIVE_PORTFOLIO]));
      return [DEFAULT_LIVE_PORTFOLIO];
    }
    const list: UserPortfolio[] = JSON.parse(raw);
    if (!list || list.length === 0) {
      localStorage.setItem(PORTFOLIOS_STORAGE_KEY, JSON.stringify([DEFAULT_LIVE_PORTFOLIO]));
      return [DEFAULT_LIVE_PORTFOLIO];
    }
    // Ensure Live portfolio always exists
    const hasLive = list.some((p) => p.isLive || p.id === DEFAULT_LIVE_PORTFOLIO_ID);
    if (!hasLive) {
      list.unshift(DEFAULT_LIVE_PORTFOLIO);
    }

    const sanitizedList: UserPortfolio[] = list.map((p) => {
      if (!p.strategyParams) {
        return {
          ...p,
          strategyParams: {
            investmentMode: 'lumpsum' as InvestmentMode,
            initialCapital: p.allocation?.totalCapital || 1000000,
            rebalanceCadence: 'first_day_monthly' as RebalanceCadence,
            enforce52WHigh: true,
            maxDistance52WHighPct: 15,
            retentionBufferRank: 25,
            stopLossMode: 'static' as StopLossMode,
            trailingRule: 'static' as TrailingStopRule,
            defensiveAssetType: 'gold_etf' as DefensiveAssetOption,
            defensiveCashYieldPct: 12.0,
            circuitBreakers: {
              enabled: true,
              logic: 'OR',
              benchmarkTrend: { enabled: true, index: 'NIFTY500', indicator: '200_DMA' },
              vixSpike: { enabled: true, threshold: 30 },
              marketBreadth: { enabled: true, indicator: '50_EMA', thresholdPct: 40, reEntryThresholdPct: 40 },
              rapidDrawdown: { enabled: false, dropPct: 6 },
            },
            weightStrategy: 'atr_momentum_parity' as BacktestWeightStrategy,
          },
        };
      }
      if (!p.strategyParams.defensiveAssetType) {
        return {
          ...p,
          strategyParams: {
            ...p.strategyParams,
            defensiveAssetType: 'gold_etf' as DefensiveAssetOption,
            defensiveCashYieldPct: p.strategyParams.defensiveCashYieldPct ?? 12.0,
          },
        };
      }
      return p;
    });

    localStorage.setItem(PORTFOLIOS_STORAGE_KEY, JSON.stringify(sanitizedList));
    return sanitizedList;
  } catch (e) {
    console.error('Failed to parse portfolios from localStorage', e);
    return [DEFAULT_LIVE_PORTFOLIO];
  }
}

/**
 * Get the currently active portfolio
 */
export function getActivePortfolio(): UserPortfolio {
  const portfolios = getPortfolios();
  if (typeof localStorage === 'undefined') return portfolios[0];
  const activeId = localStorage.getItem(ACTIVE_PORTFOLIO_ID_KEY);
  if (activeId) {
    const found = portfolios.find((p) => p.id === activeId);
    if (found) return found;
  }
  // Default to live portfolio
  const live = portfolios.find((p) => p.isLive) || portfolios[0];
  return live;
}

/**
 * Set the currently active portfolio ID
 */
export function setActivePortfolioId(id: string): void {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(ACTIVE_PORTFOLIO_ID_KEY, id);
  }
}

/**
 * Save or update a portfolio
 */
export function savePortfolio(portfolio: UserPortfolio): UserPortfolio {
  const portfolios = getPortfolios();
  const now = new Date().toISOString();
  const updatedPortfolio = { ...portfolio, updatedAt: now };

  const idx = portfolios.findIndex((p) => p.id === portfolio.id);
  if (idx >= 0) {
    portfolios[idx] = updatedPortfolio;
  } else {
    portfolios.push(updatedPortfolio);
  }

  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(PORTFOLIOS_STORAGE_KEY, JSON.stringify(portfolios));
  }

  return updatedPortfolio;
}

/**
 * Create a new user portfolio
 */
export function createPortfolio(
  name: string,
  initialCapital = 1000000,
  initialAllocation?: Partial<PortfolioAllocation>,
  fromStrategy?: SavedStrategy
): UserPortfolio {
  const id = `portfolio_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  const now = new Date().toISOString();

  const weightStrategy: PortfolioWeightStrategy = fromStrategy
    ? mapBacktestWeightToPortfolio(fromStrategy.config.weightStrategy)
    : (initialAllocation?.weightStrategy || 'atr_momentum_parity');

  const newPortfolio: UserPortfolio = {
    id,
    name: name.trim() || 'Custom Momentum Portfolio',
    isLive: false,
    createdAt: now,
    updatedAt: now,
    appliedStrategyId: fromStrategy?.id,
    appliedStrategyName: fromStrategy?.name,
    allocation: {
      totalCapital: initialCapital,
      topNStocks: fromStrategy?.config.portfolioSize || initialAllocation?.topNStocks || 10,
      weightStrategy,
      maxPositionWeightPct: fromStrategy?.config.maxPositionWeightPct || initialAllocation?.maxPositionWeightPct || 20,
      tailwindBoostPct: initialAllocation?.tailwindBoostPct || 25,
      stopLossPct: fromStrategy?.config.stopLossPct || initialAllocation?.stopLossPct || 8,
      targetGainPct: fromStrategy?.config.targetGainPct || initialAllocation?.targetGainPct || 25,
    },
    strategyParams: fromStrategy
      ? {
          investmentMode: fromStrategy.config.investmentMode ?? 'lumpsum',
          initialCapital: fromStrategy.config.initialCapital ?? initialCapital,
          sipMonthlyAmount: fromStrategy.config.sipMonthlyAmount,
          sipDayOfMonth: fromStrategy.config.sipDayOfMonth,
          sipAnnualStepUpPct: fromStrategy.config.sipAnnualStepUpPct,
          rebalanceCadence: fromStrategy.config.rebalanceCadence ?? 'first_day_monthly',
          enforce52WHigh: fromStrategy.config.enforce52WHigh ?? true,
          maxDistance52WHighPct: fromStrategy.config.maxDistance52WHighPct ?? 15,
          retentionBufferRank: fromStrategy.config.retentionBufferRank ?? 25,
          stopLossMode: fromStrategy.config.stopLossMode ?? 'static',
          trailingRule: fromStrategy.config.trailingRule ?? 'static',
          defensiveAssetType: fromStrategy.config.defensiveAssetType ?? 'gold_etf',
          defensiveCashYieldPct: fromStrategy.config.defensiveCashYieldPct ?? 12.0,
          circuitBreakers: fromStrategy.config.circuitBreakers
            ? JSON.parse(JSON.stringify(fromStrategy.config.circuitBreakers))
            : {
                enabled: true,
                logic: 'OR',
                benchmarkTrend: { enabled: true, index: 'NIFTY500', indicator: '200_DMA' },
                vixSpike: { enabled: true, threshold: 30 },
                marketBreadth: { enabled: true, indicator: '50_EMA', thresholdPct: 45, reEntryThresholdPct: 50 },
                rapidDrawdown: { enabled: false, dropPct: 6 },
              },
          weightStrategy: fromStrategy.config.weightStrategy,
        }
      : {
          investmentMode: 'lumpsum' as InvestmentMode,
          initialCapital,
          rebalanceCadence: 'first_day_monthly' as RebalanceCadence,
          enforce52WHigh: true,
          maxDistance52WHighPct: 15,
          retentionBufferRank: 25,
          stopLossMode: 'static' as StopLossMode,
          trailingRule: 'static' as TrailingStopRule,
          defensiveAssetType: 'gold_etf' as DefensiveAssetOption,
          defensiveCashYieldPct: 12.0,
          circuitBreakers: {
            enabled: true,
            logic: 'OR',
            benchmarkTrend: { enabled: true, index: 'NIFTY500', indicator: '200_DMA' },
            vixSpike: { enabled: true, threshold: 30 },
            marketBreadth: { enabled: true, indicator: '50_EMA', thresholdPct: 45, reEntryThresholdPct: 50 },
            rapidDrawdown: { enabled: false, dropPct: 6 },
          },
          weightStrategy: 'atr_momentum_parity' as BacktestWeightStrategy,
        },
    notes: fromStrategy
      ? `Generated from Strategy "${fromStrategy.name}" (${fromStrategy.metrics.isXirr ? 'XIRR' : 'CAGR'}: ${fromStrategy.metrics.cagrOrXirr}%, Max DD: ${fromStrategy.metrics.maxDrawdown}%).`
      : undefined,
  };

  const saved = savePortfolio(newPortfolio);
  setActivePortfolioId(saved.id);
  return saved;
}

/**
 * Delete a user portfolio (cannot delete default live portfolio)
 */
export function deletePortfolio(id: string): boolean {
  if (id === DEFAULT_LIVE_PORTFOLIO_ID) return false;
  const portfolios = getPortfolios();
  const target = portfolios.find((p) => p.id === id);
  if (target?.isLive) return false;

  const filtered = portfolios.filter((p) => p.id !== id);
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(PORTFOLIOS_STORAGE_KEY, JSON.stringify(filtered));
  }

  const activeId = localStorage.getItem(ACTIVE_PORTFOLIO_ID_KEY);
  if (activeId === id) {
    setActivePortfolioId(DEFAULT_LIVE_PORTFOLIO_ID);
  }

  return true;
}

/**
 * Apply a saved strategy to either the active Live Portfolio or create a New Portfolio
 */
export function applyStrategyToPortfolio(
  strategy: SavedStrategy,
  targetMode: 'live' | 'new',
  newPortfolioName?: string,
  newPortfolioCapital = 1000000
): UserPortfolio {
  const weightStrategy = mapBacktestWeightToPortfolio(strategy.config.weightStrategy);

  if (targetMode === 'new') {
    const portfolioName = newPortfolioName?.trim() || `${strategy.name} Portfolio`;
    return createPortfolio(portfolioName, newPortfolioCapital, undefined, strategy);
  }

  // Apply to existing Live Portfolio
  const portfolios = getPortfolios();
  let livePortfolio = portfolios.find((p) => p.isLive || p.id === DEFAULT_LIVE_PORTFOLIO_ID);

  if (!livePortfolio) {
    livePortfolio = { ...DEFAULT_LIVE_PORTFOLIO };
  }

  const updatedLivePortfolio: UserPortfolio = {
    ...livePortfolio,
    appliedStrategyId: strategy.id,
    appliedStrategyName: strategy.name,
    updatedAt: new Date().toISOString(),
    allocation: {
      ...livePortfolio.allocation,
      topNStocks: strategy.config.portfolioSize,
      weightStrategy,
      maxPositionWeightPct: strategy.config.maxPositionWeightPct || 20,
      stopLossPct: strategy.config.stopLossPct,
      targetGainPct: strategy.config.targetGainPct,
    },
    strategyParams: {
      investmentMode: strategy.config.investmentMode ?? 'lumpsum',
      initialCapital: strategy.config.initialCapital,
      sipMonthlyAmount: strategy.config.sipMonthlyAmount,
      sipDayOfMonth: strategy.config.sipDayOfMonth,
      sipAnnualStepUpPct: strategy.config.sipAnnualStepUpPct,
      rebalanceCadence: strategy.config.rebalanceCadence ?? 'first_day_monthly',
      enforce52WHigh: strategy.config.enforce52WHigh ?? true,
      maxDistance52WHighPct: strategy.config.maxDistance52WHighPct ?? 15,
      retentionBufferRank: strategy.config.retentionBufferRank ?? 25,
      stopLossMode: strategy.config.stopLossMode ?? 'static',
      trailingRule: strategy.config.trailingRule ?? 'static',
      defensiveAssetType: strategy.config.defensiveAssetType ?? 'liquid_fund',
      defensiveCashYieldPct: strategy.config.defensiveCashYieldPct ?? 6.5,
      circuitBreakers: strategy.config.circuitBreakers
        ? JSON.parse(JSON.stringify(strategy.config.circuitBreakers))
        : undefined,
      weightStrategy: strategy.config.weightStrategy,
    },
    notes: `Active strategy updated to "${strategy.name}" (${strategy.metrics.isXirr ? 'XIRR' : 'CAGR'}: ${strategy.metrics.cagrOrXirr}%, Max DD: ${strategy.metrics.maxDrawdown}%).`,
  };

  const saved = savePortfolio(updatedLivePortfolio);
  setActivePortfolioId(saved.id);
  return saved;
}
