import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAssetValuation,
  computeDailyBusinessDayRate,
  countBusinessDaysBR,
  createUniqueUuid,
  isBrazilianBusinessDay,
  parseIsoDateUTC,
  reconcileBanksWithAssets,
} from './investments';
import {
  createDefaultMarketRatesCache,
  fetchBrazilianRates,
  fetchTickerQuotesBRL,
  isMarketCacheExpired,
  mergeMarketRatesCaches,
  syncMarketRatesAndQuotes,
} from './marketSync';
import type { BankAccount, BankAssetItem, MarketRatesCache } from '../types/finance';

test('countBusinessDaysBR skips Saturdays, Sundays, fixed holidays (incl. Nov 20), movable holidays, and custom holidays', () => {
  // Same day -> 0
  assert.equal(countBusinessDaysBR('2026-11-23', '2026-11-23'), 0);
  // Future dataBase -> 0
  assert.equal(countBusinessDaysBR('2026-11-25', '2026-11-23'), 0);

  // Friday 2026-11-27 -> Monday 2026-11-30: skips Sat 28 & Sun 29 -> 1 business day
  assert.equal(countBusinessDaysBR('2026-11-27', '2026-11-30'), 1);

  // Thursday 2026-11-19 -> Monday 2026-11-23:
  // Fri Nov 20 (Consciência Negra holiday), Sat 21, Sun 22 skipped -> only Mon 23 counts (1)
  assert.equal(isBrazilianBusinessDay(parseIsoDateUTC('2026-11-20')!), false);
  assert.equal(countBusinessDaysBR('2026-11-19', '2026-11-23'), 1);

  // Good Friday 2026-04-03 (Easter 2026-04-05)
  assert.equal(isBrazilianBusinessDay(parseIsoDateUTC('2026-04-03')!), false);
  assert.equal(countBusinessDaysBR('2026-04-02', '2026-04-06'), 1); // only Mon Apr 6

  // Carnaval 2026 (Mon 2026-02-16 & Tue 2026-02-17)
  assert.equal(isBrazilianBusinessDay(parseIsoDateUTC('2026-02-16')!), false);
  assert.equal(isBrazilianBusinessDay(parseIsoDateUTC('2026-02-17')!), false);
  assert.equal(countBusinessDaysBR('2026-02-13', '2026-02-18'), 1); // only Wed Feb 18

  // Corpus Christi 2026-06-04
  assert.equal(isBrazilianBusinessDay(parseIsoDateUTC('2026-06-04')!), false);

  // Custom holiday skips extra date
  assert.equal(
    countBusinessDaysBR('2026-11-27', '2026-11-30', {
      customHolidays: ['2026-11-30'],
    }),
    0,
  );
});

test('computeDailyBusinessDayRate and computeAssetValuation calculate CDI, prefixada, and quote valuations accurately', () => {
  const cdiAnual = 10.65;
  const pctCdi = 100;
  const expectedDaily = Math.pow(1 + (cdiAnual / 100) * (pctCdi / 100), 1 / 252) - 1;
  assert.ok(Math.abs(computeDailyBusinessDayRate(cdiAnual, pctCdi) - expectedDaily) < 1e-12);

  const cache: MarketRatesCache = {
    ...createDefaultMarketRatesCache('2026-11-30T10:00:00.000Z'),
    cdiAnual: 10.65,
    selicAnual: 10.75,
    source: 'brasilapi',
    quotes: {
      BTC: {
        ticker: 'BTC',
        priceBRL: 500000,
        currency: 'BRL',
        source: 'network',
        updatedAt: '2026-11-30T10:00:00.000Z',
      },
      PETR4: {
        ticker: 'PETR4',
        priceBRL: 38.5,
        currency: 'BRL',
        source: 'network',
        updatedAt: '2026-11-30T10:00:00.000Z',
      },
    },
  };

  // Caixinha 100% CDI with R$ 10.000,00 over 10 business days (2026-11-02 is holiday -> 2026-11-03..2026-11-16)
  // Nov 2026: 3,4,5,6 (4), 9,10,11,12,13 (5), 16 (1) = 10 business days
  const caixinha: BankAssetItem = {
    id: createUniqueUuid('asset'),
    nome: 'Caixinha Reserva',
    bancoId: 'bank_nubank',
    bancoNome: 'Nubank',
    categoriaAtivo: 'caixinha',
    valorBase: 10000,
    percentualCdi: 100,
    dataBase: '2026-11-02',
  };
  const caixinhaVal = computeAssetValuation(caixinha, cache, '2026-11-16');
  assert.equal(caixinhaVal.diasUteis, 10);
  assert.equal(caixinhaVal.valorConfirmado, 10000);
  const expectedFinal =
    Math.round(10000 * Math.pow(1 + expectedDaily, 10) * 100) / 100;
  assert.equal(caixinhaVal.valorEstimadoAtualizado, expectedFinal);
  assert.equal(
    caixinhaVal.rendimentoEstimado,
    Math.round((expectedFinal - 10000) * 100) / 100,
  );
  assert.ok(caixinhaVal.rendimentoEstimado > 35 && caixinhaVal.rendimentoEstimado < 45);

  // Manual CDI override takes precedence
  const overriddenCache: MarketRatesCache = { ...cache, cdiManualOverride: 15 };
  const overrideVal = computeAssetValuation(caixinha, overriddenCache, '2026-11-16');
  assert.ok(overrideVal.rendimentoEstimado > caixinhaVal.rendimentoEstimado);

  // Prefixada 12% a.a.
  const prefixado: BankAssetItem = {
    id: 'asset_pref',
    nome: 'Tesouro Prefixado',
    bancoId: 'bank_nubank',
    bancoNome: 'Nubank',
    categoriaAtivo: 'renda_fixa_prefixada',
    valorBase: 5000,
    percentualCdi: 100,
    taxaAnualManual: 12,
    dataBase: '2026-11-02',
  };
  const prefVal = computeAssetValuation(prefixado, cache, '2026-11-16');
  assert.equal(prefVal.valuationMode, 'prefixada');
  assert.ok(prefVal.rendimentoEstimado > 20);

  // Crypto / Bolsa quote valuation
  const btcAsset: BankAssetItem = {
    id: 'asset_btc',
    nome: 'Bitcoin',
    bancoId: 'bank_nubank',
    bancoNome: 'Nubank',
    categoriaAtivo: 'cripto',
    valorBase: 4500,
    percentualCdi: 100,
    ticker: 'BTC',
    quantidade: 0.01,
    dataBase: '2026-11-01',
  };
  const btcVal = computeAssetValuation(btcAsset, cache, '2026-11-16');
  assert.equal(btcVal.valuationMode, 'cotacao');
  assert.equal(btcVal.valorEstimadoAtualizado, 5000);
  assert.equal(btcVal.rendimentoEstimado, 500);
});

test('reconcileBanksWithAssets sums caixinha, investimentos, and criptomoedas into BankAccount without clobbering manual buckets', () => {
  const banks: BankAccount[] = [
    {
      id: 'bank_nubank',
      nome: 'Nubank',
      saldoConta: 1500,
      descontoComprometido: 0,
      caixinhaCofrinho: 0,
      investimentos: 999, // manual value should stay untouched if no items in investimentos bucket
      criptomoedas: 0,
      faturaCC: 0,
      dividendosRecebidos: 0,
    },
  ];
  const assets: BankAssetItem[] = [
    {
      id: 'a1',
      nome: 'Caixinha Emergência',
      bancoId: 'bank_nubank',
      bancoNome: 'Nubank',
      categoriaAtivo: 'caixinha',
      valorBase: 3200.5,
      percentualCdi: 100,
      dataBase: '2026-11-01',
    },
    {
      id: 'a2',
      nome: 'Caixinha Viagem',
      bancoId: 'bank_nubank',
      bancoNome: 'Nubank',
      categoriaAtivo: 'caixinha',
      valorBase: 800,
      percentualCdi: 100,
      dataBase: '2026-11-01',
    },
    {
      id: 'a3',
      nome: 'BTC',
      bancoId: 'bank_nubank',
      bancoNome: 'Nubank',
      categoriaAtivo: 'cripto',
      valorBase: 1500,
      percentualCdi: 100,
      ticker: 'BTC',
      quantidade: 0.003,
      dataBase: '2026-11-01',
    },
  ];

  const reconciled = reconcileBanksWithAssets(banks, assets);
  assert.equal(reconciled[0].caixinhaCofrinho, 4000.5);
  assert.equal(reconciled[0].investimentos, 999);
  assert.equal(reconciled[0].criptomoedas, 1500);

  // Deleting last crypto item with zeroEmptyBucketsForAffectedBanks zeroes criptomoedas cleanly
  const afterDelete = reconcileBanksWithAssets(reconciled, assets.slice(0, 2), {
    zeroEmptyBucketsForAffectedBanks: new Set(['bank_nubank::criptomoedas']),
  });
  assert.equal(afterDelete[0].criptomoedas, 0);
  assert.equal(afterDelete[0].caixinhaCofrinho, 4000.5);
});

test('marketSync fetches BrasilAPI/BCB rates and quotes, uses TTL cache, and degrades gracefully offline', async () => {
  // 1. Offline returns cached values immediately without fetch
  let fetchCalls = 0;
  const cached: MarketRatesCache = {
    ...createDefaultMarketRatesCache('2026-11-30T08:00:00.000Z'),
    cdiAnual: 11.15,
    selicAnual: 11.25,
    source: 'brasilapi',
  };

  const offlineRes = await syncMarketRatesAndQuotes(cached, [], {
    isOnline: false,
    force: true,
    fetchFn: async () => {
      fetchCalls += 1;
      throw new Error('Should not fetch while offline');
    },
  });
  assert.equal(fetchCalls, 0);
  assert.equal(offlineRes.origin, 'offline');
  assert.equal(offlineRes.cache.cdiAnual, 11.15);

  // 2. Non-expired cache skips network when force is false
  assert.equal(
    isMarketCacheExpired(cached, Date.parse('2026-11-30T09:00:00.000Z')),
    false,
  );
  assert.equal(
    isMarketCacheExpired(cached, Date.parse('2026-11-30T13:00:00.000Z')),
    true,
  );

  // 3. BrasilAPI + CoinGecko + brapi.dev success
  const mockFetch = async (input: string | URL | Request): Promise<Response> => {
    const url = String(input);
    if (url.includes('brasilapi.com.br')) {
      return new Response(
        JSON.stringify([
          { nome: 'Selic', valor: 11.25 },
          { nome: 'CDI', valor: 11.15 },
        ]),
        { status: 200 },
      );
    }
    if (url.includes('api.coingecko.com')) {
      return new Response(JSON.stringify({ bitcoin: { brl: 520000 } }), {
        status: 200,
      });
    }
    if (url.includes('brapi.dev/api/quote/PETR4')) {
      return new Response(
        JSON.stringify({
          results: [{ symbol: 'PETR4', regularMarketPrice: 39.4, shortName: 'PETROBRAS PN' }],
        }),
        { status: 200 },
      );
    }
    return new Response('{}', { status: 404 });
  };

  const sampleAssets: BankAssetItem[] = [
    {
      id: 'q1',
      nome: 'Bitcoin',
      bancoId: 'b1',
      bancoNome: 'Nubank',
      categoriaAtivo: 'cripto',
      valorBase: 5000,
      percentualCdi: 100,
      ticker: 'BTC',
      quantidade: 0.01,
      dataBase: '2026-11-01',
    },
    {
      id: 'q2',
      nome: 'Petrobras',
      bancoId: 'b1',
      bancoNome: 'Nubank',
      categoriaAtivo: 'bolsa',
      valorBase: 380,
      percentualCdi: 100,
      ticker: 'PETR4',
      quantidade: 10,
      dataBase: '2026-11-01',
    },
  ];

  const netRes = await syncMarketRatesAndQuotes(
    createDefaultMarketRatesCache(),
    sampleAssets,
    { force: true, isOnline: true, fetchFn: mockFetch as typeof fetch },
  );
  assert.equal(netRes.origin, 'network');
  assert.equal(netRes.updatedRates, true);
  assert.equal(netRes.cache.cdiAnual, 11.15);
  assert.equal(netRes.cache.selicAnual, 11.25);
  assert.equal(netRes.cache.source, 'brasilapi');
  assert.equal(netRes.cache.quotes.BTC?.priceBRL, 520000);
  assert.equal(netRes.cache.quotes.PETR4?.priceBRL, 39.4);

  // 4. BrasilAPI failure falls back to Banco Central SGS
  const bcbRates = await fetchBrazilianRates((async (input: string | URL | Request) => {
    const url = String(input);
    if (url.includes('brasilapi.com.br')) {
      throw new Error('Network error');
    }
    if (url.includes('sgs.4389')) {
      return new Response(JSON.stringify([{ valor: '12.15' }]), { status: 200 });
    }
    if (url.includes('sgs.432')) {
      return new Response(JSON.stringify([{ valor: '12.25' }]), { status: 200 });
    }
    return new Response('[]', { status: 404 });
  }) as typeof fetch);
  assert.deepEqual(bcbRates, { cdiAnual: 12.15, selicAnual: 12.25, source: 'bcb' });

  // 5. CoinGecko failure falls back to AwesomeAPI
  const awesomeQuotes = await fetchTickerQuotesBRL(
    [sampleAssets[0]],
    (async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes('awesomeapi')) {
        return new Response(
          JSON.stringify({ BTCBRL: { bid: '510000.50', name: 'Bitcoin/Real' } }),
          { status: 200 },
        );
      }
      throw new Error('blocked');
    }) as typeof fetch,
  );
  assert.equal(awesomeQuotes.BTC?.priceBRL, 510000.5);

  // 6. Total network outage keeps previous cache intact
  const failedRes = await syncMarketRatesAndQuotes(netRes.cache, sampleAssets, {
    force: true,
    isOnline: true,
    fetchFn: (async () => {
      throw new Error('Timeout');
    }) as typeof fetch,
  });
  assert.equal(failedRes.origin, 'cache');
  assert.equal(failedRes.cache.cdiAnual, 11.15);
  assert.equal(failedRes.cache.quotes.BTC?.priceBRL, 520000);

  // 7. Merging two market caches keeps newer rates and quotes
  const merged = mergeMarketRatesCaches(
    netRes.cache,
    {
      ...createDefaultMarketRatesCache('2026-12-01T10:00:00.000Z'),
      cdiAnual: 12.15,
      selicAnual: 12.25,
      source: 'bcb',
      quotes: {
        ETH: {
          ticker: 'ETH',
          priceBRL: 18500,
          source: 'network',
          updatedAt: '2026-12-01T10:00:00.000Z',
        },
      },
    },
  );
  assert.equal(merged.cdiAnual, 12.15);
  assert.equal(merged.quotes.BTC?.priceBRL, 520000);
  assert.equal(merged.quotes.ETH?.priceBRL, 18500);
});
