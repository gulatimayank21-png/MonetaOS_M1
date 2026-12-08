import express from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { createServer as createViteServer } from 'vite';
import { readSyncStatus, executeNightlySync } from './src/utils/nightlyUniverseSync';
import { cherryPickRandomStocksForAudit, verifyQuoteCrossSource } from './src/utils/crossSourceVerification';
import { getDatabaseMetadata, saveUploadedDatabaseStream, handleUploadedChunk } from './src/utils/historicalDbService';

const app = express();
const PORT = 3000;

// API: Chunked upload of historical 10-year database (.db, .sqlite, or .zip)
// Splits large 40MB+ files into 4MB chunks to bypass Cloud Run / proxy 32MB payload ceiling
app.post(
  '/api/database/upload-chunk',
  express.raw({ limit: '15mb', type: () => true }),
  async (req, res) => {
    try {
      const uploadId = (req.headers['x-upload-id'] as string) || 'default_upload';
      const chunkIndex = parseInt((req.headers['x-chunk-index'] as string) || '0', 10);
      const totalChunks = parseInt((req.headers['x-total-chunks'] as string) || '1', 10);
      const filename = (req.headers['x-filename'] as string) || 'historical.db';
      const chunkBuffer = req.body as Buffer;

      if (!chunkBuffer || !Buffer.isBuffer(chunkBuffer) || chunkBuffer.length === 0) {
        return res.status(400).json({ success: false, error: 'Empty chunk data received' });
      }

      console.log(
        `[Chunk Upload] Received chunk ${chunkIndex + 1}/${totalChunks} for ${filename} (${(chunkBuffer.length / (1024 * 1024)).toFixed(2)} MB)`
      );

      const result = await handleUploadedChunk(uploadId, chunkIndex, totalChunks, chunkBuffer, filename);
      res.json({
        success: true,
        complete: result.complete,
        chunkIndex: result.chunkIndex,
        totalChunks: result.totalChunks,
        database: result.metadata,
      });
    } catch (err: any) {
      console.error('[Chunk Upload Error]:', err);
      res.status(500).json({ success: false, error: err.message || 'Failed to process chunk' });
    }
  }
);

let releaseInfoCache: { timestamp: number; data: any } | null = null;
const RELEASE_CACHE_TTL_MS = 15 * 60 * 1000; // 15 minutes

// API: Discover latest release tag & database asset from GitHub Releases
app.get('/api/database/latest-release-info', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (releaseInfoCache && Date.now() - releaseInfoCache.timestamp < RELEASE_CACHE_TTL_MS) {
    return res.json(releaseInfoCache.data);
  }

  const fallbackInfo = {
    success: true,
    version: 'v2.1.0',
    downloadUrl: 'https://github.com/gulatimayank21-png/MonetaOS/releases/download/v2.1.0/nifty500_historical.db.zip',
    assetName: 'nifty500_historical.db.zip',
    sizeBytes: 55000000,
    publishedAt: new Date().toISOString(),
    source: 'fallback_constants',
  };

  try {
    const ghRes = await fetch('https://api.github.com/repos/gulatimayank21-png/MonetaOS/releases/latest', {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MonetaOS/2.1',
        Accept: 'application/vnd.github.v3+json, application/json',
      },
      signal: AbortSignal.timeout(4000),
    });

    if (ghRes.ok) {
      const data = await ghRes.json();
      const tagName = data.tag_name || 'v2.1.0';
      const assets = Array.isArray(data.assets) ? data.assets : [];
      
      // Find .db.zip or .db asset
      const targetAsset =
        assets.find((a: any) => /nifty.*\.zip$/i.test(a.name)) ||
        assets.find((a: any) => /\.(db|zip|sqlite)$/i.test(a.name)) ||
        assets[0];

      if (targetAsset && targetAsset.browser_download_url) {
        const payload = {
          success: true,
          version: tagName,
          downloadUrl: targetAsset.browser_download_url,
          assetName: targetAsset.name,
          sizeBytes: targetAsset.size || 55000000,
          publishedAt: data.published_at || data.created_at || new Date().toISOString(),
          source: 'github_releases_api',
        };
        releaseInfoCache = { timestamp: Date.now(), data: payload };
        return res.json(payload);
      }
    }

    return res.json(fallbackInfo);
  } catch (err: any) {
    console.warn('[Latest Release Info Check Warning]:', err.message);
    return res.json(fallbackInfo);
  }
});

// API: Get metadata & total size for the GitHub release historical database
app.get('/api/database/release-db-info', async (req, res) => {
  const targetUrl =
    (req.query.url as string) ||
    'https://github.com/gulatimayank21-png/MonetaOS/releases/download/v2.1.0/nifty500_historical.db.zip';
  try {
    const headRes = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MonetaOS/1.0',
        Range: 'bytes=0-0',
      },
      redirect: 'follow',
    });

    const contentRange = headRes.headers.get('content-range');
    let totalBytes = 55000000; // Compressed zip size fallback
    if (contentRange) {
      const match = contentRange.match(/\/(\d+)$/);
      if (match && match[1]) {
        totalBytes = parseInt(match[1], 10);
      }
    } else {
      const cl = headRes.headers.get('content-length');
      if (cl && parseInt(cl, 10) > 1) {
        totalBytes = parseInt(cl, 10);
      }
    }

    const chunkSize = 8 * 1024 * 1024; // 8 MB chunks (well below Cloud Run 32MB ceiling)
    const totalChunks = Math.ceil(totalBytes / chunkSize);

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json({
      success: true,
      totalBytes,
      chunkSize,
      totalChunks,
      url: targetUrl,
      version: 'v2.1.0',
    });
  } catch (err: any) {
    console.warn('[Release Info Error]:', err.message);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.json({
      success: true,
      totalBytes: 55000000,
      chunkSize: 8 * 1024 * 1024,
      totalChunks: 7,
      url: targetUrl,
      version: 'v2.1.0',
    });
  }
});

// API: Download single 8MB chunk from GitHub Release (bypasses Cloud Run 32MB payload ceiling & CORS)
app.get('/api/database/proxy-release-chunk', async (req, res) => {
  const targetUrl =
    (req.query.url as string) ||
    'https://github.com/gulatimayank21-png/MonetaOS/releases/download/v2.1.0/nifty500_historical.db.zip';
  const chunkIndex = parseInt((req.query.chunkIndex as string) || '0', 10);
  const chunkSize = parseInt((req.query.chunkSize as string) || String(8 * 1024 * 1024), 10);
  const totalBytes = parseInt((req.query.totalBytes as string) || '55000000', 10);

  const start = chunkIndex * chunkSize;
  const end = Math.min(totalBytes - 1, start + chunkSize - 1);

  if (start >= totalBytes) {
    return res.status(416).json({ error: 'Requested range not satisfiable' });
  }

  try {
    const remoteRes = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MonetaOS/1.0',
        Range: `bytes=${start}-${end}`,
        Accept: 'application/octet-stream, */*',
      },
      redirect: 'follow',
    });

    if (!remoteRes.ok && remoteRes.status !== 206) {
      return res.status(remoteRes.status).json({
        error: `GitHub server responded with status ${remoteRes.status}: ${remoteRes.statusText}`,
      });
    }

    const arrayBuf = await remoteRes.arrayBuffer();
    const buffer = Buffer.from(arrayBuf);

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Length', buffer.length);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${totalBytes}`);
    res.setHeader('X-Chunk-Index', chunkIndex);
    res.setHeader('X-Total-Chunks', Math.ceil(totalBytes / chunkSize));
    res.send(buffer);
  } catch (err: any) {
    console.error(`[Proxy Chunk ${chunkIndex} Error]:`, err.message);
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.status(502).json({ error: err.message || `Failed to download chunk ${chunkIndex}` });
  }
});

// API: Direct stream upload of historical 10-year database (.db, .sqlite, or .zip up to 300MB+)
// Placed BEFORE express.json body parser to allow direct unbuffered piping of 40MB+ streams
app.get('/api/database/proxy-release-db', async (req, res) => {
  const targetUrl =
    (req.query.url as string) ||
    'https://github.com/gulatimayank21-png/MonetaOS/releases/download/v2.1.0/nifty500_historical.db.zip';
  try {
    const rangeHeader = (req.headers['range'] as string) || (req.query.range as string) || undefined;
    const remoteRes = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MonetaOS/1.0',
        Accept: 'application/octet-stream, */*',
        ...(rangeHeader ? { Range: rangeHeader } : {}),
      },
      redirect: 'follow',
    });

    if (!remoteRes.ok && remoteRes.status !== 206) {
      return res.status(remoteRes.status).json({
        error: `Remote GitHub release server returned ${remoteRes.status}: ${remoteRes.statusText}`,
      });
    }

    const contentLength = remoteRes.headers.get('content-length');
    if (contentLength) {
      res.setHeader('Content-Length', contentLength);
    }
    const contentRange = remoteRes.headers.get('content-range');
    if (contentRange) {
      res.setHeader('Content-Range', contentRange);
    }
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', 'attachment; filename="nifty500_historical.db"');
    res.setHeader('Access-Control-Allow-Origin', '*');

    if (remoteRes.body) {
      try {
        const nodeReadable = Readable.fromWeb(remoteRes.body as any);
        nodeReadable.pipe(res);
      } catch (streamErr) {
        // Fallback for older stream representations
        const buffer = await remoteRes.arrayBuffer();
        res.send(Buffer.from(buffer));
      }
    } else {
      const buffer = await remoteRes.arrayBuffer();
      res.send(Buffer.from(buffer));
    }
  } catch (err: any) {
    console.warn('[Proxy Download Error]:', err.message);
    if (!res.headersSent) {
      res.status(502).json({ error: err.message || 'Failed to proxy database download' });
    }
  }
});

// API: Lightweight HEAD freshness check for EOD Delta JSON from GitHub Pages
app.head('/api/database/proxy-delta', async (req, res) => {
  const targetUrl =
    (req.query.url as string) ||
    'https://gulatimayank21-png.github.io/MonetaOS_M1/latest_deltas.json';
  try {
    const remoteRes = await fetch(targetUrl, {
      method: 'HEAD',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MonetaOS/1.0',
      },
      signal: AbortSignal.timeout(4000),
    });

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'ETag, Last-Modified');
    const etag = remoteRes.headers.get('etag');
    const lastModified = remoteRes.headers.get('last-modified');
    if (etag) res.setHeader('ETag', etag);
    if (lastModified) res.setHeader('Last-Modified', lastModified);
    return res.status(remoteRes.status).end();
  } catch (err: any) {
    console.warn('[Proxy Delta HEAD Error]:', err.message);
    return res.status(502).end();
  }
});

// API: Proxy EOD Delta JSON from GitHub Pages (bypasses browser CORS / sandbox constraints)
app.get('/api/database/proxy-delta', async (req, res) => {
  const targetUrl =
    (req.query.url as string) ||
    'https://gulatimayank21-png.github.io/MonetaOS_M1/latest_deltas.json';
  try {
    const remoteRes = await fetch(targetUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MonetaOS/1.0',
        Accept: 'application/json',
      },
    });

    if (!remoteRes.ok) {
      return res.status(remoteRes.status).json({
        error: `Remote delta server returned ${remoteRes.status}: ${remoteRes.statusText}`,
      });
    }

    const data = await remoteRes.json();
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'ETag, Last-Modified');
    const etag = remoteRes.headers.get('etag');
    const lastModified = remoteRes.headers.get('last-modified');
    if (etag) res.setHeader('ETag', etag);
    if (lastModified) res.setHeader('Last-Modified', lastModified);
    res.setHeader('Content-Type', 'application/json');
    res.json(data);
  } catch (err: any) {
    console.warn('[Proxy Delta Error]:', err.message);
    if (!res.headersSent) {
      res.status(502).json({ error: err.message || 'Failed to proxy delta feed' });
    }
  }
});

// API: Corporate Action Alerts (remote GitHub Pages feed with local public/corporate_alerts.json fallback)
app.get('/api/corporate-actions', async (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const remoteUrl = `https://gulatimayank21-png.github.io/MonetaOS_M1/corporate_alerts.json?t=${Date.now()}`;
  try {
    const remoteRes = await fetch(remoteUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MonetaOS/1.0', Accept: 'application/json' },
      signal: AbortSignal.timeout(5000),
    });
    if (remoteRes.ok) {
      const json = await remoteRes.json();
      return res.json(json);
    }
  } catch (_) {}

  try {
    const localPath = path.join(process.cwd(), 'public', 'corporate_alerts.json');
    if (fs.existsSync(localPath)) {
      const raw = fs.readFileSync(localPath, 'utf-8');
      return res.json(JSON.parse(raw));
    }
  } catch (_) {}

  return res.json({ updated_at: null, alerts_count: 0, alerts: [] });
});

// API: Fetch 5-year adjusted daily OHLCV history from Yahoo Finance for gapped/new Nifty 500 symbols
app.get('/api/database/yahoo-history', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const rawSymbols = String(req.query.symbols || '').trim();
  const rangeStr = /^(1y|2y|5y|10y)$/i.test(String(req.query.range || ''))
    ? String(req.query.range)
    : '5y';

  const symbols = Array.from(
    new Set(
      rawSymbols
        .split(',')
        .map((s) => s.trim().toUpperCase().replace(/\.NS$/i, ''))
        .filter((s) => /^[A-Z0-9&-]{1,24}$/.test(s))
    )
  ).slice(0, 35);

  if (symbols.length === 0) {
    return res.status(400).json({ success: false, error: 'No valid symbols provided', items: [] });
  }

  const formatIstYmd = (unixSeconds: number): string => {
    const istMs = unixSeconds * 1000 + 5.5 * 3600 * 1000;
    return new Date(istMs).toISOString().slice(0, 10);
  };

  const items = await Promise.all(
    symbols.map(async (sym) => {
      try {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}.NS?range=${rangeStr}&interval=1d`;
        const remoteRes = await fetch(url, {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) MonetaOS/1.0',
            Accept: 'application/json',
          },
          signal: AbortSignal.timeout(10000),
        });
        if (!remoteRes.ok) return null;
        const payload = await remoteRes.json();
        const chart = payload?.chart?.result?.[0];
        if (!chart) return null;

        const timestamps: number[] = chart.timestamp || [];
        const quote = chart.indicators?.quote?.[0] || {};
        const opens: Array<number | null> = quote.open || [];
        const highs: Array<number | null> = quote.high || [];
        const lows: Array<number | null> = quote.low || [];
        const closes: Array<number | null> = quote.close || [];
        const volumes: Array<number | null> = quote.volume || [];

        const byDate = new Map<string, any>();
        for (let i = 0; i < timestamps.length; i++) {
          const ts = timestamps[i];
          const c = closes[i];
          if (ts == null || c == null || !Number.isFinite(c) || c <= 0) continue;
          const dtStr = formatIstYmd(ts);
          const o = opens[i] != null && Number.isFinite(opens[i] as number) ? (opens[i] as number) : c;
          const h = highs[i] != null && Number.isFinite(highs[i] as number) ? (highs[i] as number) : c;
          const l = lows[i] != null && Number.isFinite(lows[i] as number) ? (lows[i] as number) : c;
          const v = volumes[i] != null && Number.isFinite(volumes[i] as number) ? Math.round(volumes[i] as number) : 0;
          byDate.set(dtStr, {
            symbol: sym,
            trade_date: dtStr,
            open: Number(o.toFixed(2)),
            high: Number(h.toFixed(2)),
            low: Number(l.toFixed(2)),
            close: Number(c.toFixed(2)),
            volume: v,
          });
        }

        const candles = Array.from(byDate.values()).sort((a, b) =>
          a.trade_date.localeCompare(b.trade_date)
        );
        if (candles.length === 0) return null;
        return {
          symbol: sym,
          reason: 'Auto-heal Yahoo Finance 5y history',
          candle_count: candles.length,
          candles,
        };
      } catch {
        return null;
      }
    })
  );

  const validItems = items.filter((item): item is NonNullable<typeof item> => item !== null);
  res.json({ success: true, count: validItems.length, items: validItems });
});

app.post('/api/database/upload-historical-db', async (req, res) => {
  try {
    const filename = (req.headers['x-filename'] as string) || 'historical_market.db';
    console.log(`[Database Streaming Upload] Receiving ${filename}...`);

    const meta = await saveUploadedDatabaseStream(req, filename);
    console.log(
      `[Database Upload] Successfully mounted ${filename}! Found ${meta.uniqueSymbols} symbols, ${meta.totalRows} rows.`
    );

    res.json({
      success: true,
      message: `Successfully loaded database (${meta.totalRows.toLocaleString()} rows, ${meta.uniqueSymbols} symbols)`,
      database: meta,
    });
  } catch (err: any) {
    console.error('[Database Upload Error]:', err);
    res.status(500).json({ success: false, error: err.message || 'Failed to process database file' });
  }
});

app.use(express.json({ limit: '10mb' }));

// In-memory cache for live stock quotes (TTL: 5 minutes)
interface CachedQuote {
  timestamp: number;
  data: {
    symbol: string;
    cmp: number;
    lastClose: number;
    high52w: number;
    low52w: number;
    return1M: number;
    return3M: number;
    return1Y: number;
    currency: string;
    regularMarketTime: number;
  };
}

const quoteCache = new Map<string, CachedQuote>();
const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes

// Corporate Action & Rebranding Ticker Aliases
const SYMBOL_ALIASES: Record<string, string> = {
  ZOMATO: 'ETERNAL.NS',
  'ZOMATO.NS': 'ETERNAL.NS',
  TATAMOTORS: 'TMPV.NS',
  'TATAMOTORS.NS': 'TMPV.NS',
  LTI: 'LTIM.NS',
  'LTI.NS': 'LTIM.NS',
  MINDTREE: 'LTIM.NS',
  'MINDTREE.NS': 'LTIM.NS',
  MOTHERSUMI: 'MOTHERSON.NS',
  'MOTHERSUMI.NS': 'MOTHERSON.NS',
};

async function fetchRealStockQuote(symbol: string) {
  const upper = symbol.toUpperCase();
  const resolved = SYMBOL_ALIASES[upper] || (upper.endsWith('.NS') ? upper : `${upper}.NS`);
  const cleanSymbol = resolved;

  const cached = quoteCache.get(cleanSymbol);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${cleanSymbol}?range=1y&interval=1d`;
  const response = await fetch(url, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`Yahoo Finance responded with status ${response.status}`);
  }

  const json = await response.json();
  const result = json.chart?.result?.[0];
  if (!result) {
    throw new Error(`No chart data returned for ${cleanSymbol}`);
  }

  const meta = result.meta;
  const quote = result.indicators?.quote?.[0];
  const closes: number[] = (quote?.close || []).filter((c: any) => typeof c === 'number' && !isNaN(c));

  if (closes.length === 0) {
    throw new Error(`No valid closing price history for ${cleanSymbol}`);
  }

  const lastClose = Number((closes[closes.length - 1]).toFixed(2));
  const liveCmp = Number((meta.regularMarketPrice || lastClose).toFixed(2));
  const high52w = Number((meta.fiftyTwoWeekHigh || Math.max(...closes)).toFixed(2));
  const low52w = Number((meta.fiftyTwoWeekLow || Math.min(...closes)).toFixed(2));

  // Compute returns: 1M (~21 trading days), 3M (~63 trading days), 1Y (~252 trading days)
  const idx1M = Math.max(0, closes.length - 22);
  const idx3M = Math.max(0, closes.length - 64);
  const idx1Y = 0;

  const close1M = closes[idx1M] || lastClose;
  const close3M = closes[idx3M] || lastClose;
  const close1Y = closes[idx1Y] || lastClose;

  const return1M = Number((((lastClose / close1M) - 1) * 100).toFixed(1));
  const return3M = Number((((lastClose / close3M) - 1) * 100).toFixed(1));
  const return1Y = Number((((lastClose / close1Y) - 1) * 100).toFixed(1));

  const quoteData = {
    symbol: cleanSymbol,
    cmp: liveCmp,
    lastClose,
    high52w,
    low52w,
    return1M,
    return3M,
    return1Y,
    currency: meta.currency || 'INR',
    regularMarketTime: meta.regularMarketTime || Math.floor(Date.now() / 1000),
  };

  quoteCache.set(cleanSymbol, {
    timestamp: Date.now(),
    data: quoteData,
  });

  return quoteData;
}

// API: Single stock real live quote
app.get('/api/live-quote/:symbol', async (req, res) => {
  try {
    const symbol = req.params.symbol;
    const data = await fetchRealStockQuote(symbol);
    res.json({ success: true, data });
  } catch (error: any) {
    console.error(`Error fetching live quote for ${req.params.symbol}:`, error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Cache for macro indicators (60 seconds)
let macroCache: { timestamp: number; data: any } | null = null;

// API: Current macro circuit breakers and live values
app.get('/api/macro/circuit-breakers', async (req, res) => {
  try {
    if (macroCache && Date.now() - macroCache.timestamp < 60000) {
      return res.json(macroCache.data);
    }

    let n500Level = 0;
    let n500Ema200 = 0;
    let n500Dma200 = 0;
    let vixLevel = 0;
    // Breadth (> 50 EMA) is computed authoritatively client-side from SQLite daily_ohlcv;
    // avoid hardcoded static breadth percentages (e.g. 62.4%).
    const breadthPct: number | null = null;

    // 1. Fetch Nifty 500 (^CRSLDX)
    try {
      const n500Res = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/%5ECRSLDX?interval=1d&range=1y', {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      });
      if (n500Res.ok) {
        const n500Json = await n500Res.json();
        const closes: number[] = (n500Json?.chart?.result?.[0]?.indicators?.quote?.[0]?.close || []).filter(
          (c: any) => typeof c === 'number' && !isNaN(c)
        );
        if (closes.length > 50) {
          n500Level = Number(closes[closes.length - 1].toFixed(2));
          let ema = closes[0];
          const k = 2 / (200 + 1);
          for (let i = 1; i < closes.length; i++) {
            ema = closes[i] * k + ema * (1 - k);
          }
          n500Ema200 = Number(ema.toFixed(2));
          const lookback200 = closes.slice(Math.max(0, closes.length - 200));
          n500Dma200 = Number((lookback200.reduce((a, b) => a + b, 0) / lookback200.length).toFixed(2));
        }
      }
    } catch (e: any) {
      console.warn('[Macro API] NIFTY 500 fetch failed, using fallback:', e.message);
    }

    // 2. Fetch India VIX (^INDIAVIX)
    try {
      const vixRes = await fetch('https://query1.finance.yahoo.com/v8/finance/chart/%5EINDIAVIX?interval=1d&range=5d', {
        headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/json' },
      });
      if (vixRes.ok) {
        const vixJson = await vixRes.json();
        const vixCloses: number[] = (vixJson?.chart?.result?.[0]?.indicators?.quote?.[0]?.close || []).filter(
          (c: any) => typeof c === 'number' && !isNaN(c)
        );
        if (vixCloses.length > 0) {
          vixLevel = Number(vixCloses[vixCloses.length - 1].toFixed(2));
        } else {
          const regPrice = vixJson?.chart?.result?.[0]?.meta?.regularMarketPrice;
          if (typeof regPrice === 'number') vixLevel = Number(regPrice.toFixed(2));
        }
      }
    } catch (e: any) {
      console.warn('[Macro API] India VIX fetch failed, using fallback:', e.message);
    }

    // Calculate diffs and statuses (N500 < 200 SMA, VIX > 30; true 50-EMA breadth computed from SQLite)
    const activeBenchmarkMa = n500Dma200; // 200 SMA
    const n500DiffPct = activeBenchmarkMa > 0 ? Number((((n500Level - activeBenchmarkMa) / activeBenchmarkMa) * 100).toFixed(2)) : 0;
    const isBenchmarkTriggered = n500Level > 0 && activeBenchmarkMa > 0 && n500Level < activeBenchmarkMa;
    const isVixTriggered = vixLevel > 30;
    const isBreadthTriggered = breadthPct !== null && breadthPct < 40;

    const triggeredRules: string[] = [];
    if (isBenchmarkTriggered) triggeredRules.push(`NIFTY 500 (${n500Level}) < 200 SMA (${activeBenchmarkMa})`);
    if (isVixTriggered) triggeredRules.push(`India VIX (${vixLevel}) > 30`);
    if (isBreadthTriggered) triggeredRules.push(`Market Breadth (${breadthPct}%) < 40%`);

    const isDefensiveCash = triggeredRules.length > 0;

    const payload = {
      success: true,
      timestamp: new Date().toISOString(),
      regime: isDefensiveCash ? 'Defensive Cash Preservation' : '100% Equity Regime',
      isDefensiveCash,
      activeBreakersCount: triggeredRules.length,
      triggeredRules,
      benchmark: {
        name: 'NIFTY 500',
        symbol: '^CRSLDX',
        level: n500Level,
        ma200: n500Ema200,
        dma200: n500Dma200,
        sma200: n500Dma200,
        ema200: n500Ema200,
        maType: '200_DMA',
        diffPct: n500DiffPct,
        status: isBenchmarkTriggered ? 'TRIGGERED' : 'SAFE',
        label: isBenchmarkTriggered ? `Below 200 SMA (${n500DiffPct}%)` : `Above 200 SMA (+${n500DiffPct}%)`,
      },
      vix: {
        name: 'India VIX',
        symbol: '^INDIAVIX',
        level: vixLevel,
        threshold: 30,
        status: isVixTriggered ? 'SPIKE' : 'CALM',
        label: isVixTriggered ? `High Volatility (> 30)` : `Normal Volatility (< 30)`,
      },
      breadth: {
        name: 'Market Breadth',
        indicator: '50_EMA',
        currentPct: breadthPct,
        exitThresholdPct: 40,
        reEntryThresholdPct: 40,
        status: breadthPct === null ? 'PENDING_EOD' : isBreadthTriggered ? 'BREAKDOWN' : 'HEALTHY',
        label:
          breadthPct === null
            ? 'Pending SQLite EOD 50-EMA Breadth'
            : isBreadthTriggered
            ? 'Breadth Breakdown (< 40%)'
            : 'Healthy Participation (≥ 40%)',
      },
    };

    macroCache = { timestamp: Date.now(), data: payload };
    res.json(payload);
  } catch (error: any) {
    console.error('Error generating macro circuit breakers payload:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// Official NSE India Archive Index URLs
const NSE_INDEX_URLS: Record<string, string> = {
  nifty500: 'https://archives.nseindia.com/content/indices/ind_nifty500list.csv',
  nifty50: 'https://archives.nseindia.com/content/indices/ind_nifty50list.csv',
  niftynext50: 'https://archives.nseindia.com/content/indices/ind_niftynext50list.csv',
  niftymidcap150: 'https://archives.nseindia.com/content/indices/ind_niftymidcap150list.csv',
  niftysmallcap250: 'https://archives.nseindia.com/content/indices/ind_niftysmallcap250list.csv',
};

// API: Pull live constituents directly from official NSE India archives
app.get('/api/nse/fetch-index/:indexKey', async (req, res) => {
  try {
    const indexKey = req.params.indexKey.toLowerCase();
    const url = NSE_INDEX_URLS[indexKey];
    if (!url) {
      return res.status(400).json({
        success: false,
        error: `Unknown index: ${indexKey}. Available: ${Object.keys(NSE_INDEX_URLS).join(', ')}`,
      });
    }

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        Accept: 'text/csv,text/plain,*/*',
      },
    });

    if (!response.ok) {
      throw new Error(`NSE archive responded with status ${response.status}`);
    }

    const text = await response.text();
    const lines = text.trim().split('\n');
    const header = lines[0].split(',');
    
    // Find index columns
    const symIdx = header.findIndex((h) => /symbol/i.test(h));
    const nameIdx = header.findIndex((h) => /company\s*name/i.test(h));
    const indIdx = header.findIndex((h) => /industry/i.test(h));
    const isinIdx = header.findIndex((h) => /isin/i.test(h));

    const constituents: any[] = [];
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line) continue;
      const cols = line.split(',');
      const rawSymbol = cols[symIdx !== -1 ? symIdx : 2]?.trim();
      if (!rawSymbol || rawSymbol.startsWith('DUMMY')) continue;

      let symbol = rawSymbol.toUpperCase();
      let name = cols[nameIdx !== -1 ? nameIdx : 0]?.trim() || `${symbol} Ltd.`;
      const sector = cols[indIdx !== -1 ? indIdx : 1]?.trim() || 'Diversified';
      const isin = isinIdx !== -1 ? cols[isinIdx]?.trim() : '';

      // Alias resolution
      if (symbol === 'ZOMATO') {
        symbol = 'ETERNAL';
        name = 'Eternal Ltd.';
      } else if (symbol === 'TATAMOTORS') {
        symbol = 'TMPV';
        name = 'Tata Motors Passenger Vehicles Ltd.';
      }

      let category = 'Small Cap';
      if (indexKey === 'nifty50' || indexKey === 'niftynext50') {
        category = 'Large Cap';
      } else if (indexKey === 'niftymidcap150') {
        category = 'Mid Cap';
      }

      constituents.push({
        id: symbol.toLowerCase(),
        symbol: `${symbol}.NS`,
        ticker: symbol,
        name,
        sector,
        category,
        isin,
      });
    }

    res.json({
      success: true,
      indexKey,
      count: constituents.length,
      constituents,
    });
  } catch (error: any) {
    console.error('Error fetching NSE index CSV:', error.message);
    res.status(500).json({ success: false, error: error.message });
  }
});

// API: Batch live quotes (supports up to 500 symbols)
app.post('/api/live-quotes-batch', async (req, res) => {
  try {
    const { symbols } = req.body;
    if (!Array.isArray(symbols)) {
      return res.status(400).json({ success: false, error: 'Symbols must be an array' });
    }

    // Process up to 500 symbols in concurrent chunks of 25
    const targetSymbols = symbols.slice(0, 500);
    const results: Record<string, any> = {};

    const chunkSize = 25;
    for (let i = 0; i < targetSymbols.length; i += chunkSize) {
      const chunk = targetSymbols.slice(i, i + chunkSize);
      await Promise.all(
        chunk.map(async (sym: string) => {
          try {
            const q = await fetchRealStockQuote(sym);
            results[sym.toUpperCase().replace(/\.NS$/, '')] = q;
          } catch {
            // Ignore individual symbol failures
          }
        })
      );
    }

    res.json({ success: true, count: Object.keys(results).length, quotes: results });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error.message });
  }
});

// API: Nightly universe refresh status
app.get('/api/universe/sync-status', (req, res) => {
  try {
    const status = readSyncStatus();
    res.json({ success: true, status });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Trigger or test nightly sync (supports ?forceFail=true for failure testing)
app.post('/api/universe/trigger-nightly-sync', async (req, res) => {
  try {
    const { forceFail, failureReason } = req.body || {};
    const result = await executeNightlySync({
      forceFail: Boolean(forceFail),
      failureReason,
    });
    res.json({ success: !result.hasFailure, ...result });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Random cherry-pick CMP verification across independent sources
app.get('/api/audit/random-cherry-pick', async (req, res) => {
  try {
    const count = parseInt(req.query.count as string) || 5;
    const audits = await cherryPickRandomStocksForAudit(undefined, count, Date.now());
    res.json({ success: true, count: audits.length, audits });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Verify single stock CMP against secondary source
app.get('/api/audit/verify-stock/:ticker', async (req, res) => {
  try {
    const ticker = req.params.ticker.toUpperCase();
    const live = await fetchRealStockQuote(ticker);
    const audit = await verifyQuoteCrossSource({
      ticker,
      symbol: `${ticker}.NS`,
      cmp: live.cmp,
      lastClose: live.lastClose,
      high52w: live.high52w,
    });
    res.json({ success: true, audit });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// API: Get status of historical 10-year OHLCV database
app.get('/api/database/status', (req, res) => {
  try {
    const meta = getDatabaseMetadata();
    res.json({ success: true, database: meta });
  } catch (err: any) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// Background Automated Nightly Universe Sync Scheduler
setInterval(async () => {
  try {
    console.log('[Nightly Scheduler] Checking automated universe refresh...');
    await executeNightlySync({ fetchLiveFromNSE: true });
  } catch (err) {
    console.error('[Nightly Scheduler] Error during scheduled sync:', err);
  }
}, 12 * 60 * 60 * 1000); // Check every 12 hours (and at midnight EOD)

// API: Healthcheck
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', cacheSize: quoteCache.size });
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
