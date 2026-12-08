import os
import io
import json
import zipfile
import datetime
import requests
import pandas as pd

PUBLIC_DIR = "./public"
os.makedirs(PUBLIC_DIR, exist_ok=True)

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
    "Accept": "*/*"
}

# Special instruments to capture
SPECIAL_ETFS = {"GOLDBEES", "LIQUIDBEES"}
TARGET_INDICES = {
    "NIFTY 50": "NIFTY 50",
    "NIFTY 500": "NIFTY 500",
    "INDIA VIX": "INDIA VIX"
}
NIFTY500_CSV_URLS = [
    "https://nsearchives.nseindia.com/content/indices/ind_nifty500list.csv",
    "https://archives.nseindia.com/content/indices/ind_nifty500list.csv",
]
SYMBOL_ALIASES = {
    "ZOMATO": "ETERNAL",
    "TATAMOTORS": "TMPV",
}
IST_TZ = datetime.timezone(datetime.timedelta(hours=5, minutes=30))

def clean_num(val, default=0.0):
    """Safely converts string numbers with commas to float."""
    try:
        clean = str(val).replace(",", "").strip()
        return float(clean) if clean not in ["-", ""] else default
    except (ValueError, TypeError):
        return default

def get_current_ist_date() -> datetime.date:
    """Returns today's date in Indian Standard Time (UTC + 5:30)."""
    utc_now = datetime.datetime.now(datetime.timezone.utc)
    ist_now = utc_now + datetime.timedelta(hours=5, minutes=30)
    return ist_now.date()

def fetch_bhavcopy_deltas(target_date: datetime.date):
    """
    Fetches the static UDiFF Bhavcopy and separates cash equities 
    from whitelisted ETFs (GOLDBEES, LIQUIDBEES).
    """
    if target_date.weekday() >= 5:
        print(f"{target_date} is a weekend. Market closed.")
        return [], []

    date_ymd = target_date.strftime("%Y%m%d")
    filename = f"BhavCopy_NSE_CM_0_0_0_{date_ymd}_F_0000.csv.zip"
    url = f"https://nsearchives.nseindia.com/content/cm/{filename}"
    
    print(f"Requesting static Bhavcopy for {target_date} from: {url}")
    try:
        res = requests.get(url, headers=HEADERS, timeout=25)
    except Exception as e:
        print(f"Bhavcopy connection error for {target_date}: {e}")
        return [], []

    if res.status_code != 200:
        print(f"No Bhavcopy available for {target_date} (Status: {res.status_code}). Likely exchange holiday or not published.")
        return [], []

    try:
        with zipfile.ZipFile(io.BytesIO(res.content)) as z:
            csv_name = z.namelist()[0]
            with z.open(csv_name) as f:
                df = pd.read_csv(f)
    except Exception as e:
        print(f"Failed to decompress zip archive for {target_date}: {e}")
        return [], []

    df.columns = [c.strip() for c in df.columns]

    if "SctySrs" in df.columns:
        df = df[df['SctySrs'].isin(['EQ', 'BE'])].copy()
        sym_col, open_col, high_col, low_col, close_col, vol_col = (
            "TckrSymb", "OpnPric", "HghPric", "LwPric", "ClsPric", "TtlTradgVol"
        )
    else:
        df = df[df['SERIES'].isin(['EQ', 'BE'])].copy()
        sym_col, open_col, high_col, low_col, close_col, vol_col = (
            "SYMBOL", "OPEN", "HIGH", "LOW", "CLOSE", "TOTTRDQTY"
        )

    stock_deltas = []
    etf_deltas = []
    trade_date_str = target_date.strftime("%Y-%m-%d")

    for _, row in df.iterrows():
        try:
            symbol = str(row[sym_col]).strip()
            item = {
                "symbol": symbol,
                "trade_date": trade_date_str,
                "open": clean_num(row[open_col]),
                "high": clean_num(row[high_col]),
                "low": clean_num(row[low_col]),
                "close": clean_num(row[close_col]),
                "volume": int(clean_num(row[vol_col]))
            }

            if symbol in SPECIAL_ETFS:
                etf_deltas.append({
                    "index_name": symbol,
                    "trade_date": trade_date_str,
                    "open": item["open"],
                    "high": item["high"],
                    "low": item["low"],
                    "close": item["close"],
                    "volume": item["volume"]
                })
            else:
                stock_deltas.append(item)
        except (ValueError, TypeError):
            continue

    return stock_deltas, etf_deltas

def fetch_macro_indices_deltas(target_date: datetime.date):
    """
    Fetches official closing numbers for NIFTY 50, NIFTY 500, and INDIA VIX
    directly from NSE static archives with positional and name fallbacks.
    """
    if target_date.weekday() >= 5:
        return []

    date_dmy = target_date.strftime("%d%m%Y")
    trade_date_str = target_date.strftime("%Y-%m-%d")
    
    urls = [
        f"https://nsearchives.nseindia.com/content/indices/ind_close_all_{date_dmy}.csv",
        f"https://archives.nseindia.com/content/indices/ind_close_all_{date_dmy}.csv"
    ]

    for url in urls:
        print(f"Requesting indices file for {target_date} from: {url}")
        try:
            res = requests.get(url, headers=HEADERS, timeout=20)
            if res.status_code != 200:
                continue

            df = pd.read_csv(io.StringIO(res.text))
            df.columns = [c.strip() for c in df.columns]

            # Dynamic header resolution with positional fallbacks
            name_col = next((c for c in df.columns if "index" in c.lower() and "name" in c.lower()), df.columns[0])
            open_col = next((c for c in df.columns if "open" in c.lower()), df.columns[2] if len(df.columns) > 2 else None)
            high_col = next((c for c in df.columns if "high" in c.lower()), df.columns[3] if len(df.columns) > 3 else None)
            low_col = next((c for c in df.columns if "low" in c.lower()), df.columns[4] if len(df.columns) > 4 else None)
            close_col = next(
                (c for c in df.columns if any(k in c.lower() for k in ["closing", "close", "index value"])), 
                df.columns[5] if len(df.columns) > 5 else None
            )
            vol_col = next((c for c in df.columns if any(k in c.lower() for k in ["volume", "shares", "traded"])), None)

            indices_data = []
            for _, row in df.iterrows():
                raw_name = str(row[name_col]).strip().upper()
                if raw_name in TARGET_INDICES:
                    indices_data.append({
                        "index_name": TARGET_INDICES[raw_name],
                        "trade_date": trade_date_str,
                        "open": clean_num(row[open_col]) if open_col else 0.0,
                        "high": clean_num(row[high_col]) if high_col else 0.0,
                        "low": clean_num(row[low_col]) if low_col else 0.0,
                        "close": clean_num(row[close_col]),
                        "volume": int(clean_num(row[vol_col])) if vol_col else 0
                    })

            if len(indices_data) > 0:
                print(f"Successfully extracted {len(indices_data)} indices for {target_date}")
                return indices_data

        except Exception as e:
            print(f"Error reading indices for {target_date} from {url}: {e}")

    print(f"Warning: No index candles could be fetched for {target_date}.")
    return []

def parse_nse_date_iso(raw_date):
    """Parses NSE date strings like '05-Dec-2026' or '2026-12-05' into YYYY-MM-DD."""
    if not raw_date:
        return None
    s = str(raw_date).strip()
    if not s or s in ("-", "N/A", "null", "None"):
        return None
    for fmt in ("%d-%b-%Y", "%d-%B-%Y", "%Y-%m-%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            return datetime.datetime.strptime(s, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return None

def classify_corporate_action(subject: str) -> str:
    s = (subject or "").lower()
    if "split" in s or "sub-division" in s or "sub division" in s:
        return "SPLIT"
    if "bonus" in s:
        return "BONUS"
    if "demerger" in s or "spin-off" in s or "spin off" in s:
        return "DEMERGER"
    if "merger" in s or "amalgamation" in s:
        return "MERGER"
    return "OTHER"

def fetch_nifty500_constituents():
    """
    Fetches the official NSE Nifty 500 constituent list (ind_nifty500list.csv).
    Falls back to cached public/nifty500_constituents.json if NSE temporarily blocks/fails.
    Returns (constituents_list, previous_symbols_set).
    """
    constituents_path = os.path.join(PUBLIC_DIR, "nifty500_constituents.json")
    previous_symbols = set()
    cached_constituents = []
    if os.path.exists(constituents_path):
        try:
            with open(constituents_path, "r") as f:
                cached = json.load(f)
                cached_constituents = cached.get("constituents", []) or []
                previous_symbols = {
                    str(c.get("symbol", "")).strip().upper()
                    for c in cached_constituents
                    if c.get("symbol")
                }
        except Exception as e:
            print(f"Warning: Could not read cached nifty500_constituents.json: {e}")
    else:
        try:
            gh_res = requests.get(
                "https://gulatimayank21-png.github.io/MonetaOS_M1/nifty500_constituents.json",
                headers=HEADERS,
                timeout=10,
            )
            if gh_res.status_code == 200:
                cached = gh_res.json()
                cached_constituents = cached.get("constituents", []) or []
                previous_symbols = {
                    str(c.get("symbol", "")).strip().upper()
                    for c in cached_constituents
                    if c.get("symbol")
                }
        except Exception:
            pass

    for url in NIFTY500_CSV_URLS:
        print(f"Requesting official Nifty 500 constituent list from: {url}")
        try:
            res = requests.get(url, headers=HEADERS, timeout=20)
            if res.status_code != 200:
                continue
            df = pd.read_csv(io.StringIO(res.text))
            df.columns = [c.strip() for c in df.columns]

            sym_col = next((c for c in df.columns if "symbol" in c.lower()), df.columns[2] if len(df.columns) > 2 else None)
            name_col = next((c for c in df.columns if "company" in c.lower() and "name" in c.lower()), df.columns[0] if len(df.columns) > 0 else None)
            ind_col = next((c for c in df.columns if "industry" in c.lower()), df.columns[1] if len(df.columns) > 1 else None)
            isin_col = next((c for c in df.columns if "isin" in c.lower()), None)

            if not sym_col:
                continue

            constituents = []
            seen = set()
            for _, row in df.iterrows():
                raw_sym = str(row[sym_col]).strip().upper()
                if not raw_sym or raw_sym == "NAN" or raw_sym.startswith("DUMMY"):
                    continue
                sym = SYMBOL_ALIASES.get(raw_sym, raw_sym)
                if sym in seen:
                    continue
                seen.add(sym)
                constituents.append({
                    "symbol": sym,
                    "company_name": str(row[name_col]).strip() if name_col else f"{sym} Ltd.",
                    "industry": str(row[ind_col]).strip() if ind_col else "Diversified",
                    "isin": str(row[isin_col]).strip() if isin_col else "",
                })

            if len(constituents) >= 400:
                print(f"Successfully fetched {len(constituents)} active Nifty 500 constituents.")
                return constituents, previous_symbols
        except Exception as e:
            print(f"Error reading Nifty 500 constituents from {url}: {e}")

    print(f"Warning: Using cached Nifty 500 constituent list ({len(cached_constituents)} symbols).")
    return cached_constituents, previous_symbols

def fetch_corporate_action_alerts(nifty500_symbols_set):
    """Fetches upcoming & recent corporate actions for stocks and monitors special ETFs."""
    session = requests.Session()
    session.headers.update({
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36",
        "Accept": "application/json, text/plain, */*",
        "Referer": "https://www.nseindia.com/companies-listing/corporate-filings-actions"
    })
    
    alerts = []
    seen_keys = set()
    try:
        session.get("https://www.nseindia.com/companies-listing/corporate-filings-actions", timeout=15)
        api_url = "https://www.nseindia.com/api/corporates-corporateActions?index=equities"
        res = session.get(api_url, timeout=15)
        
        if res.status_code == 200:
            actions = res.json()
            for act in actions:
                subj_raw = str(act.get("subject", "")).strip()
                subj = subj_raw.lower()
                raw_sym = str(act.get("symbol", "")).strip().upper()
                sym = SYMBOL_ALIASES.get(raw_sym, raw_sym)

                if any(w in subj for w in ["split", "sub-division", "sub division", "bonus", "merger", "amalgamation", "demerger"]):
                    ex_date_raw = act.get("exDate")
                    ex_date_iso = parse_nse_date_iso(ex_date_raw)
                    dedupe_key = (sym, ex_date_iso or str(ex_date_raw or ""), subj_raw)
                    if dedupe_key in seen_keys:
                        continue
                    seen_keys.add(dedupe_key)
                    alerts.append({
                        "symbol": sym,
                        "series": act.get("series"),
                        "subject": subj_raw,
                        "action_type": classify_corporate_action(subj_raw),
                        "ex_date": ex_date_raw,
                        "ex_date_iso": ex_date_iso,
                        "record_date": act.get("recDate"),
                        "ca_broadcast_date": act.get("bcStartDate"),
                        "is_macro_instrument": sym in SPECIAL_ETFS,
                        "is_nifty500": sym in nifty500_symbols_set,
                    })
    except Exception as e:
        print(f"Warning: Could not fetch corporate actions: {e}")

    # Retain cached alerts if NSE corporate actions endpoint failed completely
    alerts_path = os.path.join(PUBLIC_DIR, "corporate_alerts.json")
    if not alerts:
        cached_alerts = []
        if os.path.exists(alerts_path):
            try:
                with open(alerts_path, "r") as f:
                    cached = json.load(f)
                    cached_alerts = cached.get("alerts", []) or []
            except Exception:
                pass
        else:
            try:
                gh_res = requests.get(
                    "https://gulatimayank21-png.github.io/MonetaOS_M1/corporate_alerts.json",
                    headers=HEADERS,
                    timeout=10,
                )
                if gh_res.status_code == 200:
                    cached_alerts = gh_res.json().get("alerts", []) or []
            except Exception:
                pass

        if cached_alerts:
            for a in cached_alerts:
                sym = str(a.get("symbol", "")).strip().upper()
                a["is_nifty500"] = sym in nifty500_symbols_set
                if not a.get("action_type"):
                    a["action_type"] = classify_corporate_action(a.get("subject", ""))
                if not a.get("ex_date_iso"):
                    a["ex_date_iso"] = parse_nse_date_iso(a.get("ex_date"))
            return cached_alerts

    return alerts

def fetch_yahoo_adjusted_history(symbol: str, range_str: str = "5y"):
    """
    Fetches split- & bonus-adjusted daily OHLCV candles from Yahoo Finance for a single NSE symbol.
    Used a day+ after corporate action ex-dates or when new constituents enter Nifty 500.
    """
    yahoo_sym = f"{symbol}.NS"
    url = f"https://query1.finance.yahoo.com/v8/finance/chart/{yahoo_sym}?range={range_str}&interval=1d"
    try:
        res = requests.get(
            url,
            headers={"User-Agent": HEADERS["User-Agent"], "Accept": "application/json"},
            timeout=20,
        )
        if res.status_code != 200:
            print(f"Yahoo Finance returned status {res.status_code} for {yahoo_sym}")
            return []

        payload = res.json()
        result = (payload.get("chart") or {}).get("result") or []
        if not result:
            return []

        chart = result[0]
        timestamps = chart.get("timestamp") or []
        quote = ((chart.get("indicators") or {}).get("quote") or [{}])[0]
        opens = quote.get("open") or []
        highs = quote.get("high") or []
        lows = quote.get("low") or []
        closes = quote.get("close") or []
        volumes = quote.get("volume") or []

        by_date = {}
        for idx, ts in enumerate(timestamps):
            if ts is None or idx >= len(closes):
                continue
            c = closes[idx]
            if c is None or (isinstance(c, float) and pd.isna(c)) or c <= 0:
                continue
            dt_str = datetime.datetime.fromtimestamp(ts, tz=IST_TZ).strftime("%Y-%m-%d")
            o = opens[idx] if idx < len(opens) and opens[idx] is not None and not pd.isna(opens[idx]) else c
            h = highs[idx] if idx < len(highs) and highs[idx] is not None and not pd.isna(highs[idx]) else c
            l = lows[idx] if idx < len(lows) and lows[idx] is not None and not pd.isna(lows[idx]) else c
            v = volumes[idx] if idx < len(volumes) and volumes[idx] is not None and not pd.isna(volumes[idx]) else 0
            by_date[dt_str] = {
                "symbol": symbol,
                "trade_date": dt_str,
                "open": round(float(o), 2),
                "high": round(float(h), 2),
                "low": round(float(l), 2),
                "close": round(float(c), 2),
                "volume": int(v),
            }

        return [by_date[d] for d in sorted(by_date.keys())]
    except Exception as e:
        print(f"Warning: Failed fetching Yahoo adjusted history for {yahoo_sym}: {e}")
        return []

def load_base_db_covered_symbols():
    """
    Loads the set of symbols verified as continuously covered in the base SQLite release (v2.1.0).
    Returns (covered_set, base_db_max_date).
    """
    manifest_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "base_db_covered_symbols.json")
    if not os.path.exists(manifest_path):
        return set(), "2026-09-11"
    try:
        with open(manifest_path, "r") as f:
            data = json.load(f)
            syms = {str(s).strip().upper() for s in (data.get("symbols") or []) if s}
            return syms, str(data.get("max_date") or "2026-09-11")
    except Exception as e:
        print(f"Warning: Could not read base_db_covered_symbols.json: {e}")
        return set(), "2026-09-11"

def main():
    today = get_current_ist_date()
    print(f"Executing 7-day rolling sync starting from IST date: {today}")

    constituents, previous_n500_symbols = fetch_nifty500_constituents()
    nifty500_symbols = [c["symbol"] for c in constituents if c.get("symbol")]
    nifty500_symbols_set = set(nifty500_symbols)

    all_stock_deltas = []
    all_macro_deltas = []
    active_dates_collected = set()

    # Iterate over the last 7 calendar days (covers a full trading week)
    for i in range(7):
        target_date = today - datetime.timedelta(days=i)
        if target_date.weekday() >= 5:  # Skip weekends
            continue

        stocks, etfs = fetch_bhavcopy_deltas(target_date)
        indices = fetch_macro_indices_deltas(target_date)

        if stocks or etfs or indices:
            active_dates_collected.add(target_date.strftime("%Y-%m-%d"))

        all_stock_deltas.extend(stocks)
        all_macro_deltas.extend(etfs + indices)

    alerts = fetch_corporate_action_alerts(nifty500_symbols_set)

    # Identify Nifty 500 / special ETF symbols needing full split-adjusted history refresh:
    # 1) Passed corporate action ex-date within the past 7 days (at least 1 day after ex-date)
    # 2) Newly added Nifty 500 constituents (compared to previous snapshot)
    refresh_candidates = {}
    window_start_iso = (today - datetime.timedelta(days=7)).strftime("%Y-%m-%d")
    yesterday_iso = (today - datetime.timedelta(days=1)).strftime("%Y-%m-%d")

    for a in alerts:
        sym = a.get("symbol")
        ex_iso = a.get("ex_date_iso")
        if not sym or not ex_iso:
            continue
        if (sym in nifty500_symbols_set or a.get("is_macro_instrument")) and (window_start_iso <= ex_iso <= yesterday_iso):
            refresh_candidates[sym] = f"{a.get('action_type', 'CORP_ACTION')} ex-date {ex_iso}"

    if previous_n500_symbols and nifty500_symbols_set:
        for new_sym in sorted(nifty500_symbols_set - previous_n500_symbols):
            if new_sym not in refresh_candidates:
                refresh_candidates[new_sym] = "New Nifty 500 constituent addition"

    max_bhavcopy_date = max(active_dates_collected) if active_dates_collected else None

    refresh_symbols = []
    for sym, reason in list(refresh_candidates.items())[:20]:
        print(f"Fetching Yahoo Finance adjusted history for {sym} ({reason})...")
        candles = fetch_yahoo_adjusted_history(sym, range_str="5y")
        if max_bhavcopy_date:
            candles = [c for c in candles if c["trade_date"] <= max_bhavcopy_date]
        if candles:
            refresh_symbols.append({
                "symbol": sym,
                "reason": reason,
                "candle_count": len(candles),
                "candles": candles,
            })

    # Build persistent backfill_histories.json for any active Nifty 500 constituent missing/stale
    # in the base SQLite release (e.g. re-inducted STLTECH or newly added stocks) OR affected by
    # corporate actions since the base DB cutoff, so clients heal regardless of when they sync.
    base_covered_symbols, base_db_max_date = load_base_db_covered_symbols()
    backfill_candidates = {}
    if base_covered_symbols:
        for sym in sorted(nifty500_symbols_set - base_covered_symbols):
            backfill_candidates[sym] = f"Missing/stale in base DB ({base_db_max_date})"

    for a in alerts:
        sym = a.get("symbol")
        ex_iso = a.get("ex_date_iso")
        if not sym or not ex_iso:
            continue
        if (sym in nifty500_symbols_set or a.get("is_macro_instrument")) and (base_db_max_date <= ex_iso <= yesterday_iso):
            backfill_candidates[sym] = f"{a.get('action_type', 'CORP_ACTION')} ex-date {ex_iso}"

    refreshed_by_sym = {item["symbol"]: item for item in refresh_symbols}
    backfill_items = []
    for sym, reason in sorted(backfill_candidates.items()):
        if sym in refreshed_by_sym:
            backfill_items.append({**refreshed_by_sym[sym], "reason": reason})
            continue
        print(f"Fetching Yahoo Finance backfill history for {sym} ({reason})...")
        candles = fetch_yahoo_adjusted_history(sym, range_str="5y")
        if max_bhavcopy_date:
            candles = [c for c in candles if c["trade_date"] <= max_bhavcopy_date]
        if candles:
            backfill_items.append({
                "symbol": sym,
                "reason": reason,
                "candle_count": len(candles),
                "candles": candles,
            })

    start_date_str = (today - datetime.timedelta(days=6)).strftime("%Y-%m-%d")
    end_date_str = today.strftime("%Y-%m-%d")

    output_deltas = {
        "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "start_date": start_date_str,
        "end_date": end_date_str,
        "active_trading_days": sorted(list(active_dates_collected)),
        "record_count": len(all_stock_deltas),
        "macro_count": len(all_macro_deltas),
        "nifty500_count": len(constituents),
        "nifty500_constituents": constituents,
        "corporate_alerts": alerts,
        "refresh_symbols": refresh_symbols,
        "backfill_symbols": [item["symbol"] for item in backfill_items],
        "data": all_stock_deltas,
        "macro_data": all_macro_deltas
    }

    output_backfill = {
        "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "base_db_max_date": base_db_max_date,
        "symbol_count": len(backfill_items),
        "items": backfill_items,
    }

    output_alerts = {
        "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "alerts_count": len(alerts),
        "alerts": alerts
    }

    output_constituents = {
        "updated_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "count": len(constituents),
        "symbols": nifty500_symbols,
        "constituents": constituents,
    }

    deltas_path = os.path.join(PUBLIC_DIR, "latest_deltas.json")
    backfill_path = os.path.join(PUBLIC_DIR, "backfill_histories.json")
    alerts_path = os.path.join(PUBLIC_DIR, "corporate_alerts.json")
    constituents_path = os.path.join(PUBLIC_DIR, "nifty500_constituents.json")

    with open(deltas_path, "w") as f:
        json.dump(output_deltas, f)

    with open(backfill_path, "w") as f:
        json.dump(output_backfill, f)

    with open(alerts_path, "w") as f:
        json.dump(output_alerts, f, indent=2)

    if constituents:
        with open(constituents_path, "w") as f:
            json.dump(output_constituents, f, indent=2)

    print(f"\n--- Sync Summary ---")
    print(f"Date Range: {start_date_str} to {end_date_str}")
    print(f"Trading Sessions Found: {len(active_dates_collected)}")
    print(f"Active Nifty 500 Constituents: {len(constituents)}")
    print(f"Saved {len(all_stock_deltas)} total stock candles across rolling window to {deltas_path}")
    print(f"Saved {len(all_macro_deltas)} total macro candles to {deltas_path}")
    print(f"Refreshed {len(refresh_symbols)} adjusted symbol histories via Yahoo Finance")
    print(f"Saved {len(backfill_items)} persistent backfill histories to {backfill_path}")
    print(f"Saved {len(alerts)} corporate action alerts to {alerts_path}")

if __name__ == "__main__":
    main()
