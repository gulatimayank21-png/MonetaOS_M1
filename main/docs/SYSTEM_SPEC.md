# System Specification & Architecture Guide

## 1. Executive Overview
**MonetaOS M1 / Nifty 500 Super-Trend Quant Engine** is an institutional-grade quantitative momentum screening, backtesting, and portfolio rebalancing platform. It evaluates the Nifty 500 universe across multiple lookback windows (1-Month, 3-Month, 1-Year), tracks 52-week high proximity, isolates sector tailwinds, and simulates long-term compounding strategies with daily automated price synchronization.

---

## 2. Core Quantitative Logic

### 2.1 Multi-Timeframe Super-Trend Filter & Strategy Blueprint
- **Canonical Strategy Specification**:
  - **Capital Ingestion**: Pure SIP at ₹25,000 / month with +10% annual step-up, ingested on the 1st of every month.
  - **Portfolio Architecture**: 10 Target Slots, 25% single-stock max position cap, Rank-Decay Tiered weighting ($1/\text{Rank}^{0.65}$).
  - **Retention Buffer**: Top 35 composite rank hysteresis to prevent unnecessary portfolio turnover and friction.
  - **52W Proximity**: $\le 15\%$ from 52-Week High ($\text{CMP} \ge 85\%$ of 52W High).
  - **Exit & Profit Policy**: No Stop Loss (0%), Profit Target: Let Run (Unconstrained super-compounders). Exits occur purely on momentum degradation (> Top 35) or macro circuit breaker activation.
  - **Rebalance Cadence**: Every Week — Wednesday close / Thursday open.
  - **Macro Circuit Breakers (Triple-Gate OR Logic)**:
    1. Benchmark Trend: NIFTY 500 < 200 SMA (DMA).
    2. Fear Gauge: India VIX > 30.
    3. Market Breadth: Exit < 40% above 50 EMA, Re-entry confirmed at $\ge 40\%$.
  - **Defensive Parking Vehicle**: GOLDBEES (Gold ETF) yielding historical safe-haven appreciation (~12% p.a. CAGR benchmark) during cash preservation regimes.
- **Ranking Engine**: Computes exact percentile and numerical rankings across all 500 constituents across three discrete lookbacks:
  - **1-Month Return ($R_{1M}$)**: Short-term breakout impulse (~21 trading days).
  - **3-Month Return ($R_{3M}$)**: Intermediate institutional accumulation (~63 trading days).
  - **1-Year Return ($R_{1Y}$)**: Macro secular trend strength (~252 trading days).
- **Percentile Thresholds**: Configurable at 10%, 15%, 20%, 25% (Canonical Overlap ★), 33%, or custom count (e.g. Top 50).
- **52-Week High Proximity Thresholds**: User-selectable proximity tolerances: $\le 5\%$, $\le 8\%$, $\le 10\%$, $\le 12\%$, and $\le 15\%$ (Default ★).
- **Retention Buffer (Rank Hysteresis)**: Selectable buffers: Top 10, Top 15, Top 20, Top 25, Top 30, Top 35 (Canonical & Optimal ★), Top 40, and Top 50.
- **Overlapping Winner Criterion**: A constituent qualifies if and only if:
  $$\text{Rank}_{1M} \le K \quad \land \quad \text{Rank}_{3M} \le K \quad \land \quad \text{Rank}_{1Y} \le K \quad \land \quad \left|\frac{\text{CMP} - 52\text{W High}}{52\text{W High}}\right| \le \text{ProximityThreshold}$$
  where $K$ is the cutoff threshold (e.g., Top 25% = Rank $\le 125$ out of 500).

### 2.2 Sector Tailwind Identification
A **Tailwind** denotes institutional sector-wide accumulation and leadership rather than single-stock anomalies.
- **Sector Momentum Scoring**:
  $$\text{Sector Score} = (\text{Active Winners} \times 10) + (\text{Macro Baseline Leaders} \times 4) + (\text{Sector Breadth \%} \times 0.5) + (\text{Avg Sector Momentum} \times 0.1)$$
- **Strict Qualification Rules**:
  1. **Top 3 Sectors Only**: At most, only the top 2–3 leading sectors across the universe can hold the Tailwind designation.
  2. **Minimum Concentration**: Must hold $\ge 2$ active winners under the current filter, or $\ge 20\%$ of total index winners, or $\ge 4$ high-conviction macro baseline leaders with $\ge 12\%$ sector breadth.

### 2.3 Composite Momentum Scoring
$$\text{Score} = (0.20 \times \text{Percentile}_{1M}) + (0.35 \times \text{Percentile}_{3M}) + (0.45 \times \text{Percentile}_{1Y}) + \text{ProximityBonus}$$

### 2.4 Multi-Factor Portfolio Sizing & ATR Volatility Weighting Models
To overcome the naive limitations of equal weighting ($1/N$) and mitigate portfolio drawdowns during momentum exhaustion phases, the quant engine and backtest simulator support dynamic, volatility-adjusted position weighting strategies:

#### Why ATR (Average True Range) is a Vital Factor:
High-momentum breakouts often exhibit elevated historical volatility and sudden tail whipsaws. Incorporating 14-day ATR% ($\text{ATR}_{14} / \text{Close}$) normalizes the risk contribution across high-beta momentum runners and smooth secular compounders:
- **Smooth Compounders** (low ATR%, high score) receive higher capital allocations due to steady trend persistence and minimal drawdown drag.
- **Volatile Runners** (high ATR%, high score) receive calibrated position sizes to prevent idiosyncratic whipsaws from damaging portfolio NAV.

#### Supported Strategies:
1. **ATR-Adjusted Momentum Parity (Recommended ★)**:
   $$\text{RawWeight}_i = \frac{(\text{Score}_i / 100)^{1.5}}{\max(0.8\%, \text{ATR\%}_i)} \times \frac{1}{\sqrt{\text{Rank}_i}} \times \text{TailwindMultiplier}_i$$
   Balances raw momentum leadership with normalized volatility risk and sector tailwinds.
2. **ATR Inverse Volatility (Pure Risk Parity)**:
   $$\text{RawWeight}_i = \frac{1}{\max(0.8\%, \text{ATR\%}_i)}$$
   Equalizes the dollar risk contribution across all portfolio constituents.
3. **Multi-Factor Conviction Weighted**:
   $$\text{RawWeight}_i = \left(\frac{\text{Score}_i}{100}\right)^2 \times \frac{1}{\sqrt{\text{Rank}_i}} \times \text{TailwindMultiplier}_i$$
   where $\text{TailwindMultiplier}_i = 1.25$ (+25% boost) if in an active institutional Tailwind sector.
4. **Composite Score Weighted ($S_i^3$)**: Sizes positions strictly by the cubic spread of normalized composite scores.
5. **Rank-Decay Tiered ($1/\text{Rank}^{0.65}$)**:
   - **Formula**:
     $$\text{RawWeight}_i = \frac{1}{\text{Rank}_i^{0.65}}$$
   - **Normalizing**:
     $$\text{NormalizedWeight}_i = \frac{\text{RawWeight}_i}{\sum_{j=1}^{M} \text{RawWeight}_j}$$
     where $M \le N$ is the number of currently qualifying stocks ($N = \text{Portfolio Slots}$).
   - **Interaction with Portfolio Slots & Max Cap**:
     - Automatically adapts to any number of qualified holdings (whether 3 stocks or 10 stocks).
     - If any stock exceeds the user-configured **Max Cap per Stock** (e.g. 20%), the excess weight is capped and iteratively redistributed across the remaining un-capped stocks in rank order.
6. **Tailwind-Dominant**: Overweights constituents in institutional leader sectors by up to 2.2x.
7. **Equal-Weight ($1/N$)**: Baseline benchmark for comparison.
8. **Risk Management & Position Caps**: Enforces single-stock maximum limits (e.g. 10%, 15%, 20%, 25%, 30%, 33%, 50%) across customizable portfolio slot counts (5, 8, 10, 15, 20, 25 slots) with 5-iteration proportional redistribution. All weighting strategies are unified across both the 10-Year Real Data Backtester and the Step 5 Portfolio Allocator.

### 2.5 Capital Ingestion Architecture (Lumpsum, Pure SIP & Hybrid Ingestion)
- **Investment Modes**:
  1. **Lumpsum Only**: Fixed initial corpus (e.g., ₹10 Lakhs) compounded over the full 10-year span.
  2. **Pure Recurring SIP**: Zero initial capital ($C_0 = 0$), ingesting a fixed monthly amount (e.g., ₹25,000/month) on a designated day of each month (e.g., Day 1). Ingested cash sits in liquid strategy cash and is systematically deployed into top-ranked momentum constituents during the next scheduled rebalance.
  3. **Hybrid Mode**: Combines starting base capital (e.g., ₹5 Lakhs) with ongoing monthly SIP contributions.
- **Annual Step-Up**: User-configurable percentage (e.g., +10% per year) applied automatically every January (e.g., Year 1: ₹25,000/mo, Year 2: ₹27,500/mo, Year 3: ₹30,250/mo).
- **Money-Weighted Performance (XIRR & MOIC)**:
  - Exact daily cash flow tracking: Outflows ($-\text{SIP}_t$) on injection dates, ending portfolio NAV ($+\text{NAV}_T$) at terminal date.
  - Solves for internal rate of return $r$ using Newton-Raphson:
    $$\sum_{k=0}^{P} \frac{F_k}{(1 + r)^{(t_k - t_0)/365.25}} = 0$$
  - **MOIC (Multiple on Invested Capital)**:
    $$\text{MOIC} = \frac{\text{Final Strategy Capital}}{\text{Total Invested Capital}}$$

### 2.6 Multi-Condition Macro Circuit Breakers & Market Breadth Re-Entry Hysteresis
To protect portfolio equity during market crashes, bear markets, and volatile sideways churn, the system incorporates modular macro circuit breakers with asymmetric exit and re-entry hysteresis:
1. **Benchmark Trend Breaker**: Exits to 100% Cash when Nifty 500 / Nifty 50 trades below key moving averages (100 EMA, 200 EMA, 200 DMA, 50 EMA, 50 DMA).
2. **India VIX Volatility Spike**: Exits when India VIX surpasses user thresholds (e.g., > 25 or > 30).
3. **Market Breadth Breakdown & Re-Entry Confirmation Gate**:
   - **Exit Threshold**: Liquidates active equity holdings into cash when the percentage of Nifty 500 stocks above 50 EMA (or 50 DMA, 200 DMA) drops below the exit threshold ($< 40\%, < 45\%, < 50\%, < 55\%$).
   - **Re-Entry Hysteresis Gate**: To prevent whipsaw during sideways markets where breadth fluctuates repeatedly around 40–45%, the engine requires breadth to confirm recovery by rising to or above a higher customizable Re-Entry Gate ($\ge 40\%, \ge 45\%, \ge 50\%, \ge 55\%$) before deploying cash back into equity.
   - **Multi-Rule Conjunction**: The re-entry gate is an *additional* confirmation constraint, not a standalone trigger; re-entry only occurs when the re-entry breadth threshold is met **AND** all other active macro conditions (Benchmark MA, VIX, etc.) are fully clear.
4. **20-Day Index Velocity Drop**: Catches rapid selloffs when Nifty 500 drops $> 6\%$ from its 20-day high.

### 2.6.1 Real-Time Circuit Breaker Monitoring & UI Display Policy
- **Persistent Macro Circuit Breaker Card**: A dedicated card is displayed **at all times** on both the primary dashboard and inside the Step 5 Portfolio Allocator. It displays:
  1. **NIFTY 500 Level vs 200 SMA (DMA) & 200 EMA**:
     - Explicitly displays **both** the live **N500 Index Level** (e.g. `22,840.55`) and the **200 SMA (DMA) Benchmark** (e.g. `23,019.67`), alongside the numerical point and percentage gap (`-179.12 pts / -0.78%`).
     - Aligns with the strategy moving average indicator specification (`200_DMA` / 200 SMA vs `200_EMA`). When the strategy specifies DMA, 200 SMA is the primary gate, and the card provides unambiguous transparency with both figures so the investor can independently verify the breach status.
     - Displays trend status (`FAILING (Below 200 SMA)` vs. `PASS (Above 200 SMA)`).
  2. **India VIX Level vs Gate**: Current volatility reading vs. threshold gate (e.g. 11.39 vs. 30.0 limit), indicating Calm/Normal vs. Spike Alert.
  3. **Market Breadth (% > 50 EMA)**:
     - Calculated across the **entire 500-constituent Nifty 500 universe** (e.g. ~62.4% / ~312 of 500 constituents above 50 EMA), never on a filtered subset of momentum winners.
     - Safeguarded with minimum universe size checks ($N \ge 100$) so filtered portfolio selections cannot artificially skew breadth to 100%.
     - Evaluates against the exit threshold ($< 40\%$ or $< 45\%$), confirming **HEALTHY / CLEAR (PASS)** status when participation is robust.
  4. **Macro Regime Indicator**: Live badge reflecting either "100% Equity Active (All Breakers Clear)" or "Defensive Cash Guard Active".
- **Conditional Suppression of 'Stop Loss & Target' Card**:
  - In institutional momentum strategies, positions are exited systematically on periodic rebalance dates when momentum ranks slip outside the retention buffer (e.g., Top 35 buffer hysteresis) rather than via arbitrary fixed prices.
  - When a portfolio's policy defines Stop Loss and Target Gain as "Not Applicable" (`stopLossMode === 'none'` or `stopLossPct <= 0` and `targetGainPct <= 0`), the "Stop Loss & Target" card in the Portfolio Allocator is suppressed.
  - In this state, the card grid cleanly reorganizes into 4 columns (Invested Outlay, Holdings & Tiers, Weight Spread, Circuit Breakers).
  - Allocation table headers and cells cleanly display `N/A (Buffer)` and `N/A (Trend Run)` instead of artificial target figures.

### 2.6.2 Portfolio Rebalancing Mandate & Exit Hysteresis Policy
- **Systematic Scheduled Cadence**: Rebalancing is strictly executed according to the portfolio's defined periodic schedule (e.g., Monthly on the 1st Trading Day of the Month, Weekly on Wednesday Close, Fortnightly, or Quarterly), avoiding misleading 'dynamic' terminology.
- **Retention Buffer Rank Hysteresis**: Existing positions are retained as long as they remain within the configured Retention Buffer Rank (e.g., Top 25 or Top 35 buffer). Positions are systematically exited on scheduled rebalance dates only when their relative momentum rank drops beyond the retention buffer rank, or when macro circuit breakers trigger defensive cash allocation. This eliminates turnover drag, execution slippage, and whipsaws.
- **Portfolio Allocator Footer Display**: The Portfolio Allocator footer reflects this explicit mandate dynamically for the active portfolio, stating the scheduled cadence label, the retention buffer rank, and systematic exit conditions.

### 2.6.3 Defensive Asset Allocation During Macro Circuit Breaker Lockouts
- **Defensive Capital Preservation UI Mandate**: When a macro circuit breaker is triggered (e.g. NIFTY 500 < 200 SMA), the Portfolio Allocator modal (`PortfolioBuilderModal`) systematically locks out single-stock equity buying (0.0% single-stock exposure) and allocates 100% of the investor's total capital into the active portfolio's designated defensive asset (e.g., Gold ETF / GOLDBEES, Liquid ETF / LIQUIDBEES, Fixed Deposit, or Pure Cash).
- **Execution Order Table in Defensive Regime**:
  - The default view displays the **Active Execution Order Table** with the defensive instrument (e.g., GOLDBEES), live CMP, exact order units, total allocated INR, return/yield profile, and an "ACTIVE BUY ORDER" status badge.
  - The Capital & Conviction Strategy Cards adapt to reflect: Defensive Outlay (100% in Defensive Asset), Safe Haven Holdings (units & CMP), Single-Stock Exposure (0.0% Equity / Drawdown Shield Active), and the Circuit Breakers status card.
- **Standby Equity Watchlist View**:
  - Investors can toggle to the "Standby Equity Watchlist" mode to preview the momentum stocks queued for re-entry once the benchmark recovers above the 200 SMA.
  - A prominent notification banner alerts the investor that the momentum stocks are currently on standby and single-stock buys must not be executed while the breaker is active.
- **Defensive Asset Selector**:
  - A quick asset switcher in the defensive regime banner allows the user to switch the defensive vehicle directly in the portfolio modal between Gold ETF (GOLDBEES), Liquid ETF (LIQUIDBEES), Fixed Deposit, or Pure Cash.
- **Order Basket & CSV Generation**:
  - "Copy Order Text" and "Download Allocation CSV" dynamically adjust: copying the defensive order details (e.g., BUY GOLDBEES, units, limit price) and downloading a dedicated defensive allocation CSV with 100% weight assigned to the defensive asset.
- **Footer Rebalancing Mandate**:
  - The footer dynamically highlights the triggered circuit breaker and reinforces that 100% of capital is directed into the defensive safe haven until benchmark recovery.
- **Component Lifecycle & Hook Architecture**:
  - All state hooks (`useState`), circuit breaker evaluations (`useMacroCircuitBreakers`), and quote subscription effects (`useEffect`) in `PortfolioBuilderModal` are declared unconditionally at the top of the component with lazy state initializers, ensuring strict adherence to the React Rules of Hooks. The visibility guard (`if (!isOpen) return null;`) is evaluated immediately before JSX DOM rendering to guarantee identical hook call counts across open and closed states.

### 2.7 Idle Cash & Defensive Asset Deployment (Yield During Cash Phases & Opportunity Cost Offset)
To eliminate cash drag during macro circuit breaker lockouts (100% Cash) or open portfolio slots, the backtest simulator models realistic yield accretion and real asset price progression on idle capital:
- **Asset Class Options**:
  1. **Liquid Funds / Arbitrage Mutual Funds (LIQUIDBEES)**: Real daily historical returns and dividend yield from LIQUIDBEES / money market instruments with exact dates overlap (~6.5% p.a. baseline compounding).
  2. **Fixed Deposits (FD)**: Benchmark at 6.5% p.a. fixed rate (1-Year Bank Term Deposit / High-grade senior corporate debt).
  3. **Domestic Gold ETF (GOLDBEES)**: Actual historical daily OHLCV market prices and NAV progression from GOLDBEES with exact date-by-date overlap during cash preservation phases (with historical annual TRI fallback for pre-ETF dates / ~12% p.a. long-term INR CAGR benchmark). In UI strategy receipts, this is formatted as `Gold ETF (GOLDBEES) (Real NAV / ~12% p.a. Hist. CAGR)` rather than a fixed yield to accurately reflect capital market price action.
  4. **Pure Idle Cash**: 0.0% p.a. (Trading ledger baseline for measuring unhedged cash drag).
  5. **Custom Yield Rate**: Configurable between 0% and 30% p.a.
- **Daily Compounding & Market Return Mechanics**:
  - **Gold ETF**:
    $$\text{DailyReturn}_t = \frac{\text{GOLDBEES}_t - \text{GOLDBEES}_{t-1}}{\text{GOLDBEES}_{t-1}}$$
    $$\text{DailyYield}_t = \text{Cash}_t \times \text{DailyReturn}_t$$
  - **Liquid Funds / Fixed Deposit / Custom Rate**:
    $$\text{DailyYield}_t = \text{Cash}_t \times \left( (1 + \text{AnnualRate})^{1/252} - 1 \right)$$
- **Visual Asset & Cash Exposure Analysis**:
  - Dedicated stacked area chart tab: **"Cash & Asset Exposure (Equity vs Cash %)"** tracking daily active equity allocation vs. defensive cash buffer.
  - Tracks total days in defensive cash, percentage of timeline in 100% cash, average cash exposure percentage, and cumulative defensive interest/capital gains generated.

---

## 3. Data Pipeline & Nightly Synchronization

### 3.1 Proactive Database Version Discovery & Automatic Client Bootstrap
- **Target Baseline Release**: Automatically discovers the latest release tag (e.g. `v2.1.0`) directly on initial app startup via `/api/database/latest-release-info` and GitHub Releases API.
- **Proactive Version Check on Startup**:
  - Whenever the application loads (on mobile or desktop), `useHistoricalDataSync` queries the remote release metadata before completing warmup.
  - If the locally cached SQLite DB version in IndexedDB does not match the latest remote release tag, the app automatically triggers a background download and decompression of the new database archive.
  - After downloading and mounting the latest SQLite base archive, the worker automatically pulls subsequent EOD deltas (`/api/database/latest_deltas.json`) and upserts new candles into `stock_daily` and `macro_daily`.
- **Cache Invalidation & Storage Upgrade**: Evaluates `moneta_db_version` and IndexedDB version tags. If outdated, local storage is purged and cleanly re-seeded.
- **Decompression Engine & WASM Initialization**: Uses high-performance WebAssembly/JavaScript decompressor `fflate` (`unzipSync`) inside the Web Worker to extract `nifty500_historical.db`, then initializes `sql.js` using the locally bundled version-matched `sql-wasm-browser.wasm` asset (`?url` import, with timeout-guarded version-matched CDN fallback) to avoid WASM/JS binary drift.
- **Strict EOD Signal & Last-Close Display Lock**: All three primary tabs (**Portfolio Ledger**, **Strategy Cockpit**, and **Momentum Universe**), including all qualification gates (Triple Overlap + 52-Week High proximity), composite scores, ranks (`1..N` excluding `GOLDBEES`/`LIQUIDBEES`), Macro Circuit Breakers (`macro_daily` Nifty 500 vs. 200 SMA / 100 EMA, India VIX > 30, and `daily_ohlcv` Market Breadth `% >= 50 EMA` / `50 DMA` / `200 DMA` with zero heuristic or hardcoded breadth fallbacks), portfolio holding valuations, and default staging order execution prices operate strictly off finalized SQLite EOD closes (`lastClose` / `MAX(trade_date)`). Automatic startup and recompute flows do not fetch live intraday CMP feeds (`/api/live-quotes-batch`), eliminating price drift and intraday confusion.
- **Immutable Rebalance Staging Snapshot & EOD Sizing**: `generateRebalanceOrders` sizes `targetShares`, `deltaQty`, and default `executionPrice` strictly from finalized EOD `lastClose`, while `StrategyCockpitView` + `RebalanceStagingGrid` treat the persisted `localStorage` staging batch as an immutable execution snapshot (`Locked EOD Snapshot • <MAX(trade_date)>`) that never recalculates across partial fills unless the user explicitly resets (`Generate New Cycle / Reset`) or manually edits fill prices/capital before executing fills.
- **Portfolio Ledger Sync Safety (`MultiPortfolioStore`)**: Local ledger saves inside `MultiPortfolioStore` do not re-emit `moneta_ledger_updated`, and the `moneta_ledger_updated` listener uses a re-entrancy guard and cloud-only sync (`syncLedgerToCloud`) to prevent recursive event-loop stack overflows.
- **One-Click Recompute Pipeline (`recomputeLatestDB`)**: Users can trigger the "Recompute on Latest DB" button in the `DataFreshnessBar` or header at any time to verify release parity, force-fetch pending EOD deltas (`force: true`), and recalculate multi-timeframe universe momentum rankings anchored strictly to EOD `lastClose` in a single unified flow.
- **Merged SQLite Database Export (`EXPORT_DB` / `scripts/export_merged_db.ts`)**:
  - **In-App Browser Export**: `dbWorker.ts` handles the `EXPORT_DB` request by exporting the live in-memory `sql.js` database (`dbInstance.export()`—containing the baseline release merged with all synced EOD deltas, `macro_daily`, `nifty500_active_constituents`, `corporate_action_alerts`, and Yahoo/backfill heals) and transferring a sliced `ArrayBuffer` via `exportMergedDatabase()` (`useHistoricalDataSync.ts`) and `exportAndDownloadMergedDb()` (`src/utils/dbExport.ts`). One-click `"Download .db"` / `"Download Merged .db"` buttons are exposed in `DatabaseUploadModal.tsx`, `DataFreshnessBar.tsx`, and `BacktestSimulatorModal.tsx`.
  - **CLI Export Script**: `scripts/export_merged_db.ts` (`npm run export:db`) downloads the latest baseline release archive, extracts it, runs `syncLatestDeltas(..., { force: true })` plus direct Yahoo Finance gap healing for any remaining gapped active constituents, and writes the standalone merged `.db` file to `data/nifty500_historical_merged.db` (or `--out <path>`).
- **IST Timezone-Aware Delta Freshness Pre-Check (`deltaSyncService.ts`, `syncScheduleUtils.ts`, `indexedDbStorage.ts`)**:
  - **Gate 1 — Zero-Network IST Date Check**: On startup/refresh, `getExpectedLatestTradingDateIST()` deterministically evaluates `Asia/Kolkata` (`UTC+05:30`, immune to browser local timezone/DST) with the 18:30 IST Bhavcopy publication cutoff and weekend rollback (Saturday/Sunday and Monday pre-18:30 IST roll back to Friday). If both `daily_ohlcv` (`MAX(trade_date)`) and `macro_daily` (when populated) already reach or exceed `expectedLatestTradingDate`, remote `latest_deltas.json` fetching is skipped entirely.
  - **Gate 2 — Lightweight `HEAD` ETag / Last-Modified Check**: When the local DB lags `expectedLatestTradingDate` (e.g., on an NSE market holiday or before a delayed sync), `syncLatestDeltas` checks persisted `delta_sync_meta` in IndexedDB (`MonetaHistoricalDB`) and issues a lightweight `HEAD` request (direct + `/api/database/proxy-delta` `HEAD` fallback). If `ETag` or `Last-Modified` is unchanged, the multi-MB JSON payload download is skipped. Manual recomputes pass `force: true` to bypass both gates.
  - **Release Info Caching**: `/api/database/latest-release-info` caches GitHub release discovery for 15 minutes with a 4-second timeout guard (`useHistoricalDataSync` also applies a 4-second abort timeout) so page refreshes do not stall on upstream API latency.

### 3.2 Macro Daily Ingestion (`macro_daily`)
- **Schema**:
  ```sql
  CREATE TABLE IF NOT EXISTS macro_daily (
      trade_date TEXT NOT NULL,
      index_name TEXT NOT NULL,
      open REAL,
      high REAL,
      low REAL,
      close REAL,
      volume REAL,
      PRIMARY KEY (trade_date, index_name)
  );
  CREATE INDEX IF NOT EXISTS idx_macro_daily_date ON macro_daily(trade_date);
  CREATE INDEX IF NOT EXISTS idx_macro_daily_index ON macro_daily(index_name);
  ```
- **Direct Macro Binding**: NIFTY 50, NIFTY 500, INDIA VIX, GOLDBEES, and LIQUIDBEES historical series are queried directly from `macro_daily`, replacing synthetic index estimation with real exchange data.
- **Daily EOD Delta Synchronization**: Ingests delta feeds containing both individual stock candles and daily `macro_data` points with atomic upserts into SQLite.
- **Official Nifty 500 Constituent Sync & Yahoo Ex-Date Auto-Heal (`scripts/sync_bhavcopy.py`, `deltaSyncService.ts`, `breadthUniverse.ts`)**:
  - `scripts/sync_bhavcopy.py` pulls NSE's `ind_nifty500list.csv` daily (retaining `public/nifty500_constituents.json` on transient NSE blocks) and publishes `nifty500_constituents` in `latest_deltas.json`, stored in SQLite's `nifty500_active_constituents` table.
  - `dbWorker.ts` (`computeLatestMetricsFromDb`) and `macroIndicators.ts` (`buildMacroDailyTimeline`) resolve Market Breadth strictly across active Nifty 500 constituents (priority: `nifty500_active_constituents` → point-in-time `index_universe_history` → `INITIAL_NIFTY500_STOCKS`), excluding rotated-out historical stocks from the denominator so breadth accurately reflects the 500-stock index.
  - `scripts/sync_bhavcopy.py` also classifies NSE `corporate_alerts.json` (`SPLIT`, `BONUS`, `DEMERGER`, `MERGER`) with ISO `ex_date_iso` and, 1+ days after an `ex_date` (or upon new Nifty 500 constituent addition), fetches split-/bonus-adjusted 5-year OHLCV history from Yahoo Finance into `refresh_symbols`. Additionally, it compares active Nifty 500 constituents against `scripts/base_db_covered_symbols.json` (plus corporate action ex-dates since the base DB cutoff) and publishes persistent `public/backfill_histories.json` so re-inducted or newly added stocks (such as `STLTECH`) heal even if a user missed the 1-day rebalance window. `deltaSyncService.ts` atomically replaces historical candles up to `maxYahooDate` while preserving any newer post-ex-date Bhavcopy candle, persists alerts in `corporate_action_alerts`, and auto-heals gapped active constituents via `backfill_histories.json` or `/api/database/yahoo-history` (tracking attempts in SQLite `backfill_sync_log`).
- **Calendar-Anchored Lookbacks, Broad-Universe EOD Session & History Continuity Guards (`candleMetrics.ts`, `dbWorker.ts`, `quantEngine.ts`, `realDataBacktestEngine.ts`)**:
  - `resolveBroadUniverseSessionDate` (and `getUniverseBaselineMaxDate` in `deltaSyncService.ts`) resolve the active EOD session date as the latest `trade_date` covered by `>= 100` active constituents (rather than `MAX(trade_date)`), preventing a small subset of Yahoo-backfilled tickers from advancing `globalMaxDate` ahead of NSE Bhavcopy and shrinking Market Breadth to `N/27` (`0.0%`). `sync_bhavcopy.py` and `deltaSyncService.ts` also clamp Yahoo backfill candles to `<= maxBhavcopyDate`.
  - `computeUniverseCandleMetrics` / `computeSymbolHorizonMetrics` resolve 1M (`-30d`), 3M (`-91d`), 1Y (`-365d`), and trailing 52W High/Low windows strictly by **calendar date** (binary search on `trade_date`) rather than raw array-index offsets (`len - 22`, `len - 64`, `len - 253`).
  - Constituents with stale last candles (`> 7` days behind universe `MAX(trade_date)`), insufficient trailing 365-day density (`< 150` sessions), or missing/gapped 1M/3M/1Y anchors are flagged `hasIncompleteHistory: true` (`historyGapReason`), ranked below complete-history stocks (`compositeMomentumScore = 0`), displayed with an `Incomplete 1Y` badge in `StockTable.tsx`, and excluded from Momentum Universe qualification (`isOverlappingWinner = false`). `realDataBacktestEngine.ts` enforces matching calendar-span bounds on `21d`/`63d`/`252d` lookbacks so re-inducted tickers cannot bridge multi-year gaps.

---

## 4. UI Architecture & Components

- **Unified Cross-Tab Data Loader Overlay (`App.tsx` & `Header.tsx`)**: Across all three primary views (**Portfolio Ledger**, **Strategy Cockpit**, and **Momentum Universe**), while SQLite WASM warmup, database download, delta synchronization (`isSyncingDeltas`), EOD metric hydration (`appliedMetricsRef !== latestComputedMetrics`), or cloud portfolio loading (`isPortfolioLoading`) is in progress—both on initial load/refresh and during manual Sync/Recompute—the main workspace renders a frosted-glass loader overlay (`#app-data-loader-overlay`) with phase-specific progress messaging and replaces stale `Header` holdings/winner count badges with loading spinners, preventing premature displays of stale holdings, rebalance orders, or stock rankings before finalized EOD and cloud data arrive.
- **`StockTable.tsx`**: High-density interactive universe view anchored strictly to finalized EOD `Last Close (₹)` with multi-timeframe sorting, visual momentum badges, 52W proximity indicators, Sector Tailwind tags, and upcoming corporate action highlights (`CorporateActionBadge` + alert strip).
- **`CorporateActionsView.tsx` & Cross-Tab Corporate Action Highlighting**:
  - Dedicated 4th navigation tab (`Corp Actions` in `Header.tsx` with live badge count and amber alert state when held or filtered momentum stocks have upcoming actions) presenting upcoming and recently adjusted Splits, Bonuses, Mergers, and Demergers filterable by scope (`N500 & Portfolio`, `My Portfolio`, `Momentum Universe`, `Nifty 500`, `All NSE`), timing, and action type.
  - Inline amber row highlights and `CorporateActionBadge` pills across **Portfolio Ledger** (`PortfolioLedgerView.tsx`), **Strategy Cockpit** (`StrategyCockpitView.tsx` Qualified Universe cards & `RebalanceStagingGrid.tsx` pending orders), and **Momentum Universe** (`StockTable.tsx`).
- **`QuantFilters.tsx`**: Filter controls for percentile thresholds, absolute counts, 52W high proximity tolerance, and sector isolation.
- **`MetricCards.tsx`**: Top-level quant statistics summarizing overlapping count, average returns across timeframes, and dominant sector tailwind.
- **`BacktestSimulatorModal.tsx`**: Multi-year historical simulation engine calculating CAGR, Sharpe ratio, Max Drawdown, monthly returns heatmap, live Web Worker simulation execution, and trade transaction logs with clean real-data controls, as well as direct Save Strategy and Apply to Portfolio actions.
- **`PortfolioBuilderModal.tsx`**: Equal-weight / risk-parity portfolio constructor with multi-portfolio switching, custom portfolio creation, saved strategy loading, applied strategy badge inspection, rebalancing rules, and order basket / CSV export capabilities.
- **`SaveStrategyModal.tsx`**: Modal dialog allowing users to save backtested configurations with custom names, notes, and automatically captured performance metrics.
- **`ApplyStrategyModal.tsx`**: Deployment modal enabling users to apply any saved strategy to either their Live Portfolio or a newly provisioned custom portfolio with custom initial capital.
- **`SavedStrategiesListModal.tsx`**: Comprehensive strategy library modal with sorting, deletion, one-click load back into the Backtester, and one-click deployment into the Portfolio Allocator.

---

## 5. Strategy Persistence & Portfolio Deployment Architecture

### 5.1 Storage Layer & Data Schemas
Strategy and portfolio states are persisted client-side using validated localStorage schemas:
- **Storage Keys**:
  - `moneta_saved_strategies_v1`: Array of `SavedStrategy` objects.
  - `moneta_user_portfolios_v1`: Array of `UserPortfolio` objects.
  - `moneta_active_portfolio_id_v1`: ID of the currently selected portfolio (defaults to `'default_live'`).

### 5.2 `SavedStrategy` Interface
```typescript
interface SavedStrategy {
  id: string;
  name: string;
  description?: string;
  createdAt: string;
  updatedAt: string;
  config: BacktestConfig;
  metrics: {
    cagrOrXirr: number;
    isXirr: boolean;
    maxDrawdown: number;
    sharpeRatio: number;
    winRatePct: number;
    calmarRatio?: number;
    totalTrades?: number;
  };
}
```

### 5.3 `UserPortfolio` Interface & Strategy Bridge
```typescript
interface UserPortfolio {
  id: string;
  name: string;
  isLive: boolean; // 'default_live' cannot be deleted
  createdAt: string;
  updatedAt: string;
  appliedStrategyId?: string;
  appliedStrategyName?: string;
  allocation: PortfolioAllocation;
  strategyParams?: {
    investmentMode?: InvestmentMode; // 'lumpsum' | 'sip' | 'hybrid'
    initialCapital?: number;
    sipMonthlyAmount?: number;
    sipDayOfMonth?: number;
    sipAnnualStepUpPct?: number;
    rebalanceCadence?: RebalanceCadence; // 'first_day_monthly' | 'last_day_monthly' | 'weekly_wednesday'
    enforce52WHigh?: boolean;
    maxDistance52WHighPct?: number;
    retentionBufferRank?: number;
    stopLossMode?: StopLossMode;
    trailingRule?: string;
    defensiveAssetType?: DefensiveAssetType;
    defensiveCashYieldPct?: number;
    circuitBreakers?: CircuitBreakerConfig;
    weightStrategy?: BacktestWeightStrategy;
  };
  notes?: string;
}
```

### 5.4 Macro Circuit Breakers & Market Breadth Rules
- **Multi-Factor Trigger Logic**: Configurable as `OR` (exit if any breaker triggers) or `AND` (exit only if all configured breakers trigger simultaneously).
- **Constituent Rules**:
  1. **Benchmark Trend**: NIFTY 500 Close $< 200$ EMA or DMA.
  2. **Macro Volatility**: India VIX $> 30$ (or custom threshold).
  3. **Market Breadth Health**: Percentage of universe stocks above their 50-day EMA:
     - **Exit Trigger**: Triggers defensive cash transition when breadth $< 40\%$ (configurable threshold).
     - **Re-entry Criterion**: Liquidates defensive cash and re-enters equities only when breadth recovers to $\ge 40\%$.
- **Defensive Parking**: Liquidates equities to 100% defensive cash yielding institutional overnight / liquid fund returns (e.g., 6.5% p.a.) until recovery conditions are met.

### 5.5 Zero-Dropped-Field Strategy Lifecycle & Auditable Receipts
To eliminate any ambiguity and ensure 100% confidence for real capital deployment, the system maintains strict parameter symmetry across the entire lifecycle:
1. **Save Strategy Modal ("Verified Configuration Receipt")**:
   - Displays an itemized checklist of all active choices before persistence:
     - Inflow Mode: Explicitly flags SIP (amount, date, step-up), Lumpsum, or Hybrid.
     - Review Cadence: Explicitly flags Weekly (Wednesdays) vs. Monthly (1st or Last day).
     - 52-Week High Proximity: Explicitly shows enforced tolerance (e.g. $\le 15\%$) or Disabled.
     - Circuit Breakers: Granularly lists each active trigger condition (N500 $< 200$ EMA, VIX $> 30$, Market Breadth $< 40\%$) and the re-entry threshold ($\ge 40\%$).
     - Position Sizing & Retention Buffer: Number of stocks, stop-loss mode, trailing rules, and buffer cutoffs.
2. **Apply Strategy Modal ("Parameters Being Deployed")**:
   - Presents a pre-flight deployment receipt verifying that zero fields are omitted when binding to Live or creating a new portfolio.
3. **Saved Strategy Library Modal ("Full Recipe Drawer")**:
   - Each card displays structured badges (SIP amount, weekly/monthly cadence, 52W proximity, and circuit breaker logic) with an expandable recipe drawer for deep verification.
4. **Portfolio Allocator ("Active Strategy Profile")**:
   - Persistent banner displaying active badges for Inflow Mode, Review Schedule, 52W Filter, and Circuit Breaker logic with an interactive "Audit Recipe" drawer and one-click strategy switching.

---

## 6. Moneta OS Two-View Architecture & Manual Rebalance Reconciliation

### 6.1 Platform Philosophy: Non-Broker-Integrated Quant Workflow
Moneta OS is architected specifically for retail and family-office quantitative traders operating in non-broker-integrated regimes. Recommendations and signals are generated 100% programmatically via quantitative momentum algorithms, but order execution is reconciled manually to maintain complete human auditability, avoid unauthorized exchange API access, and accommodate Indian depository participant (DP) mechanics:

1. **View 1: Portfolio Ledger & Holdings Management**:
   - **Institutional Top Metrics Bar**:
     - Total Portfolio Value: Holdings market value + available cash buffer.
     - Net Invested Capital: Cumulative cash deposited minus withdrawals.
     - Unrealized P/L: Absolute ₹ amount and percentage return across active holdings.
     - Realized P/L: Lifetime realized gains/losses from completed trade exits.
     - Idle Cash Reserve: Capital available for deployment (including funds parked in overnight liquid / gold instruments).
   - **Cash Reserve Management & Pure SIP Capital Customization**:
     - Default starting capital reset to ₹0 for Pure SIP portfolios, preventing false initial lump-sum distortions in Net Invested and Idle Cash calculations.
     - **Capital Customization & Adjustment Modal (`CapitalCustomizationModal`)**: Allows users to set their exact starting capital / cash reserve, deposit monthly SIP tranches (with quick presets ₹25K, ₹50K, ₹1L), or log capital withdrawals with immediate recalculation of Net Invested and Idle Cash metrics.
     - **Clean Slate Wipe & Custom Reset**: Allows full wipe of false/dummy transactions and sets the starting available cash to user preference (defaulting to ₹0 for Pure SIP).
   - **Interactive Active Holdings Grid & Multi-Lot Management**:
     - Real-time columns: Ticker & Instrument (with resolved Nifty 500 Sector and purple **Tailwind** indicator badge when the holding's sector holds an active institutional Tailwind), sortable **Rank (≤35)** column, Entry Date, Shares/Qty, Avg Cost (₹), CMP & Value (₹), Allocation Weight (%), Unrealized P/L (₹ and %), Day's Change (%), and Actions.
     - **Live Momentum Rank & Top 35 Retention Buffer Tracking (`evaluateUniverseMomentum`)**: Every equity holding displays its exact current Nifty 500 composite momentum rank (100% synced with the Momentum Universe tab and Strategy Cockpit) alongside its Composite Score and color-coded Top 35 Retention Buffer zone (`Top 10` for #1–#10, `Buffer Safe` for #11–#25, `Near #35` watch for #26–#35, and `Exit (>35)` alert for > #35; `GOLDBEES` is marked `Safe Haven`). Both rank/buffer status and Sector Tailwind badges render in desktop rows, mobile stacked cards, and exported Holdings CSV files.
     - Inline edit triggers for rapid quantity and buy price adjustments post-fill.
     - **Lot-Level Breakdown Drawer**: Expandable drawer per holding to review every purchase lot (e.g. 2 shares at ₹13,000, 2 shares at ₹12,000, 3 shares at ₹12,800) with lot date, cost basis, current market value, unrealized P&L per lot, and blended average recalculation.
     - **Add Lot / Position Dialog & Ticker Auto-Suggestion Engine (`TickerAutocompleteInput`)**:
       - Multi-source combobox auto-suggesting candidates across:
         1. **Nifty 500 Constituents**: All 500 NSE index stocks with live CMP, sector, and cap category.
         2. **Active Portfolio Holdings**: Current positions with shares held badge.
         3. **Safe Haven & Liquid ETFs**: `GOLDBEES` and `LIQUIDBEES`.
       - High-speed substring search matching both Ticker and Company Name with keyboard navigation (↑/↓, Enter, Tab, Esc).
       - One-click auto-fill for ticker, company name, asset class, and live CMP fill price.
     - Sell / Partial Exit dialog: Log full or partial position liquidations with FIFO lot depletion, realized gain calculation, and automatic return of capital to Idle Cash.
   - **Full Chronological Tradebook & Audit Trail Tab**:
     - Complete transaction history recording every Buy (Initial & Add Lots), Sell / Trim, Cash Deposit, and Cash Withdrawal.
     - Filterable by transaction type (BUY, SELL, DEPOSIT, WITHDRAWAL) and ticker symbol.
     - Downloadable **Tradebook CSV** export for tax reporting, broker reconciliation, and offline audit.
   - **Realized Gains / Closed Trades Ledger (Collapsible Drawer & Sub-Tab)**:
     - Permanent historical audit of all closed trades with exit date, holding period in days, realized gain (₹ and %), and exit reason (Manual Exit, Rebalance Signal, Defensive Cut).
   - **Ledger JSON State Backup & Restore**:
     - Export full portfolio state (holdings, lots, closed trades, idle cash, deposits) as formatted JSON for disaster recovery or cross-device transfer.
     - Full JSON validation and restore engine.

2. **View 2: Strategy Cockpit & Wednesday Rebalance Workflow**:
   - **Real-Time Macro Telemetry HUD**: Live market regime monitoring using `useMacroCircuitBreakers`:
     - **Benchmark Trend**: Nifty 500 Level vs 200 SMA (DMA) (`N500 < 200 SMA`).
     - **Fear Gauge**: India VIX vs Gate (`VIX > 30`).
     - **Market Breadth Health**: Percentage of constituents in the active 500-stock Nifty 500 universe (`nifty500_active_constituents` → `index_universe_history` → baseline) trading above their 50-day EMA (`Exit < 40%`, `Re-entry confirmation >= 40%`), excluding rotated-out historical symbols from `daily_ohlcv` so breadth is evaluated strictly on the Nifty 500 index with minimum universe checks ($N \ge 100$).
   - **Strategy Architecture Matrix & Context-Aware Rebalancing Engine**:
     - Visualizes the 4 immutable pillars:
       1. Universe & Trend Invariance (Nifty 500, 1M ∩ 3M ∩ 1Y Super-Trend, 52W Proximity $\le 15\%$).
       2. Pure Systematic SIP & Weekly Wednesday Cadence (₹25,000/mo on 1st with +10% annual step-up; Wednesday mid-week rebalance).
       3. Rank-Decay Tiered Sizing ($W_i = 1 / \text{Rank}^{0.65}$, 10 slots, 25% single stock cap, Top 35 rank retention buffer).
       4. Idle Cash & Defensive Parking (GOLDBEES yield generation during defensive regimes).
     - **Contextual Recommendation Engine & Dynamic Mode Specialization**:
        - **Unified Momentum Ranking Parity (`rankMomentumUniverse`)**: Both the **Momentum Universe** tab and the **Strategy Cockpit** evaluate the Nifty 500 equity universe using the exact same multi-timeframe Super-Trend engine (`calculateUniverseMetrics`), prioritizing strict 1M ∩ 3M ∩ 1Y overlapping winners within 52W High proximity ($\le 15\%$), ordered by `compositeMomentumScore` descending (tie-broken by `return1Y` and `return3M`), with `GOLDBEES` excluded from equity slots. Active Top 10 target leaders are never falsely flagged for exit, and the Top 35 Retention Buffer always evaluates each held stock's true composite momentum rank (never raw constituent file order).
        - **Defensive Capital Preservation Regime (Macro Circuit Breaker Active / Red - Single Row GOLDBEES Default)**: If any macro gate is breached (Nifty 500 < 200 SMA, India VIX > 30, or Market Breadth < 40%), single-stock equity buying is strictly locked out (0% single-stock exposure). By default, the Rebalance Staging Grid displays **strictly a single row** for `GOLDBEES` (Gold ETF) with a dedicated `PARK TO GOLDBEES` signal consuming 100% of the active capital (e.g. ₹25,000 starter/SIP capital) to protect principal. Users can optionally click "Simulate Stock Allocation" to preview hypothetical stock distributions without affecting the defensive safe-haven execution default.
       - **Mode 1: Starter Portfolio Setup (0 Holdings / ₹0 Portfolio - Bull Regime)**: When portfolio valuation is ₹0 (fresh start) and macro gates are clear, the system asks how much starting capital the user wants to invest and computes optimal entry recommendations across the Top 10 momentum leaders weighted by Rank-Decay sizing ($W_i = 1 / \text{Rank}^{0.65}$).
       - **Mode 2: Existing Portfolio Rebalance vs. Rebalance + New Capital (No 1st Wednesday SIP Assumption)**: For active portfolios, the Strategy Cockpit explicitly asks *"Do you want to invest more money in this rebalance?"* with **No — Rebalance Existing** selected by default (evaluating strictly against existing holdings + available cash, with zero automatic SIP assumptions). If the user selects **Yes — Add New Capital**, an inline *"How much?"* selector (₹25k, ₹50k, ₹100k presets + custom ₹ input with Apply) adds that exact amount to the rebalance capital base and updates all target weights, share counts, and cash preview figures in real time.
       - **Mode 3: Weekly Rebalance Audit (Bull Regime — Strictly Cash-Conserving)**: Audits active holdings against the Top 35 Retention Buffer (by true momentum rank), signals full exits for breached positions (> Top 35), isolates capital locked in retained Rank #11–#35 holdings and unsold `GOLDBEES` so it is never double-counted into Top 10 buys, trims overweight Top 10 leaders first to establish exact spendable cash (`availableCash + additionalCapital + sellProceeds + trimProceeds`), skips unheld Top 10 stocks whose single-share price exceeds their target slot allocation (redistributing their weight across affordable Top 10 leaders within the 25% cap with an inline Budget Guard notice), and strictly caps all buys and scale-ups within spendable cash so **Projected Cash After Rebalance $\ge 0$** (and **Net Cash Flow $\ge 0$** whenever rebalancing with ₹0 available cash and ₹0 added capital).
     - **Interactive Rebalance Capital Prompt Toolbar**:
       - Explicit **No — Rebalance Existing** / **Yes — Add New Capital** toggle (defaults to **No** for active portfolios; zero calendar-based 1st Wednesday SIP assumptions).
       - Conditional **"How much?"** input with quick preset chips (₹25k, ₹50k, ₹100k), custom ₹ numeric input, and Apply button.
       - Dynamic cash preview reflecting Projected Cash After Rebalance alongside Starting Cash + New Capital.
   - **Wednesday Rebalance Staging Grid & Scheduled UI Lifecycle**:
     - **Portfolio-Scoped Reactive Reconciliation**: Staging queue state is scoped per portfolio (`moneta_staging_rebalance_orders_v2_<portfolioId>`) and reactively reconciles `Pending Confirmation` recommendations whenever portfolio holdings, available cash, live universe rankings, macro regime, or SIP settings change, while preserving legitimately `Executed` fills and still-valid `Skipped / Circuit Locked` retry orders for that portfolio.
     - **Automated Test Data Purge**: `loadStagingOrders(portfolioId?)` automatically detects and purges legacy mock staging data on startup to prevent stale mock recommendations from cluttering user portfolios.
     - **Early Rebalance Preview Trigger**: Provides an explicit "Run Early Rebalance Preview" action allowing users to calculate and stage real-time recommendations on-demand ahead of Wednesday.
     - **Clear Staging Queue**: Allows one-click resetting back to the clean Wednesday scheduled state (`clearStagingOrders(portfolioId?)`).
     - **Execution Failure & Circuit Handling**: If an order fails due to *Upper Circuit Hit* (cannot buy), *Lower Circuit Hit* (cannot sell), *Insufficient Cash*, or *Manual Override*, the order is tagged with the failure reason and segregated into the persistent **Pending / Retry Queue**.
     - **Multi-Day Retry Queue ("Retry Today")**: Incomplete and circuit-locked orders persist in localStorage across days. On subsequent trading days (Thursday, Friday, Monday, Tuesday), the user can retry and fill lifted circuit orders or newly funded orders immediately without waiting for the next Wednesday cycle.
     - **Completed / Filled Orders Segregation & Deletion Controls**: Once committed, filled orders move down into the dedicated "Completed" tab / section with execution timestamps. Users can selectively dismiss single executed orders or execute bulk "Clear Completed" / "Delete All Cycle Orders" to purge test executions while preserving underlying ledger holdings.
     - **Dynamic Cash Rebalance Preview**: Live calculation of Cash Released (Sells), Cash Required (Buys), Net Cash Flow Impact, and Projected Cash After Rebalance (with shortfall alerting if manual user overrides exceed available funding).
     - **Audit Trail Persistence & Test Data Purging**: Staging queue state is stored per portfolio in `moneta_staging_rebalance_orders_v2_<portfolioId>` with timestamps (`createdAt`, `executedAt`). Automated checks detect and purge legacy mock/test batches and stale pending signals.
     - **Clean Slate Architecture & Zero Hardcoded Defaults**: The Portfolio Ledger and Tradebook start as a clean, unpolluted canvas (0 default holdings, 0 default closed trades, and ₹0 default cash unless funded). All hardcoded mock/test entries and automatic restoration rules (such as default Lenskart/Laurus Labs allocations) have been completely removed. Deleting positions or clearing the ledger reliably resets the portfolio valuation to ₹0 without unwanted re-seeding upon reload.
     - **Granular Lot-Level Fill Price & Quantity Editing**: Users can edit fill prices, purchased quantities, acquisition dates, ticker names, and sectors via the dedicated `EditPositionModal` and the `HoldingsLotDrawer`. Changes automatically recompute the position's volume-weighted blended average cost basis ($(\sum Q_i P_i) / \sum Q_i$), unrealized P&L, and portfolio metrics in real-time.
     - **In-App Deletion Confirmation Safeguards**: Dedicated modal interfaces (`DeleteConfirmModal`, portfolio removal modals, and staging queue clear confirmations) provide consistent, safe interaction flows across web and iframe environments.

3. **Cloud Firestore Multi-Portfolio & Cross-Device Persistence Architecture**:
   - **Multi-Portfolio Entity Model**:
     - Distinct account models (`PortfolioMeta`) with `id`, `name`, `ownerName`, `initialCapital`, `monthlySipAmount`, `benchmark`, `createdAt`, `updatedAt`, and notes.
     - Supports isolated ledgers for family members (e.g., *Primary (Mayank)*, *Spouse Wealth Corpus*, *Parents Corpus*, *Family HUF Account*).
   - **Strict Storage Layer Separation & Data Protection**:
     - **Cloud Firestore (Source of Truth)**: All portfolio profiles, active holdings, individual lots, tradebook transactions, closed positions, and Wednesday staging orders are persisted to Firebase Firestore (Database ID: `ai-studio-monetaos-d11a2016-a0fd-45fd-8a15-7de24d21d5e5`, collections: `/portfolios/{portfolioId}`, `/portfolios/{portfolioId}/data/ledger`, and `/portfolios/{portfolioId}/data/staging`). Code releases, app rebuilds, or browser storage resets do NOT impact or overwrite user portfolio data in Firestore.
     - **IndexedDB (Market Data Only)**: Browser IndexedDB (`MonetaHistoricalDB`, `sqlite_store`) is used strictly and exclusively for caching the 100MB+ read-only SQLite binary (`nifty500_historical.db`) for offline backtesting and momentum screening. **No portfolio, holdings, or trade data is ever stored in IndexedDB.**
     - **LocalStorage (Transient Read Cache)**: Used purely as an optimistic, zero-latency local mirror to render holdings instantly without loading flashes before Firestore completes network resolution. If local storage is deleted or corrupted, the store automatically fetches and restores the clean canonical data from Cloud Firestore.
   - **Cloud Sync & Zero-Latency Local Cache**:
     - Real-time bidirectional synchronization with Firebase Cloud Firestore.
     - Live Cloud Sync telemetry pill in the header showing connection state (`Cloud Live`, `Syncing...`, `Local Cache`).
   - **Portfolio Switcher & Account Management in Tools Menu**:
     - Embedded cleanly inside the top of the **Tools** dropdown menu, keeping the main header navigation tabs (`Portfolio Ledger`, `Strategy Cockpit`, `Momentum Universe`) 100% unobstructed across all screen sizes and full-screen modes.
     - Retired redundant legacy top-right portfolio popup button; the **Portfolio Ledger** serves as the canonical real-time multi-lot ledger in tandem with the **Strategy Cockpit** and **Momentum Universe**.
     - Live active capital & net worth summaries with real-time Cloud Sync status (`Cloud Live`, `Syncing...`, `Local Cache`).
     - One-click "+ Create New Portfolio" modal with customizable starting capital, monthly SIP targets, and benchmark indices.
     - In-app portfolio metadata editing (rename, adjust capital) and deletion safeguards.

---

## 6. Automated Test Suite & Pre-Publish Verification Pipeline

MonetaOS enforces institutional-grade test automation before any build, publish, or release cycle. The test suite covers 100% of trading actions, portfolio accounting mechanics, strategy matrix quantitative formulations, and failure fallbacks:

1. **Trading Action Test Coverage (`/tests/tradingActionsAndStrategyMatrix.test.ts`)**:
   - **Buying New Stocks**: Validates holding creation, initial lot tracking, available cash decrement, and cumulative deployed capital updates.
   - **Adding More Shares / Additional Lots**: Validates multi-lot management, strict blended average cost basis recalculation ($(\sum Q_i P_i) / \sum Q_i$), and cash adjustments.
   - **Selling Few Shares (Partial Trim via Strict FIFO)**: Validates lot depletion from oldest to newest lot, remaining lot quantity/cost updates, realized P&L and % gain calculations, and cash proceeds credit to available cash.
   - **Selling All Shares of a Stock (Full Exit)**: Validates complete removal from active holdings, generation of permanent closed trade records with realized gain, holding days calculation, and cash settlement.
   - **Liquidating Complete Portfolio**: Validates batch liquidation of all active equity and defensive holdings, resulting in 0 active positions, 100% cash conversion, and full audit trail preservation.
   - **Accepting All Cockpit Recommendations**: Validates Wednesday rebalance batch execution reconciling sells, trims, new buys, and GOLDBEES parking.
   - **Partially Committing Cockpit Changes**: Validates selective execution where only user-selected orders are filled while circuit-locked and unselected orders remain in the retry queue.
   - **Strategy Matrix & Quantitative Rules**: Validates Rank-Decay Tiered Sizing formula ($W_i = 1 / \text{Rank}^{0.65}$), single stock cap $\le 25\%$, 3-timeframe breakout filter, 52W proximity $\le 15\%$, tradebook CSV generation, and JSON backup validation.

2. **Pre-Publish Automated Pipeline**:
   - Configured in `package.json` under `"build"`: `npm run test && vite build && esbuild ...`.
   - At publish / build time, the entire test suite across all 10 test modules (including `nifty500BreadthAndCorpActions.test.ts` verifying active N500 breadth filtering, Yahoo post-ex-date candle replacement, and corporate action classification, and `stltechGapAndBackfill.test.ts` verifying calendar-anchored lookbacks, multi-year gap disqualification, Gate 1 backfill auto-heal, and backtester continuity guards) is automatically executed. If any test fails, the build immediately aborts, preventing deployment regressions.

---

## 7. Responsive Mobile UI Architecture

MonetaOS features a responsive layout system tailored for seamless execution on both desktop/laptop viewports and mobile smartphones/tablets without sacrificing institutional data density:
1. **Header & Telemetry**:
   - Compact top-right status badge (`EOD Sync 6:30 PM IST`) with hover/click telemetry popover displaying real-time WebSocket state, data cache timestamp, and latency diagnostics.
   - Fluid navigation bar with responsive active view tabs and 2-line stacked typography on mobile viewports (`Portfolio / Ledger`, `Strategy / Cockpit`, `Momentum / Universe`) ensuring complete legibility without text truncation or horizontal overflow.
2. **KPI Metrics Grid**:
   - Adaptive grid transforming from single/double columns on mobile (`grid-cols-1 sm:grid-cols-2`) to 5-column dashboards on desktop (`lg:grid-cols-5`).
3. **Stacked Card View vs. Data Table**:
   - **Active Holdings**: Automatically renders touch-optimized stacked cards on small screens (`block md:hidden`) showing ticker, sector, allocation bar, shares/cost, CMP, unrealized P&L, day's change, expandable lot drawer, and quick actions (`+Lot`, `Sell`, `Edit`, `Trash`), while retaining the data grid on larger screens (`hidden md:block`).
   - **Rebalance Staging Grid**: Implements mobile-specific action cards for proposed buys, sells, partial trims, and retry queues with inline quantity adjustments and batch approval controls.
   - **Tradebook & Closed Positions**: Displays rich audit cards with FIFO accounting details, holding periods, entry/exit prices, and realized profit/loss metrics.
4. **Data Freshness & Footer Telemetry**:
   - Relocated from intrusive top banners to a dedicated footer bar (`DataFreshnessBar`), preserving screen real estate for portfolio monitoring and rebalance execution.

---

## 8. Maintenance Protocol
Whenever modifications are made to quantitative rules, data structures, filter mechanics, or architectural components, **this document must be updated in sync** to preserve complete architectural alignment.
