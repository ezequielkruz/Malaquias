import type {
  BankAssetItem,
  CachedQuoteEntry,
  MarketRatesCache,
} from '../types/finance';
import {
  DEFAULT_CDI_ANUAL,
  DEFAULT_SELIC_ANUAL,
  roundCurrencyCents,
} from './investments';
import { toTimestampMs } from './format';

export const MARKET_CACHE_STORAGE_KEY = 'gestor_financeiro_3_10_market_cache';
export const MARKET_CACHE_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

const CRYPTO_COINGECKO_IDS: Record<string, string> = {
  BTC: 'bitcoin',
  ETH: 'ethereum',
  XRP: 'ripple',
  BNB: 'binancecoin',
  SOL: 'solana',
  ADA: 'cardano',
  DOGE: 'dogecoin',
  USDT: 'tether',
  USDC: 'usd-coin',
  LTC: 'litecoin',
  LINK: 'chainlink',
  DOT: 'polkadot',
  AVAX: 'avalanche-2',
  MATIC: 'matic-network',
  POL: 'matic-network',
  TON: 'the-open-network',
  TRX: 'tron',
  SHIB: 'shiba-inu',
};

export function createDefaultMarketRatesCache(
  nowIso: string = new Date().toISOString(),
): MarketRatesCache {
  return {
    cdiAnual: DEFAULT_CDI_ANUAL,
    selicAnual: DEFAULT_SELIC_ANUAL,
    cdiManualOverride: null,
    source: 'default',
    updatedAt: nowIso,
    feriadosNacionaisCustom: [],
    quotes: {},
  };
}

export function sanitizeMarketRatesCache(
  raw?: Partial<MarketRatesCache> | null,
): MarketRatesCache {
  const base = createDefaultMarketRatesCache();
  if (!raw || typeof raw !== 'object') return base;

  const nextQuotes: Record<string, CachedQuoteEntry> = {};
  if (raw.quotes && typeof raw.quotes === 'object') {
    for (const [key, entry] of Object.entries(raw.quotes)) {
      if (!entry || typeof entry !== 'object') continue;
      const ticker = String(entry.ticker || key || '')
        .trim()
        .toUpperCase();
      const priceBRL = Number(entry.priceBRL);
      if (!ticker || !Number.isFinite(priceBRL) || priceBRL <= 0) continue;
      nextQuotes[ticker] = {
        ticker,
        priceBRL: priceBRL >= 1 ? roundCurrencyCents(priceBRL) : priceBRL,
        currency: entry.currency || 'BRL',
        source:
          entry.source === 'network' || entry.source === 'manual'
            ? entry.source
            : 'cache',
        updatedAt: entry.updatedAt || base.updatedAt,
        ...(entry.name ? { name: String(entry.name) } : {}),
      };
    }
  }

  const validSources: MarketRatesCache['source'][] = [
    'brasilapi',
    'bcb',
    'manual',
    'default',
  ];

  const customHolidays = Array.isArray(raw.feriadosNacionaisCustom)
    ? Array.from(
        new Set(
          raw.feriadosNacionaisCustom
            .map((h) => String(h || '').trim())
            .filter((h) => /^\d{4}-\d{2}-\d{2}$/.test(h) || /^\d{2}-\d{2}$/.test(h)),
        ),
      )
    : [];

  return {
    cdiAnual:
      typeof raw.cdiAnual === 'number' && Number.isFinite(raw.cdiAnual) && raw.cdiAnual > 0
        ? raw.cdiAnual
        : DEFAULT_CDI_ANUAL,
    selicAnual:
      typeof raw.selicAnual === 'number' &&
      Number.isFinite(raw.selicAnual) &&
      raw.selicAnual > 0
        ? raw.selicAnual
        : DEFAULT_SELIC_ANUAL,
    cdiManualOverride:
      typeof raw.cdiManualOverride === 'number' &&
      Number.isFinite(raw.cdiManualOverride) &&
      raw.cdiManualOverride > 0
        ? raw.cdiManualOverride
        : null,
    source: validSources.includes(raw.source as MarketRatesCache['source'])
      ? (raw.source as MarketRatesCache['source'])
      : 'default',
    updatedAt: typeof raw.updatedAt === 'string' && raw.updatedAt ? raw.updatedAt : base.updatedAt,
    ...(raw.lastAttemptAt ? { lastAttemptAt: String(raw.lastAttemptAt) } : {}),
    ...(raw.lastError ? { lastError: String(raw.lastError) } : {}),
    feriadosNacionaisCustom: customHolidays,
    quotes: nextQuotes,
  };
}

export function loadMarketRatesCache(): MarketRatesCache {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createDefaultMarketRatesCache();
  }
  try {
    const raw = window.localStorage.getItem(MARKET_CACHE_STORAGE_KEY);
    if (!raw) return createDefaultMarketRatesCache();
    return sanitizeMarketRatesCache(JSON.parse(raw) as Partial<MarketRatesCache>);
  } catch {
    return createDefaultMarketRatesCache();
  }
}

export function saveMarketRatesCache(cache: MarketRatesCache): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(
      MARKET_CACHE_STORAGE_KEY,
      JSON.stringify(sanitizeMarketRatesCache(cache)),
    );
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function mergeMarketRatesCaches(
  current: MarketRatesCache | undefined,
  incoming: MarketRatesCache | undefined,
): MarketRatesCache {
  const base = sanitizeMarketRatesCache(current);
  if (!incoming) return base;
  const imp = sanitizeMarketRatesCache(incoming);

  const curTs = toTimestampMs(base.updatedAt);
  const impTs = toTimestampMs(imp.updatedAt);

  const mergedQuotes: Record<string, CachedQuoteEntry> = { ...base.quotes };
  for (const [ticker, impQuote] of Object.entries(imp.quotes)) {
    const existing = mergedQuotes[ticker];
    if (!existing || toTimestampMs(impQuote.updatedAt) > toTimestampMs(existing.updatedAt)) {
      mergedQuotes[ticker] = impQuote;
    }
  }

  const mergedHolidays = Array.from(
    new Set([
      ...(base.feriadosNacionaisCustom || []),
      ...(imp.feriadosNacionaisCustom || []),
    ]),
  );

  const takeIncomingRates =
    imp.source !== 'default' && (base.source === 'default' || impTs > curTs);

  return {
    cdiAnual: takeIncomingRates ? imp.cdiAnual : base.cdiAnual,
    selicAnual: takeIncomingRates ? imp.selicAnual : base.selicAnual,
    cdiManualOverride:
      imp.cdiManualOverride && impTs > curTs
        ? imp.cdiManualOverride
        : base.cdiManualOverride ?? imp.cdiManualOverride ?? null,
    source: takeIncomingRates ? imp.source : base.source,
    updatedAt: takeIncomingRates ? imp.updatedAt : base.updatedAt,
    feriadosNacionaisCustom: mergedHolidays,
    quotes: mergedQuotes,
  };
}

export function isMarketCacheExpired(
  cache: MarketRatesCache,
  nowMs: number = Date.now(),
  ttlMs: number = MARKET_CACHE_TTL_MS,
): boolean {
  if (cache.source === 'default') return true;
  const updatedMs = toTimestampMs(cache.updatedAt);
  if (!updatedMs) return true;
  return nowMs - updatedMs >= ttlMs;
}

async function fetchJsonWithTimeout(
  url: string,
  fetchFn: typeof fetch,
  timeoutMs = 5500,
): Promise<unknown> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer =
    controller !== null
      ? setTimeout(() => {
          controller.abort();
        }, timeoutMs)
      : null;

  try {
    const res = await fetchFn(url, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal: controller?.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    if (timer !== null) clearTimeout(timer);
  }
}

export async function fetchBrazilianRates(
  fetchFn: typeof fetch = fetch,
): Promise<{ cdiAnual: number; selicAnual: number; source: 'brasilapi' | 'bcb' } | null> {
  // 1. Try BrasilAPI (/api/taxas/v1)
  try {
    const data = await fetchJsonWithTimeout(
      'https://brasilapi.com.br/api/taxas/v1',
      fetchFn,
    );
    if (Array.isArray(data)) {
      let cdi = 0;
      let selic = 0;
      for (const item of data) {
        if (!item || typeof item !== 'object') continue;
        const nome = String((item as { nome?: string }).nome || '').toUpperCase();
        const valor = Number((item as { valor?: number }).valor);
        if (!Number.isFinite(valor) || valor <= 0) continue;
        if (nome === 'CDI') cdi = valor;
        if (nome === 'SELIC') selic = valor;
      }
      if (cdi > 0 || selic > 0) {
        return {
          cdiAnual: cdi > 0 ? cdi : Math.max(0.1, selic - 0.1),
          selicAnual: selic > 0 ? selic : cdi + 0.1,
          source: 'brasilapi',
        };
      }
    }
  } catch {
    // Fallback to Banco Central SGS below
  }

  // 2. Fallback: Banco Central do Brasil (SGS serie 4389 CDI anualizado / 432 Selic Meta)
  try {
    const [cdiRes, selicRes] = await Promise.allSettled([
      fetchJsonWithTimeout(
        'https://api.bcb.gov.br/dados/serie/bcdata.sgs.4389/dados/ultimos/1?formato=json',
        fetchFn,
      ),
      fetchJsonWithTimeout(
        'https://api.bcb.gov.br/dados/serie/bcdata.sgs.432/dados/ultimos/1?formato=json',
        fetchFn,
      ),
    ]);

    const parseSgsValue = (payload: unknown): number => {
      if (!Array.isArray(payload) || payload.length === 0) return 0;
      const rawVal = String((payload[0] as { valor?: string | number })?.valor || '')
        .replace(',', '.')
        .trim();
      const num = Number(rawVal);
      return Number.isFinite(num) && num > 0 ? num : 0;
    };

    const cdi = cdiRes.status === 'fulfilled' ? parseSgsValue(cdiRes.value) : 0;
    const selic = selicRes.status === 'fulfilled' ? parseSgsValue(selicRes.value) : 0;
    if (cdi > 0 || selic > 0) {
      return {
        cdiAnual: cdi > 0 ? cdi : Math.max(0.1, selic - 0.1),
        selicAnual: selic > 0 ? selic : cdi + 0.1,
        source: 'bcb',
      };
    }
  } catch {
    // Give up cleanly so offline cache takes over
  }

  return null;
}

export async function fetchTickerQuotesBRL(
  assets: BankAssetItem[],
  fetchFn: typeof fetch = fetch,
): Promise<Record<string, CachedQuoteEntry>> {
  const quotes: Record<string, CachedQuoteEntry> = {};
  const nowIso = new Date().toISOString();

  const cryptoTickers = new Set<string>();
  const b3Tickers = new Set<string>();

  for (const asset of assets) {
    const ticker = String(asset.ticker || '')
      .trim()
      .toUpperCase();
    if (!ticker) continue;
    if (asset.categoriaAtivo === 'cripto' || CRYPTO_COINGECKO_IDS[ticker]) {
      cryptoTickers.add(ticker);
    } else if (asset.categoriaAtivo === 'bolsa') {
      b3Tickers.add(ticker);
    }
  }

  // 1. Fetch Crypto via CoinGecko (CORS-friendly) with AwesomeAPI fallback
  if (cryptoTickers.size > 0) {
    const idToTickers = new Map<string, string[]>();
    for (const ticker of cryptoTickers) {
      const cgId = CRYPTO_COINGECKO_IDS[ticker];
      if (!cgId) continue;
      const list = idToTickers.get(cgId) || [];
      list.push(ticker);
      idToTickers.set(cgId, list);
    }

    if (idToTickers.size > 0) {
      try {
        const idsParam = Array.from(idToTickers.keys()).join(',');
        const data = (await fetchJsonWithTimeout(
          `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(idsParam)}&vs_currencies=brl`,
          fetchFn,
        )) as Record<string, { brl?: number }>;

        if (data && typeof data === 'object') {
          for (const [cgId, tickers] of idToTickers.entries()) {
            const brl = Number(data[cgId]?.brl);
            if (Number.isFinite(brl) && brl > 0) {
              for (const t of tickers) {
                quotes[t] = {
                  ticker: t,
                  priceBRL: brl >= 1 ? roundCurrencyCents(brl) : brl,
                  currency: 'BRL',
                  source: 'network',
                  updatedAt: nowIso,
                };
              }
            }
          }
        }
      } catch {
        // Fallback to AwesomeAPI for missing crypto pairs (e.g. BTC-BRL, ETH-BRL, XRP-BRL)
        const remainingPairs = Array.from(cryptoTickers)
          .filter((t) => !quotes[t])
          .map((t) => `${t}-BRL`);
        if (remainingPairs.length > 0) {
          try {
            const awesomeData = (await fetchJsonWithTimeout(
              `https://economia.awesomeapi.com.br/json/last/${remainingPairs.join(',')}`,
              fetchFn,
            )) as Record<string, { bid?: string; name?: string }>;
            if (awesomeData && typeof awesomeData === 'object') {
              for (const ticker of cryptoTickers) {
                const entry = awesomeData[`${ticker}BRL`];
                const bid = Number(entry?.bid);
                if (Number.isFinite(bid) && bid > 0) {
                  quotes[ticker] = {
                    ticker,
                    priceBRL: bid >= 1 ? roundCurrencyCents(bid) : bid,
                    currency: 'BRL',
                    source: 'network',
                    updatedAt: nowIso,
                    name: entry?.name,
                  };
                }
              }
            }
          } catch {
            // Silent fallback to local cache
          }
        }
      }
    }
  }

  // 2. Fetch B3 stocks/FIIs/ETFs via brapi.dev public quote endpoint
  for (const ticker of b3Tickers) {
    try {
      const data = (await fetchJsonWithTimeout(
        `https://brapi.dev/api/quote/${encodeURIComponent(ticker)}`,
        fetchFn,
      )) as {
        results?: Array<{
          symbol?: string;
          regularMarketPrice?: number;
          shortName?: string;
        }>;
      };
      const first = data?.results?.[0];
      const price = Number(first?.regularMarketPrice);
      if (Number.isFinite(price) && price > 0) {
        quotes[ticker] = {
          ticker,
          priceBRL: roundCurrencyCents(price),
          currency: 'BRL',
          source: 'network',
          updatedAt: nowIso,
          name: first?.shortName,
        };
      }
    } catch {
      // Keep existing cached quote on failure / rate-limit
    }
  }

  return quotes;
}

export interface SyncMarketResult {
  cache: MarketRatesCache;
  origin: 'network' | 'cache' | 'offline';
  updatedRates: boolean;
  updatedTickers: string[];
  message: string;
}

export async function syncMarketRatesAndQuotes(
  currentCache: MarketRatesCache,
  assets: BankAssetItem[] = [],
  options: {
    force?: boolean;
    fetchFn?: typeof fetch;
    isOnline?: boolean;
  } = {},
): Promise<SyncMarketResult> {
  const sanitized = sanitizeMarketRatesCache(currentCache);
  const online =
    typeof options.isOnline === 'boolean'
      ? options.isOnline
      : typeof navigator !== 'undefined'
        ? navigator.onLine
        : true;

  if (!online) {
    return {
      cache: {
        ...sanitized,
        lastAttemptAt: new Date().toISOString(),
      },
      origin: 'offline',
      updatedRates: false,
      updatedTickers: [],
      message: 'Modo offline: usando taxas e cotações salvas no cache local.',
    };
  }

  if (!options.force && !isMarketCacheExpired(sanitized)) {
    return {
      cache: sanitized,
      origin: 'cache',
      updatedRates: false,
      updatedTickers: [],
      message: 'Usando cache local recente (atualizado nas últimas horas).',
    };
  }

  const fetchFn = options.fetchFn || fetch;
  const nowIso = new Date().toISOString();

  const [ratesResult, quotesResult] = await Promise.all([
    fetchBrazilianRates(fetchFn),
    fetchTickerQuotesBRL(assets, fetchFn),
  ]);

  const updatedTickers = Object.keys(quotesResult);
  const updatedRates = Boolean(ratesResult);

  if (!updatedRates && updatedTickers.length === 0) {
    const nextCache: MarketRatesCache = {
      ...sanitized,
      lastAttemptAt: nowIso,
      lastError: 'Não foi possível consultar as APIs no momento; mantendo cache local.',
    };
    saveMarketRatesCache(nextCache);
    return {
      cache: nextCache,
      origin: 'cache',
      updatedRates: false,
      updatedTickers: [],
      message:
        'Sem resposta externa no momento — mantendo última taxa e cotações salvas no cache local.',
    };
  }

  const mergedQuotes: Record<string, CachedQuoteEntry> = { ...sanitized.quotes };
  for (const [ticker, q] of Object.entries(quotesResult)) {
    mergedQuotes[ticker] = q;
  }

  const nextCache: MarketRatesCache = sanitizeMarketRatesCache({
    ...sanitized,
    cdiAnual: ratesResult ? ratesResult.cdiAnual : sanitized.cdiAnual,
    selicAnual: ratesResult ? ratesResult.selicAnual : sanitized.selicAnual,
    source: ratesResult ? ratesResult.source : sanitized.source,
    updatedAt: ratesResult ? nowIso : sanitized.updatedAt,
    lastAttemptAt: nowIso,
    lastError: undefined,
    quotes: mergedQuotes,
  });

  saveMarketRatesCache(nextCache);

  const parts: string[] = [];
  if (ratesResult) {
    parts.push(
      `CDI ${ratesResult.cdiAnual.toFixed(2)}% e Selic ${ratesResult.selicAnual.toFixed(2)}% via ${ratesResult.source === 'brasilapi' ? 'BrasilAPI' : 'Banco Central'}`,
    );
  }
  if (updatedTickers.length > 0) {
    parts.push(`${updatedTickers.length} cotação(ões) atualizada(s) (${updatedTickers.join(', ')})`);
  }

  return {
    cache: nextCache,
    origin: 'network',
    updatedRates,
    updatedTickers,
    message: `Atualizado da rede: ${parts.join(' · ')}.`,
  };
}
