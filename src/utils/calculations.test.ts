import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addTransactionsBatchToStore,
  buildFullBackupExportPayload,
  buildInstallmentPlan,
  buildPeriodExportPayload,
  clampDayToMonth,
  clearStoreTransactions,
  collectAllPeriodTransactions,
  computeAnnualBankInvestments,
  computeAnnualPivot,
  computeBankHistory,
  computeBankMetrics,
  computeConsolidatedBanks,
  computeCumulativeAndFutureOverview,
  computeDashboardSummary,
  computePeriodCreditCardInvoices,
  deleteTransactionFromStore,
  filterTransactions,
  getDefaultFirstInstallmentStart,
  getOrCreatePeriodSnapshot,
  normalizeAndMigrateStore,
  parseAndMergeImportedPayloads,
  propagateBankChangesToUneditedPeriods,
  resetStoreForFreshStart,
  saveTransactionInStore,
  sortTransactionsByDate,
  splitAmountIntoInstallments,
} from './calculations';
import {
  computeDeterministicTransactionId,
  formatBRL,
  formatFullBackupFilename,
  getDefaultDateForPeriod,
  getPeriodKey,
  getTodayBRDate,
  maskBRDateInput,
  parseBRDate,
  parseCurrencyMaskInput,
  parseDateToUtcMs,
  parseFlexibleDate,
} from './format';
import {
  createInitialFinanceStore,
  DEFAULT_BANKS,
  DEFAULT_CATEGORIES,
  DEFAULT_CREDIT_CARDS,
  DEFAULT_PAYMENT_METHODS,
  DEFAULT_TITULARES,
} from '../data/defaults';
import { isValidThemeId, THEME_OPTIONS } from './theme';
import type { BankAccount, FinanceStore, Transaction } from '../types/finance';

function createSampleTestStore(): FinanceStore {
  const janBanks: BankAccount[] = [
    {
      id: 'bank_nubank_2026_1',
      nome: 'Nubank',
      saldoConta: 3000,
      descontoComprometido: 200,
      caixinhaCofrinho: 5000,
      investimentos: 10000,
      criptomoedas: 1000,
      faturaCC: 500,
      dividendosRecebidos: 100,
    },
    {
      id: 'bank_mp_2026_1',
      nome: 'Mercado Pago',
      saldoConta: 1000,
      descontoComprometido: 0,
      caixinhaCofrinho: 2000,
      investimentos: 3000,
      criptomoedas: 0,
      faturaCC: 200,
      dividendosRecebidos: 25,
    },
  ];

  const febBanks: BankAccount[] = [
    { ...janBanks[0], id: 'bank_nubank_2026_2', investimentos: 12000 },
    { ...janBanks[1], id: 'bank_mp_2026_2', investimentos: 3500 },
  ];

  return {
    version: '3.10',
    activeAno: 2026,
    activeMes: 2,
    periods: {
      '2026-01': {
        periodoKey: '2026-01',
        ano: 2026,
        mes: 1,
        lancamentos: [
          {
            id: 'tx_jan_1',
            data: '05/01/2026',
            mes: 1,
            ano: 2026,
            tipo: 'RECEITA',
            categoria: 'RECEITAS',
            descricao: 'Salário',
            valor: 7800,
            obs: 'Salário mensal',
            formaPagamento: 'PIXR',
            titular: 'ezequiel',
          },
        ],
        bancos: janBanks,
        metas: {},
      },
      '2026-02': {
        periodoKey: '2026-02',
        ano: 2026,
        mes: 2,
        lancamentos: [
          {
            id: 'tx_feb_1',
            data: '05/02/2026',
            mes: 2,
            ano: 2026,
            tipo: 'RECEITA',
            categoria: 'RECEITAS',
            descricao: 'Salário',
            valor: 7800,
            obs: 'Salário mensal',
            formaPagamento: 'PIXR',
            titular: 'ezequiel',
          },
          {
            id: 'tx_feb_2',
            data: '06/02/2026',
            mes: 2,
            ano: 2026,
            tipo: 'DESPESA',
            categoria: 'CASA',
            descricao: 'Aluguel',
            valor: 1950,
            obs: 'Aluguel',
            formaPagamento: 'PIXD',
            titular: 'ezequiel',
          },
        ],
        bancos: febBanks,
        metas: {},
      },
    },
    categorias: DEFAULT_CATEGORIES.map((c) => ({
      ...c,
      subcategorias: [...c.subcategorias],
    })),
    titulares: [...DEFAULT_TITULARES],
    formasPagamento: [...DEFAULT_PAYMENT_METHODS],
    cartoes: DEFAULT_CREDIT_CARDS.map((c) => ({ ...c })),
  };
}

test('createInitialFinanceStore starts clean with zeroed transactions and bank balances while preserving structure', () => {
  const store = createInitialFinanceStore();
  const keys = Object.keys(store.periods);
  assert.equal(keys.length, 1);

  const initialPeriod = store.periods[keys[0]];
  assert.equal(initialPeriod.lancamentos.length, 0);
  assert.deepEqual(
    initialPeriod.bancos.map((b) => b.nome),
    DEFAULT_BANKS.map((b) => b.nome),
  );
  for (const bank of initialPeriod.bancos) {
    assert.equal(bank.saldoConta, 0);
    assert.equal(bank.descontoComprometido, 0);
    assert.equal(bank.caixinhaCofrinho, 0);
    assert.equal(bank.investimentos, 0);
    assert.equal(bank.criptomoedas, 0);
    assert.equal(bank.faturaCC, 0);
    assert.equal(bank.dividendosRecebidos, 0);
  }

  assert.equal(store.categorias.length, DEFAULT_CATEGORIES.length);
  assert.deepEqual(store.titulares, DEFAULT_TITULARES);
  assert.deepEqual(store.formasPagamento, DEFAULT_PAYMENT_METHODS);
  assert.deepEqual(
    store.cartoes.map((c) => c.nome),
    DEFAULT_CREDIT_CARDS.map((c) => c.nome),
  );
});

test('format & date helpers parse Brazilian dates and currency masks accurately', () => {
  assert.equal(parseCurrencyMaskInput('R$ 1.234,56'), 1234.56);
  assert.equal(parseCurrencyMaskInput('45000'), 450);
  assert.equal(maskBRDateInput('15022026'), '15/02/2026');

  const valid = parseBRDate('15/02/2026');
  assert.equal(valid.isValid, true);
  assert.equal(valid.mes, 2);
  assert.equal(valid.ano, 2026);

  const invalid = parseBRDate('31/02/2026');
  assert.equal(invalid.isValid, false);

  assert.equal(getPeriodKey(2026, 2), '2026-02');
  assert.match(formatBRL(1250.5), /1\.250,50/);
});

test('computeDashboardSummary calculates receitas, despesas, saldo, payment totals, and titular filter', () => {
  const txs: Transaction[] = [
    {
      id: '1',
      data: '05/02/2026',
      mes: 2,
      ano: 2026,
      tipo: 'RECEITA',
      categoria: 'RECEITAS',
      descricao: 'Salário',
      valor: 5000,
      obs: '',
      formaPagamento: 'PIXR',
      titular: 'ezequiel',
    },
    {
      id: '2',
      data: '06/02/2026',
      mes: 2,
      ano: 2026,
      tipo: 'DESPESA',
      categoria: 'CASA',
      descricao: 'Aluguel',
      valor: 1500,
      obs: '',
      formaPagamento: 'PIXD',
      titular: 'ezequiel',
    },
    {
      id: '3',
      data: '10/02/2026',
      mes: 2,
      ano: 2026,
      tipo: 'DESPESA',
      categoria: 'ALIMENTAÇÃO',
      descricao: 'Supermercado',
      valor: 500,
      obs: '',
      formaPagamento: 'CC',
      titular: 'familia',
    },
  ];

  const banks: BankAccount[] = [
    {
      id: 'b1',
      nome: 'Nubank',
      saldoConta: 2000,
      descontoComprometido: 200,
      caixinhaCofrinho: 3000,
      investimentos: 10000,
      criptomoedas: 2500,
      faturaCC: 500,
      dividendosRecebidos: 120,
    },
  ];

  const summaryAll = computeDashboardSummary(txs, banks, 'Todos');
  assert.equal(summaryAll.totalReceitas, 5000);
  assert.equal(summaryAll.totalDespesas, 2000);
  assert.equal(summaryAll.saldoMes, 3000);
  assert.equal(summaryAll.totalPIXD, 1500);
  assert.equal(summaryAll.totalCC, 500);
  assert.equal(summaryAll.totalPIXR, 5000);
  assert.equal(summaryAll.patrimonioInvestido, 12500);
  assert.equal(summaryAll.despesasPorCategoria.length, 2);
  assert.equal(summaryAll.despesasPorCategoria[0].categoria, 'CASA');
  assert.equal(summaryAll.despesasPorCategoria[0].percentual, 75);

  const summaryEzequiel = computeDashboardSummary(txs, banks, 'ezequiel');
  assert.equal(summaryEzequiel.totalReceitas, 5000);
  assert.equal(summaryEzequiel.totalDespesas, 1500);
  assert.equal(summaryEzequiel.saldoMes, 3500);
});

test('computeBankMetrics, computeConsolidatedBanks, and computeBankHistory track monthly snapshots', () => {
  const banks: BankAccount[] = [
    {
      id: 'b1',
      nome: 'Nubank',
      saldoConta: 3000,
      descontoComprometido: 500,
      caixinhaCofrinho: 2000,
      investimentos: 10000,
      criptomoedas: 1000,
      faturaCC: 800,
      dividendosRecebidos: 100,
    },
    {
      id: 'b2',
      nome: 'Mercado Pago',
      saldoConta: 1000,
      descontoComprometido: 0,
      caixinhaCofrinho: 500,
      investimentos: 2000,
      criptomoedas: 0,
      faturaCC: -200,
      dividendosRecebidos: 25,
    },
  ];

  const m1 = computeBankMetrics(banks[0]);
  assert.equal(m1.liquidez, 4500);
  assert.equal(m1.investidoECripto, 11000);
  assert.equal(m1.subtotalLiquido, 14700);

  const consolidated = computeConsolidatedBanks(banks);
  assert.equal(consolidated.totalLiquidez, 6000);
  assert.equal(consolidated.totalInvestidoECripto, 13000);
  assert.equal(consolidated.totalFaturaCC, 1000);
  assert.equal(consolidated.totalDividendos, 125);
  assert.equal(consolidated.patrimonioLiquidoTotal, 18000);

  const store = createSampleTestStore();
  const history = computeBankHistory(store.periods);
  assert.equal(history.length, 2);
  assert.equal(history[0].periodoKey, '2026-01');
  assert.equal(history[1].periodoKey, '2026-02');
  assert.ok(history[1].patrimonioInvestido > history[0].patrimonioInvestido);
  assert.ok(history[1].patrimonioLiquido > history[0].patrimonioLiquido);
});

test('computeAnnualPivot aggregates JAN-DEZ across periods and calculates category totals', () => {
  const store = createSampleTestStore();
  const pivot = computeAnnualPivot(store.periods, DEFAULT_CATEGORIES, 2026);

  assert.equal(pivot.ano, 2026);
  assert.equal(pivot.totalReceitasAno, 15600);
  assert.equal(pivot.totalDespesasAno, 1950);
  assert.equal(pivot.saldoAno, pivot.totalReceitasAno - pivot.totalDespesasAno);

  assert.equal(pivot.totalReceitasMonths[1], 7800);
  assert.equal(pivot.totalDespesasMonths[1], 1950);
});

test('standardized schemaVersion 1.0 export and multi-file import prevents duplicates by id and YYYY-MM', () => {
  const store = createSampleTestStore();
  const janPayload = buildPeriodExportPayload(store.periods['2026-01'], store.categorias);
  const febPayload = buildPeriodExportPayload(store.periods['2026-02'], store.categorias);

  // Verify standardized JSON root fields
  assert.equal(janPayload.schemaVersion, '1.0');
  assert.equal(janPayload.periodo, '2026-01');
  assert.ok(!Number.isNaN(Date.parse(janPayload.exportadoEm)));
  assert.ok(Array.isArray(janPayload.transacoes));
  assert.ok(Array.isArray(janPayload.bancos));
  assert.ok(Array.isArray(janPayload.categorias));

  // New April 2026 standardized payload
  const aprPayload = {
    schemaVersion: '1.0',
    periodo: '2026-04',
    exportadoEm: new Date().toISOString(),
    transacoes: [
      {
        id: 'tx_apr_custom',
        data: '12/04/2026',
        mes: 4,
        ano: 2026,
        tipo: 'DESPESA',
        categoria: 'LAZER',
        descricao: 'Parque Temático',
        valor: 380,
        obs: 'Ingresso família',
        formaPagamento: 'CC',
        titular: 'maria',
      },
    ],
    bancos: store.periods['2026-02'].bancos,
    categorias: [
      {
        id: 'cat_lazer',
        nome: 'LAZER',
        tipo: 'DESPESA',
        subcategorias: ['Parque Temático'],
      },
    ],
  };

  // Import same period & duplicate files in one batch + re-import again
  const initialJanCount = store.periods['2026-01'].lancamentos.length;
  const initialJanBankCount = store.periods['2026-01'].bancos.length;

  const firstImport = parseAndMergeImportedPayloads(store, [
    { name: 'financas_2026_01.json', content: JSON.stringify(janPayload) },
    { name: 'financas_2026_01_dup.json', content: JSON.stringify(janPayload) },
    { name: 'financas_2026_02.json', content: JSON.stringify(febPayload) },
    { name: 'financas_2026_04.json', content: JSON.stringify(aprPayload) },
  ]);

  assert.equal(firstImport.errors.length, 0);
  // Deduplicated periods count: 2026-01, 2026-02, 2026-04 -> 3
  assert.equal(firstImport.importedPeriods.length, 3);
  // No duplicate transactions in 2026-01
  assert.equal(
    firstImport.nextStore.periods['2026-01'].lancamentos.length,
    initialJanCount,
  );
  // No duplicate banks in 2026-01
  assert.equal(
    firstImport.nextStore.periods['2026-01'].bancos.length,
    initialJanBankCount,
  );
  // April imported properly
  assert.ok(firstImport.nextStore.periods['2026-04']);
  assert.equal(firstImport.nextStore.periods['2026-04'].lancamentos[0].valor, 380);
  assert.ok(firstImport.nextStore.titulares.includes('maria'));

  // Re-import April again — count must stay 1
  const secondImport = parseAndMergeImportedPayloads(firstImport.nextStore, [
    { name: 'financas_2026_04.json', content: JSON.stringify(aprPayload) },
  ]);
  assert.equal(secondImport.nextStore.periods['2026-04'].lancamentos.length, 1);
  assert.equal(
    secondImport.nextStore.periods['2026-04'].bancos.length,
    store.periods['2026-02'].bancos.length,
  );

  const lazerCat = secondImport.nextStore.categorias.find((c) => c.nome === 'LAZER');
  assert.ok(lazerCat?.subcategorias.includes('Parque Temático'));
  // Ensure no duplicate subcategory entries
  assert.equal(
    lazerCat?.subcategorias.filter((s) => s === 'Parque Temático').length,
    1,
  );

  const filtered = filterTransactions(secondImport.nextStore.periods['2026-04'].lancamentos, {
    search: 'Ingresso',
  });
  assert.equal(filtered.length, 1);
});

test('clearStoreTransactions removes transactions while keeping categories, people, and bank balances intact', () => {
  const store = createSampleTestStore();
  const initialFebBanks = store.periods['2026-02'].bancos;
  const initialJanCount = store.periods['2026-01'].lancamentos.length;
  assert.ok(initialJanCount > 0);
  assert.ok(store.periods['2026-02'].lancamentos.length > 0);

  // Active period only
  const clearedActive = clearStoreTransactions(store, 'active');
  assert.equal(clearedActive.periods['2026-02'].lancamentos.length, 0);
  assert.equal(clearedActive.periods['2026-01'].lancamentos.length, initialJanCount);
  assert.deepEqual(clearedActive.periods['2026-02'].bancos, initialFebBanks);
  assert.deepEqual(clearedActive.categorias, store.categorias);
  assert.deepEqual(clearedActive.titulares, store.titulares);
  assert.deepEqual(clearedActive.formasPagamento, store.formasPagamento);

  // All periods
  const clearedAll = clearStoreTransactions(store, 'all');
  assert.equal(clearedAll.periods['2026-01'].lancamentos.length, 0);
  assert.equal(clearedAll.periods['2026-02'].lancamentos.length, 0);
  assert.deepEqual(clearedAll.periods['2026-02'].bancos, initialFebBanks);
  assert.deepEqual(clearedAll.categorias, store.categorias);
});

test('resetStoreForFreshStart zeroes all transactions and bank values while preserving template structure', () => {
  const store = createSampleTestStore();
  const initialBankNames = store.periods['2026-02'].bancos.map((b) => b.nome);

  const fresh = resetStoreForFreshStart(store);
  assert.equal(Object.keys(fresh.periods).length, 1);
  assert.ok(fresh.periods['2026-02']);
  assert.equal(fresh.periods['2026-02'].lancamentos.length, 0);

  const zeroedBanks = fresh.periods['2026-02'].bancos;
  assert.deepEqual(
    zeroedBanks.map((b) => b.nome),
    initialBankNames,
  );
  for (const bank of zeroedBanks) {
    assert.equal(bank.saldoConta, 0);
    assert.equal(bank.descontoComprometido, 0);
    assert.equal(bank.caixinhaCofrinho, 0);
    assert.equal(bank.investimentos, 0);
    assert.equal(bank.criptomoedas, 0);
    assert.equal(bank.faturaCC, 0);
    assert.equal(bank.dividendosRecebidos, 0);
  }

  assert.deepEqual(fresh.categorias, store.categorias);
  assert.deepEqual(fresh.titulares, store.titulares);
  assert.deepEqual(fresh.formasPagamento, store.formasPagamento);
  assert.deepEqual(fresh.cartoes, store.cartoes);
  assert.equal(isValidThemeId('vibrant-gold-green-blue'), true);
});

test('splitAmountIntoInstallments divides totals cleanly in cents and supports per-installment mode', () => {
  const splitTotal = splitAmountIntoInstallments(100, 3, 'TOTAL');
  assert.deepEqual(splitTotal, [33.34, 33.33, 33.33]);
  const sum = splitTotal.reduce((a, b) => a + b, 0);
  assert.equal(Math.round(sum * 100), 10000);

  const splitParcela = splitAmountIntoInstallments(150.5, 4, 'PARCELA');
  assert.deepEqual(splitParcela, [150.5, 150.5, 150.5, 150.5]);
});

test('credit card installment planner aligns due day, handles February clamping and year rollover, and generates batch periods', () => {
  assert.equal(clampDayToMonth(2026, 2, 31), 28);
  assert.equal(clampDayToMonth(2024, 2, 31), 29);
  assert.equal(clampDayToMonth(2026, 4, 31), 30);

  // Purchase day after due day (20 > 10) defaults to next month
  const startNext = getDefaultFirstInstallmentStart(2026, 11, 20, 10);
  assert.deepEqual(startNext, { ano: 2026, mes: 12, isNextMonth: true });

  // Purchase day <= due day (05 <= 15) defaults to same month
  const startSame = getDefaultFirstInstallmentStart(2026, 11, 5, 15);
  assert.deepEqual(startSame, { ano: 2026, mes: 11, isNextMonth: false });

  const nubank = { id: 'cc_nubank', nome: 'Nubank', diaVencimento: 31 };

  // 1x preserves single transaction behavior
  const singlePlan = buildInstallmentPlan({
    data: '18/11/2026',
    tipo: 'DESPESA',
    categoria: 'ALIMENTAÇÃO',
    descricao: 'Restaurante',
    valor: 120,
    obs: 'Almoço',
    formaPagamento: 'CC',
    titular: 'ezequiel',
    card: nubank,
    parcelas: 1,
    valorModo: 'TOTAL',
  });
  assert.equal(singlePlan.items.length, 1);
  assert.equal(singlePlan.items[0].data, '18/11/2026');
  assert.equal(singlePlan.items[0].mes, 11);
  assert.equal(singlePlan.items[0].cartaoNome, 'Nubank');
  assert.equal(singlePlan.items[0].parcelaAtual, undefined);

  // 4x starting Dec/2026 across Jan, Feb (clamped to 28), Mar 2027
  const multiPlan = buildInstallmentPlan({
    data: '25/11/2026',
    tipo: 'DESPESA',
    categoria: 'CASA',
    descricao: 'Eletrodomésticos',
    valor: 1000,
    obs: 'Cafeteira',
    formaPagamento: 'CC',
    titular: 'familia',
    card: nubank,
    parcelas: 4,
    valorModo: 'TOTAL',
    primeiraParcelaOffset: 1,
  });
  assert.equal(multiPlan.items.length, 4);
  assert.equal(multiPlan.totalValor, 1000);
  assert.deepEqual(
    multiPlan.items.map((i) => ({
      data: i.data,
      mes: i.mes,
      ano: i.ano,
      valor: i.valor,
      parcela: `${i.parcelaAtual}/${i.totalParcelas}`,
    })),
    [
      { data: '31/12/2026', mes: 12, ano: 2026, valor: 250, parcela: '1/4' },
      { data: '31/01/2027', mes: 1, ano: 2027, valor: 250, parcela: '2/4' },
      { data: '28/02/2027', mes: 2, ano: 2027, valor: 250, parcela: '3/4' },
      { data: '31/03/2027', mes: 3, ano: 2027, valor: 250, parcela: '4/4' },
    ],
  );
  assert.ok(multiPlan.items[0].obs.includes('Nubank (1/4)'));
  assert.ok(multiPlan.items[3].obs.includes('Nubank (4/4)'));

  const baseStore = createInitialFinanceStore();
  const updatedStore = addTransactionsBatchToStore(baseStore, multiPlan.items);
  assert.equal(updatedStore.periods['2026-12'].lancamentos.length, 1);
  assert.equal(updatedStore.periods['2027-01'].lancamentos.length, 1);
  assert.equal(updatedStore.periods['2027-02'].lancamentos.length, 1);
  assert.equal(updatedStore.periods['2027-03'].lancamentos.length, 1);

  // Export & re-import includes cartoes without duplicating cards
  const exportPayload = buildPeriodExportPayload(
    updatedStore.periods['2026-12'],
    updatedStore.categorias,
    [...updatedStore.cartoes, { id: 'cc_inter', nome: 'Inter', diaVencimento: 20 }],
  );
  const imported = parseAndMergeImportedPayloads(updatedStore, [
    { name: 'financas_2026_12.json', content: JSON.stringify(exportPayload) },
  ]);
  assert.equal(imported.errors.length, 0);
  assert.ok(imported.nextStore.cartoes.some((c) => c.nome === 'Inter' && c.diaVencimento === 20));
  assert.equal(
    imported.nextStore.cartoes.filter((c) => c.nome.toLowerCase() === 'nubank').length,
    1,
  );
});

test('1x CC purchases after card due day route to next month automatically and allow manual override', () => {
  const card18 = { id: 'cc_18', nome: 'Santander', diaVencimento: 18 };

  // Purchase on 20/11/2026 (> 18) routes to 12/2026 automatically
  const autoNext = buildInstallmentPlan({
    data: '20/11/2026',
    tipo: 'DESPESA',
    categoria: 'ALIMENTAÇÃO',
    descricao: 'Restaurante',
    valor: 95,
    obs: 'Jantar',
    formaPagamento: 'CC',
    titular: 'ezequiel',
    card: card18,
    parcelas: 1,
    valorModo: 'TOTAL',
  });
  assert.equal(autoNext.items.length, 1);
  assert.equal(autoNext.items[0].mes, 12);
  assert.equal(autoNext.items[0].ano, 2026);
  assert.equal(autoNext.items[0].data, '18/12/2026');

  // Manual override to offset 0 keeps in 11/2026 with purchase date
  const forcedSame = buildInstallmentPlan({
    data: '20/11/2026',
    tipo: 'DESPESA',
    categoria: 'ALIMENTAÇÃO',
    descricao: 'Restaurante',
    valor: 95,
    obs: 'Jantar',
    formaPagamento: 'CC',
    titular: 'ezequiel',
    card: card18,
    parcelas: 1,
    valorModo: 'TOTAL',
    primeiraParcelaOffset: 0,
  });
  assert.equal(forcedSame.items[0].mes, 11);
  assert.equal(forcedSame.items[0].ano, 2026);
  assert.equal(forcedSame.items[0].data, '20/11/2026');
});

test('computeCumulativeAndFutureOverview computes accumulated balance and future scheduled expenses across periods', () => {
  const store = createInitialFinanceStore();
  store.periods['2026-10'] = {
    periodoKey: '2026-10',
    ano: 2026,
    mes: 10,
    lancamentos: [
      {
        id: 't_oct_1',
        data: '05/10/2026',
        mes: 10,
        ano: 2026,
        tipo: 'RECEITA',
        categoria: 'RECEITAS',
        descricao: 'Salário',
        valor: 3000,
        obs: '',
        formaPagamento: 'PIXR',
        titular: 'ezequiel',
      },
      {
        id: 't_oct_2',
        data: '10/10/2026',
        mes: 10,
        ano: 2026,
        tipo: 'DESPESA',
        categoria: 'CASA',
        descricao: 'Aluguel',
        valor: 1000,
        obs: '',
        formaPagamento: 'PIXD',
        titular: 'ezequiel',
      },
    ],
    bancos: [],
    metas: {},
  };
  store.periods['2026-11'] = {
    periodoKey: '2026-11',
    ano: 2026,
    mes: 11,
    lancamentos: [
      {
        id: 't_nov_1',
        data: '05/11/2026',
        mes: 11,
        ano: 2026,
        tipo: 'RECEITA',
        categoria: 'RECEITAS',
        descricao: 'Salário',
        valor: 1000,
        obs: '',
        formaPagamento: 'PIXR',
        titular: 'ezequiel',
      },
      {
        id: 't_nov_2',
        data: '12/11/2026',
        mes: 11,
        ano: 2026,
        tipo: 'DESPESA',
        categoria: 'LAZER',
        descricao: 'Viagens',
        valor: 500,
        obs: '',
        formaPagamento: 'PIXD',
        titular: 'familia',
      },
    ],
    bancos: [],
    metas: {},
  };
  store.periods['2026-12'] = {
    periodoKey: '2026-12',
    ano: 2026,
    mes: 12,
    lancamentos: [
      {
        id: 't_dec_1',
        data: '18/12/2026',
        mes: 12,
        ano: 2026,
        tipo: 'DESPESA',
        categoria: 'CASA',
        descricao: 'Eletrodomésticos',
        valor: 200,
        obs: 'Santander (1/2)',
        formaPagamento: 'CC',
        titular: 'ezequiel',
        parcelaAtual: 1,
        totalParcelas: 2,
      },
    ],
    bancos: [],
    metas: {},
  };
  store.periods['2027-01'] = {
    periodoKey: '2027-01',
    ano: 2027,
    mes: 1,
    lancamentos: [
      {
        id: 't_jan_1',
        data: '18/01/2027',
        mes: 1,
        ano: 2027,
        tipo: 'DESPESA',
        categoria: 'CASA',
        descricao: 'Eletrodomésticos',
        valor: 200,
        obs: 'Santander (2/2)',
        formaPagamento: 'CC',
        titular: 'ezequiel',
        parcelaAtual: 2,
        totalParcelas: 2,
      },
    ],
    bancos: [],
    metas: {},
  };

  const novAll = computeCumulativeAndFutureOverview(store.periods, 2026, 11, 'Todos');
  assert.equal(novAll.saldoAcumuladoAnterior, 2000);
  assert.equal(novAll.saldoMesAtual, 500);
  assert.equal(novAll.saldoAcumuladoAtePeriodo, 2500);
  assert.equal(novAll.despesasFuturasTotal, 400);
  assert.equal(novAll.despesasFuturasCount, 2);
  assert.equal(novAll.parcelasFuturasCount, 2);
  assert.equal(novAll.mesesFuturosCount, 2);
  assert.equal(novAll.proximoMesComDespesa?.periodoKey, '2026-12');
  assert.equal(novAll.proximoMesComDespesa?.valor, 200);
  assert.equal(novAll.timeline.length, 4);
  assert.equal(novAll.timeline[3].saldoAcumulado, 2100);

  // Filter by titular ezequiel excludes familia R$ 500 expense in Nov
  const novEzequiel = computeCumulativeAndFutureOverview(
    store.periods,
    2026,
    11,
    'ezequiel',
  );
  assert.equal(novEzequiel.saldoMesAtual, 1000);
  assert.equal(novEzequiel.saldoAcumuladoAtePeriodo, 3000);
});

test('THEME_OPTIONS preserves the 5 existing themes and includes all new vibrant themes', () => {
  assert.equal(THEME_OPTIONS.length, 11);
  const expectedLabels = [
    'Honey Opal Sunset',
    'Claro Dourado (Gold Light)',
    'Sapphire Nightfall Whisper',
    'Escuro Dourado (Gold Dark)',
    'Escuro Oceano (Midnight)',
    'Amethyst Mint Harmony',
    'Executivo Vibrante (Escuro)',
    'Amethyst Dawn Haze',
    'Noite & Ouro (Escuro)',
    'Festive Eve',
    'Corona Dark',
  ];
  assert.deepEqual(
    THEME_OPTIONS.map((t) => t.label),
    expectedLabels,
  );
  for (const opt of THEME_OPTIONS) {
    assert.equal(isValidThemeId(opt.id), true);
  }
  assert.equal(isValidThemeId('unknown-theme'), false);
});

test('collectAllPeriodTransactions, accent-insensitive filterTransactions, and cross-period edit/delete work seamlessly', () => {
  let store = createInitialFinanceStore();
  store.activeAno = 2026;
  store.activeMes = 11;

  store = saveTransactionInStore(store, {
    data: '10/10/2026',
    mes: 10,
    ano: 2026,
    tipo: 'DESPESA',
    categoria: 'HIGIENE',
    descricao: 'Farmácia Higiene',
    valor: 89.5,
    obs: 'Droga Raia',
    formaPagamento: 'CC',
    cartaoId: 'cc_nubank',
    cartaoNome: 'Nubank',
    titular: 'ezequiel',
  }).nextStore;

  store = saveTransactionInStore(store, {
    data: '05/11/2026',
    mes: 11,
    ano: 2026,
    tipo: 'RECEITA',
    categoria: 'RECEITAS',
    descricao: 'Salário',
    valor: 5000,
    obs: 'Empresa',
    formaPagamento: 'PIXR',
    titular: 'ezequiel',
  }).nextStore;

  store = saveTransactionInStore(store, {
    data: '15/12/2026',
    mes: 12,
    ano: 2026,
    tipo: 'DESPESA',
    categoria: 'SAÚDE',
    descricao: 'Consultas',
    valor: 320,
    obs: 'Clínica São José',
    formaPagamento: 'PIXD',
    titular: 'familia',
  }).nextStore;

  const allTx = collectAllPeriodTransactions(store.periods);
  assert.equal(allTx.length, 3);
  assert.deepEqual(
    allTx.map((t) => `${t.mes}/${t.ano}`),
    ['12/2026', '11/2026', '10/2026'],
  );

  // Accent-insensitive and case-insensitive search across all periods
  assert.equal(filterTransactions(allTx, { search: 'farmacia' }).length, 1);
  assert.equal(filterTransactions(allTx, { search: 'SALARIO' }).length, 1);
  assert.equal(filterTransactions(allTx, { search: 'clinica sao jose' }).length, 1);
  assert.equal(filterTransactions(allTx, { search: 'nubank' }).length, 1);
  assert.equal(filterTransactions(allTx, { search: 'dez/2026' }).length, 1);

  // Cross-period edit while active period is 11/2026: edit Dec item and move it to Jan/2027
  const decTx = allTx.find((t) => t.mes === 12)!;
  const edited = saveTransactionInStore(
    store,
    {
      ...decTx,
      data: '15/01/2027',
      mes: 1,
      ano: 2027,
      valor: 450,
    },
    decTx.id,
  );
  store = edited.nextStore;
  assert.equal(edited.movedFromKey, '2026-12');
  assert.equal(edited.targetKey, '2027-01');
  assert.equal(store.periods['2026-12'].lancamentos.length, 0);
  assert.equal(store.periods['2027-01'].lancamentos.length, 1);
  assert.equal(store.periods['2027-01'].lancamentos[0].valor, 450);

  // Cross-period delete while active period is still 11/2026: delete Oct item
  const octTx = collectAllPeriodTransactions(store.periods).find((t) => t.mes === 10)!;
  store = deleteTransactionFromStore(store, octTx.id);
  assert.equal(store.periods['2026-10'].lancamentos.length, 0);
  assert.equal(collectAllPeriodTransactions(store.periods).length, 2);
});

test('full backup export metadata, legacy id/updatedAt migration, and smart PC-mobile conflict merge', () => {
  // 1. Legacy store migration guarantees mandatory id and updatedAt
  const legacyStore: FinanceStore = {
    version: '3.10',
    activeAno: 2026,
    activeMes: 11,
    periods: {
      '2026-11': {
        periodoKey: '2026-11',
        ano: 2026,
        mes: 11,
        lancamentos: [
          {
            id: '',
            data: '05/11/2026',
            mes: 11,
            ano: 2026,
            tipo: 'RECEITA',
            categoria: 'RECEITAS',
            descricao: 'Salário',
            valor: 6500,
            obs: '',
            formaPagamento: 'PIXR',
            titular: 'ezequiel',
          },
          {
            id: 'tx_pc_newer',
            updatedAt: '2026-11-20T15:00:00.000Z',
            data: '10/11/2026',
            mes: 11,
            ano: 2026,
            tipo: 'DESPESA',
            categoria: 'ALIMENTAÇÃO',
            descricao: 'Supermercado',
            valor: 420,
            obs: 'Versão PC mais recente',
            formaPagamento: 'CC',
            cartaoNome: 'Nubank',
            titular: 'ezequiel',
          },
          {
            id: 'tx_mobile_newer',
            updatedAt: '2026-11-18T10:00:00.000Z',
            data: '12/11/2026',
            mes: 11,
            ano: 2026,
            tipo: 'DESPESA',
            categoria: 'TRANSPORTE',
            descricao: 'Combustível',
            valor: 150,
            obs: 'Versão PC antiga',
            formaPagamento: 'PIXD',
            titular: 'ezequiel',
          },
        ],
        bancos: [
          {
            id: '',
            nome: 'Nubank',
            saldoConta: 1200,
            descontoComprometido: 0,
            caixinhaCofrinho: 0,
            investimentos: 5000,
            criptomoedas: 0,
            faturaCC: 400,
            dividendosRecebidos: 0,
          },
        ],
        metas: {},
      },
    },
    categorias: DEFAULT_CATEGORIES.map((c) => ({ ...c, subcategorias: [...c.subcategorias] })),
    titulares: [...DEFAULT_TITULARES],
    formasPagamento: [...DEFAULT_PAYMENT_METHODS],
    cartoes: DEFAULT_CREDIT_CARDS.map((c) => ({ ...c })),
  };

  const migrated = normalizeAndMigrateStore(legacyStore, '2026-11-19T12:00:00.000Z');
  assert.equal(migrated.changed, true);
  const migTxs = migrated.store.periods['2026-11'].lancamentos;
  assert.deepEqual(
    migTxs.map((t) => t.data),
    ['12/11/2026', '10/11/2026', '05/11/2026'],
  );
  const salarioMigTx = migTxs.find((t) => t.descricao === 'Salário')!;
  assert.ok(salarioMigTx.id.startsWith('tx_hash_'));
  assert.equal(salarioMigTx.updatedAt, '2026-11-19T12:00:00.000Z');
  assert.ok(migrated.store.periods['2026-11'].bancos[0].id);

  // 2. Full backup & Period export include required metadata
  const periodExport = buildPeriodExportPayload(
    migrated.store.periods['2026-11'],
    migrated.store.categorias,
    migrated.store.cartoes,
  );
  assert.equal(periodExport.appVersion, '3.10');
  assert.equal(periodExport.exportType, 'period');
  assert.ok(!Number.isNaN(Date.parse(periodExport.exportedAt)));

  const fullBackup = buildFullBackupExportPayload(migrated.store);
  assert.equal(fullBackup.appVersion, '3.10');
  assert.equal(fullBackup.exportType, 'full');
  assert.ok(!Number.isNaN(Date.parse(fullBackup.exportedAt)));
  assert.ok(fullBackup.periods['2026-11']);
  assert.match(formatFullBackupFilename(new Date(2026, 10, 26)), /^gestor_financeiro_3_10_backup_2026-11-26\.json$/);

  // 3. Deterministic hash matches identical legacy records missing id
  const hashA = computeDeterministicTransactionId({
    data: '05/11/2026',
    descricao: 'Salário',
    valor: 6500,
    tipo: 'RECEITA',
    formaPagamento: 'PIXR',
  });
  assert.equal(salarioMigTx.id, hashA);

  // 4. Multi-file import combining a full backup + a mobile period export
  const mobileBackupPayload = {
    appVersion: '3.10',
    exportType: 'full',
    exportedAt: '2026-11-21T09:00:00.000Z',
    periods: {
      '2026-10': {
        periodoKey: '2026-10',
        ano: 2026,
        mes: 10,
        lancamentos: [
          {
            id: 'tx_mobile_oct_new',
            updatedAt: '2026-10-15T14:00:00.000Z',
            data: '15/10/2026',
            mes: 10,
            ano: 2026,
            tipo: 'DESPESA',
            categoria: 'SAÚDE',
            descricao: 'Medicamentos',
            valor: 89.9,
            obs: 'Adicionado no celular',
            formaPagamento: 'PIXD',
            titular: 'ezequiel',
          },
        ],
        bancos: [
          {
            id: 'bank_phone_nubank',
            updatedAt: '2026-10-30T10:00:00.000Z',
            nome: 'Nubank',
            saldoConta: 2000,
            descontoComprometido: 0,
            caixinhaCofrinho: 0,
            investimentos: 4500,
            criptomoedas: 0,
            faturaCC: 0,
            dividendosRecebidos: 0,
          },
        ],
        metas: {},
      },
    },
    categorias: [
      {
        id: 'cat_dup_saude',
        nome: 'saúde',
        tipo: 'DESPESA',
        subcategorias: ['medicamentos', 'Fisioterapia'],
      },
    ],
  };

  const mobileNovPeriodPayload = {
    appVersion: '3.10',
    exportType: 'period',
    periodo: '2026-11',
    exportedAt: '2026-11-22T12:00:00.000Z',
    transacoes: [
      // Older timestamp -> must be IGNORED (PC version is newer)
      {
        id: 'tx_pc_newer',
        updatedAt: '2026-11-19T08:00:00.000Z',
        data: '10/11/2026',
        mes: 11,
        ano: 2026,
        tipo: 'DESPESA',
        categoria: 'ALIMENTAÇÃO',
        descricao: 'Supermercado',
        valor: 390,
        obs: 'Versão antiga celular',
        formaPagamento: 'CC',
        titular: 'ezequiel',
      },
      // Newer timestamp -> must UPDATE existing (and move period if changed, here same period)
      {
        id: 'tx_mobile_newer',
        updatedAt: '2026-11-22T11:30:00.000Z',
        data: '12/11/2026',
        mes: 11,
        ano: 2026,
        tipo: 'DESPESA',
        categoria: 'TRANSPORTE',
        descricao: 'Combustível',
        valor: 210,
        obs: 'Atualizado no celular',
        formaPagamento: 'PIXD',
        titular: 'ezequiel',
      },
      // Legacy record without id & without updatedAt matching existing hash -> must be IGNORED
      {
        data: '05/11/2026',
        mes: 11,
        ano: 2026,
        tipo: 'RECEITA',
        categoria: 'RECEITAS',
        descricao: 'Salário',
        valor: 6500,
        obs: '',
        formaPagamento: 'PIXR',
        titular: 'ezequiel',
      },
      // Legacy record without id & new -> must be ADDED with deterministic hash
      {
        data: '14/11/2026',
        mes: 11,
        ano: 2026,
        tipo: 'DESPESA',
        categoria: 'ALIMENTAÇÃO',
        descricao: 'Padaria',
        valor: 24.5,
        obs: 'Sem id antigo',
        formaPagamento: 'DINHEIRO',
        titular: 'ezequiel',
      },
    ],
    bancos: [
      {
        id: 'bank_phone_nov_nubank',
        updatedAt: '2026-11-25T10:00:00.000Z',
        nome: 'nubank',
        saldoConta: 1850,
        descontoComprometido: 0,
        caixinhaCofrinho: 0,
        investimentos: 5200,
        criptomoedas: 0,
        faturaCC: 350,
        dividendosRecebidos: 0,
      },
    ],
  };

  const mergeResult = parseAndMergeImportedPayloads(migrated.store, [
    { name: 'backup_celular.json', content: JSON.stringify(mobileBackupPayload) },
    { name: 'novembro_celular.json', content: JSON.stringify(mobileNovPeriodPayload) },
  ]);

  assert.equal(mergeResult.errors.length, 0);
  assert.equal(mergeResult.addedCount, 2); // tx_mobile_oct_new + Padaria
  assert.equal(mergeResult.updatedCount, 1); // tx_mobile_newer
  assert.equal(mergeResult.ignoredCount, 2); // tx_pc_newer + Salário legacy hash

  const mergedNovTxs = mergeResult.nextStore.periods['2026-11'].lancamentos;
  assert.equal(mergedNovTxs.length, 4);

  const pcKept = mergedNovTxs.find((t) => t.id === 'tx_pc_newer')!;
  assert.equal(pcKept.valor, 420);
  assert.equal(pcKept.obs, 'Versão PC mais recente');

  const mobileWon = mergedNovTxs.find((t) => t.id === 'tx_mobile_newer')!;
  assert.equal(mobileWon.valor, 210);
  assert.equal(mobileWon.obs, 'Atualizado no celular');

  // Banks merged without duplicating "Nubank" / "nubank" and updated to newer snapshot
  const novBanks = mergeResult.nextStore.periods['2026-11'].bancos;
  assert.equal(novBanks.length, 1);
  assert.equal(novBanks[0].saldoConta, 1850);

  // Categories merged without duplicating "SAÚDE" / "saúde" and added "Fisioterapia"
  const saudeCats = mergeResult.nextStore.categorias.filter(
    (c) => c.nome.toUpperCase() === 'SAÚDE' && c.tipo === 'DESPESA',
  );
  assert.equal(saudeCats.length, 1);
  assert.ok(saudeCats[0].subcategorias.includes('Fisioterapia'));
  assert.equal(
    saudeCats[0].subcategorias.filter((s) => s.toLowerCase() === 'medicamentos').length,
    1,
  );

  // Re-importing the exact same legacy Padaria file a second time must ignore it (no duplicate)
  const repeatLegacyImport = parseAndMergeImportedPayloads(mergeResult.nextStore, [
    { name: 'novembro_celular.json', content: JSON.stringify(mobileNovPeriodPayload) },
  ]);
  assert.equal(repeatLegacyImport.addedCount, 0);
  assert.equal(repeatLegacyImport.updatedCount, 0);
  assert.equal(repeatLegacyImport.ignoredCount, 4);
  assert.equal(repeatLegacyImport.nextStore.periods['2026-11'].lancamentos.length, 4);
});

test('sortTransactionsByDate supports DD/MM/YYYY and YYYY-MM-DD, tie-breaks stably, and keeps imported/filtered lists ordered', () => {
  // 1. Flexible date parser handles BR & ISO consistently
  const brParsed = parseFlexibleDate('28/11/2026');
  const isoParsed = parseFlexibleDate('2026-11-28');
  assert.equal(brParsed.isValid, true);
  assert.equal(isoParsed.isValid, true);
  assert.equal(parseDateToUtcMs('28/11/2026'), parseDateToUtcMs('2026-11-28'));

  // 2. Out-of-order scenario reported by user (26/11, 25/11, 28/11, 29/11, 27/11) + same-day tie-breaker
  const sampleTxs: Transaction[] = [
    {
      id: 'd26',
      updatedAt: '2026-11-26T09:00:00.000Z',
      data: '26/11/2026',
      mes: 11,
      ano: 2026,
      tipo: 'DESPESA',
      categoria: 'ALIMENTAÇÃO',
      descricao: 'Dia 26',
      valor: 40,
      obs: '',
      formaPagamento: 'PIXD',
      titular: 'ezequiel',
    },
    {
      id: 'd25',
      updatedAt: '2026-11-25T09:00:00.000Z',
      data: '25/11/2026',
      mes: 11,
      ano: 2026,
      tipo: 'DESPESA',
      categoria: 'ALIMENTAÇÃO',
      descricao: 'Dia 25',
      valor: 30,
      obs: '',
      formaPagamento: 'PIXD',
      titular: 'ezequiel',
    },
    {
      id: 'd28_early',
      updatedAt: '2026-11-28T08:00:00.000Z',
      data: '2026-11-28',
      mes: 11,
      ano: 2026,
      tipo: 'DESPESA',
      categoria: 'TRANSPORTE',
      descricao: 'Dia 28 manhã',
      valor: 50,
      obs: '',
      formaPagamento: 'PIXD',
      titular: 'ezequiel',
    },
    {
      id: 'd29',
      updatedAt: '2026-11-29T11:00:00.000Z',
      data: '29/11/2026',
      mes: 11,
      ano: 2026,
      tipo: 'RECEITA',
      categoria: 'RECEITAS',
      descricao: 'Dia 29',
      valor: 200,
      obs: '',
      formaPagamento: 'PIXR',
      titular: 'ezequiel',
    },
    {
      id: 'd28_late',
      updatedAt: '2026-11-28T19:30:00.000Z',
      data: '28/11/2026',
      mes: 11,
      ano: 2026,
      tipo: 'DESPESA',
      categoria: 'ALIMENTAÇÃO',
      descricao: 'Dia 28 noite',
      valor: 75,
      obs: '',
      formaPagamento: 'CC',
      titular: 'ezequiel',
    },
    {
      id: 'd27',
      updatedAt: '2026-11-27T10:00:00.000Z',
      data: '27/11/2026',
      mes: 11,
      ano: 2026,
      tipo: 'DESPESA',
      categoria: 'CASA',
      descricao: 'Dia 27',
      valor: 100,
      obs: '',
      formaPagamento: 'PIXD',
      titular: 'ezequiel',
    },
  ];

  // Default DESC (most recent first; same day ties broken by updatedAt desc)
  const descSorted = sortTransactionsByDate(sampleTxs);
  assert.deepEqual(
    descSorted.map((t) => t.id),
    ['d29', 'd28_late', 'd28_early', 'd27', 'd26', 'd25'],
  );

  // Explicit ASC (oldest first; same day ties broken by updatedAt asc)
  const ascSorted = sortTransactionsByDate(sampleTxs, 'asc');
  assert.deepEqual(
    ascSorted.map((t) => t.id),
    ['d25', 'd26', 'd27', 'd28_early', 'd28_late', 'd29'],
  );

  // 3. Merging PC (26/11, 25/11) + Mobile out-of-order JSON (28/11 ISO, 29/11, 27/11) keeps store sorted
  let pcStore = createInitialFinanceStore();
  pcStore.activeAno = 2026;
  pcStore.activeMes = 11;
  pcStore = saveTransactionInStore(pcStore, { ...sampleTxs[0] }, sampleTxs[0].id).nextStore;
  pcStore = saveTransactionInStore(pcStore, { ...sampleTxs[1] }, sampleTxs[1].id).nextStore;

  const mobilePayload = {
    appVersion: '3.10',
    exportType: 'period',
    periodo: '2026-11',
    exportedAt: '2026-11-30T10:00:00.000Z',
    transacoes: [sampleTxs[2], sampleTxs[3], sampleTxs[5]],
  };

  const merged = parseAndMergeImportedPayloads(pcStore, [
    { name: 'celular.json', content: JSON.stringify(mobilePayload) },
  ]);
  assert.equal(merged.errors.length, 0);

  const storedLancamentos = merged.nextStore.periods['2026-11'].lancamentos;
  assert.deepEqual(
    storedLancamentos.map((t) => t.data),
    ['29/11/2026', '28/11/2026', '27/11/2026', '26/11/2026', '25/11/2026'],
  );

  // 4. Filtered results remain sorted regardless of search or direction
  const filteredDesc = filterTransactions(storedLancamentos, {
    search: 'Dia 2',
  });
  assert.deepEqual(
    filteredDesc.map((t) => t.data),
    ['29/11/2026', '28/11/2026', '27/11/2026', '26/11/2026', '25/11/2026'],
  );

  const filteredAsc = filterTransactions(storedLancamentos, {
    search: 'Dia 2',
    sortDirection: 'asc',
  });
  assert.deepEqual(
    filteredAsc.map((t) => t.data),
    ['25/11/2026', '26/11/2026', '27/11/2026', '28/11/2026', '29/11/2026'],
  );
});

test('getTodayBRDate formats actual local device date without clamping day 29-31', () => {
  assert.equal(getTodayBRDate(new Date(2026, 10, 30, 23, 45)), '30/11/2026');
  assert.equal(getTodayBRDate(new Date(2026, 11, 31, 0, 5)), '31/12/2026');
  assert.equal(getDefaultDateForPeriod(2026, 11, 30), '30/11/2026');
  assert.equal(getDefaultDateForPeriod(2026, 2, 31), '28/02/2026');
});

test('computePeriodCreditCardInvoices auto-calculates CC expenses per bank, tracks unassigned cards, and sums manual adjustments', () => {
  const banks: BankAccount[] = [
    {
      id: 'bank_nubank__2026-12',
      nome: 'Nubank',
      saldoConta: 5000,
      descontoComprometido: 0,
      caixinhaCofrinho: 1000,
      investimentos: 10000,
      criptomoedas: 0,
      faturaCC: 0,
      dividendosRecebidos: 0,
    },
    {
      id: 'bank_inter__2026-12',
      nome: 'Banco Inter',
      saldoConta: 2000,
      descontoComprometido: 0,
      caixinhaCofrinho: 0,
      investimentos: 5000,
      criptomoedas: 0,
      faturaCC: 50, // Manual adjustment (+R$ 50)
      dividendosRecebidos: 0,
    },
  ];

  const txs: Transaction[] = [
    {
      id: 'cc1',
      data: '05/12/2026',
      mes: 12,
      ano: 2026,
      tipo: 'DESPESA',
      categoria: 'ALIMENTAÇÃO',
      descricao: 'Supermercado',
      valor: 450,
      obs: '',
      formaPagamento: 'CC',
      cartaoId: 'cc_nubank',
      cartaoNome: 'Nubank',
      titular: 'ezequiel',
    },
    {
      id: 'cc2',
      data: '10/12/2026',
      mes: 12,
      ano: 2026,
      tipo: 'DESPESA',
      categoria: 'TRANSPORTE',
      descricao: 'Uber',
      valor: 150,
      obs: 'Fatura via CC · Inter',
      formaPagamento: 'CC · Inter',
      titular: 'ezequiel',
    },
    {
      id: 'cc3',
      data: '12/12/2026',
      mes: 12,
      ano: 2026,
      tipo: 'DESPESA',
      categoria: 'LAZER',
      descricao: 'Cinema',
      valor: 80,
      obs: '',
      formaPagamento: 'CC',
      cartaoNome: 'XP Visa Infinite',
      titular: 'ezequiel',
    },
    {
      // PIXD expense must NOT enter CC invoice
      id: 'pix1',
      data: '14/12/2026',
      mes: 12,
      ano: 2026,
      tipo: 'DESPESA',
      categoria: 'CASA',
      descricao: 'Luz',
      valor: 220,
      obs: '',
      formaPagamento: 'PIXD',
      titular: 'ezequiel',
    },
  ];

  const invoices = computePeriodCreditCardInvoices(txs, banks, DEFAULT_CREDIT_CARDS);
  assert.equal(invoices.byBankId['bank_nubank__2026-12'], 450);
  assert.equal(invoices.byBankId['bank_inter__2026-12'], 150);
  assert.equal(invoices.unassignedTotal, 80);
  assert.deepEqual(invoices.unassignedCardNames, ['XP Visa Infinite']);
  assert.equal(invoices.totalAutoFaturaCC, 680);

  const nubankMetrics = computeBankMetrics(
    banks[0],
    invoices.byBankId[banks[0].id],
  );
  assert.equal(nubankMetrics.autoFaturaCC, 450);
  assert.equal(nubankMetrics.faturaDeduction, 450);
  assert.equal(nubankMetrics.subtotalLiquido, 16000 - 450);

  const interMetrics = computeBankMetrics(
    banks[1],
    invoices.byBankId[banks[1].id],
  );
  assert.equal(interMetrics.autoFaturaCC, 150);
  assert.equal(interMetrics.faturaDeduction, 200); // 150 auto + 50 manual adjustment
  assert.equal(interMetrics.subtotalLiquido, 7000 - 200);

  const consolidated = computeConsolidatedBanks(banks, txs, DEFAULT_CREDIT_CARDS);
  assert.equal(consolidated.totalAutoFaturaCC, 680);
  assert.equal(consolidated.totalFaturaCC, 730); // 450 + 200 + 80 unassigned
  assert.equal(consolidated.patrimonioLiquidoTotal, 23000 - 730);

  const summary = computeDashboardSummary(txs, banks, 'Todos', DEFAULT_CREDIT_CARDS);
  assert.equal(summary.patrimonioLiquidoTotal, 23000 - 730);
});

test('investments and bank balances carry forward across months, propagate to unedited future periods, and sustain historical & annual series', () => {
  let store = createInitialFinanceStore();
  store.activeAno = 2026;
  store.activeMes = 11;

  // First create a 2x CC installment starting Dec/2026 -> pre-creates 2026-12 & 2027-01 with 0 bank balances
  const plan = buildInstallmentPlan({
    data: '25/11/2026',
    tipo: 'DESPESA',
    categoria: 'CASA',
    descricao: 'Móveis',
    valor: 600,
    obs: 'Parcelado',
    formaPagamento: 'CC',
    titular: 'ezequiel',
    card: DEFAULT_CREDIT_CARDS[0], // Nubank
    parcelas: 2,
    valorModo: 'TOTAL',
    primeiraParcelaOffset: 1,
  });
  store = addTransactionsBatchToStore(store, plan.items);
  assert.ok(store.periods['2026-12']);
  assert.ok(store.periods['2027-01']);

  // Now edit NOV/2026 banks (setting Investimentos = R$ 15.000,00 and Saldo = R$ 2.000,00)
  const novSnap = getOrCreatePeriodSnapshot(store, 2026, 11);
  const editedNovBanks = novSnap.bancos.map((b, idx) =>
    idx === 0
      ? {
          ...b,
          saldoConta: 2000,
          investimentos: 15000,
          criptomoedas: 1000,
          faturaCC: 300,
          dividendosRecebidos: 120,
        }
      : b,
  );
  store = {
    ...store,
    periods: propagateBankChangesToUneditedPeriods(
      {
        ...store.periods,
        '2026-11': {
          ...novSnap,
          bancos: editedNovBanks,
          bancosManualmenteEditados: true,
        },
      },
      '2026-11',
    ),
  };

  // Switch to DEZ/2026 -> investments & permanent balances are inherited; monthly faturaCC/dividendos reset to 0 and CC auto-calculates!
  const decSnap = getOrCreatePeriodSnapshot(store, 2026, 12);
  assert.equal(decSnap.bancos[0].investimentos, 15000);
  assert.equal(decSnap.bancos[0].criptomoedas, 1000);
  assert.equal(decSnap.bancos[0].saldoConta, 2000);
  assert.equal(decSnap.bancos[0].faturaCC, 0);
  assert.equal(decSnap.bancos[0].dividendosRecebidos, 0);

  // Deterministic bank IDs guarantee consecutive getOrCreatePeriodSnapshot calls match
  const decSnapAgain = getOrCreatePeriodSnapshot(store, 2026, 12);
  assert.deepEqual(
    decSnap.bancos.map((b) => b.id),
    decSnapAgain.bancos.map((b) => b.id),
  );

  // Manually edit 2027-01 to 18000, then update 2026-11 to 15500 -> 2026-12 updates to 15500 while manual 2027-01 stays 18000
  const jan27Snap = getOrCreatePeriodSnapshot(store, 2027, 1);
  store.periods['2027-01'] = {
    ...jan27Snap,
    bancos: jan27Snap.bancos.map((b, i) => (i === 0 ? { ...b, investimentos: 18000 } : b)),
    bancosManualmenteEditados: true,
  };
  store.periods['2026-11'] = {
    ...store.periods['2026-11'],
    bancos: store.periods['2026-11'].bancos.map((b, i) =>
      i === 0 ? { ...b, investimentos: 15500 } : b,
    ),
  };
  store.periods = propagateBankChangesToUneditedPeriods(store.periods, '2026-11');
  assert.equal(store.periods['2026-12'].bancos[0].investimentos, 15500);
  assert.equal(store.periods['2027-01'].bancos[0].investimentos, 18000);

  // Historical chart includes continuous equity & auto-deducts 2026-12 CC installment (R$ 300)
  const history = computeBankHistory(store.periods, store.cartoes, 2026, 12);
  const novPt = history.find((h) => h.periodoKey === '2026-11')!;
  const decPt = history.find((h) => h.periodoKey === '2026-12')!;
  const janPt = history.find((h) => h.periodoKey === '2027-01')!;
  assert.equal(novPt.patrimonioInvestido, 16500);
  assert.equal(decPt.patrimonioInvestido, 16500);
  assert.equal(decPt.patrimonioLiquido, 2000 + 16500 - 300); // 18200
  assert.equal(janPt.patrimonioInvestido, 19000);

  // Annual investments row maintains R$ 16.500 in NOV and DEZ 2026 (no drop to 0)
  const annual2026 = computeAnnualBankInvestments(store.periods, 2026, 2026, 12);
  assert.equal(annual2026.hasData, true);
  assert.equal(annual2026.months[10], 16500); // NOV
  assert.equal(annual2026.months[11], 16500); // DEZ
  assert.equal(annual2026.latestValue, 16500);

  // Annual 2027 starts with 19000 in JAN
  const annual2027 = computeAnnualBankInvestments(store.periods, 2027, 2027, 1);
  assert.equal(annual2027.months[0], 19000);
});

test('detailed bank assets (ativos) reconcile into bank buckets, carry forward across months, and deduplicate on full backup import', () => {
  let store = createInitialFinanceStore();
  store.activeAno = 2026;
  store.activeMes = 11;
  const novSnap = getOrCreatePeriodSnapshot(store, 2026, 11);
  const nubank = novSnap.bancos[0];

  const asset1 = {
    id: 'uuid-caixinha-1',
    updatedAt: '2026-11-15T10:00:00.000Z',
    nome: 'Caixinha Emergência',
    bancoId: nubank.id,
    bancoNome: nubank.nome,
    categoriaAtivo: 'caixinha' as const,
    valorBase: 6500,
    percentualCdi: 100,
    dataBase: '2026-11-02',
  };

  store = {
    ...store,
    periods: {
      ...store.periods,
      '2026-11': {
        ...novSnap,
        bancos: novSnap.bancos.map((b) =>
          b.id === nubank.id ? { ...b, caixinhaCofrinho: 6500 } : b,
        ),
        ativos: [asset1],
        bancosManualmenteEditados: true,
      },
    },
  };

  // Advancing to DEZ/2026 inherits ativo & re-links bancoId to DEZ Nubank ID
  const decSnap = getOrCreatePeriodSnapshot(store, 2026, 12);
  assert.equal(decSnap.ativos?.length, 1);
  assert.equal(decSnap.ativos?.[0].id, 'uuid-caixinha-1');
  assert.equal(decSnap.ativos?.[0].bancoId, decSnap.bancos[0].id);
  assert.equal(decSnap.bancos[0].caixinhaCofrinho, 6500);

  // Full backup export includes ativos and marketCache
  const fullPayload = buildFullBackupExportPayload(store);
  assert.equal(fullPayload.periods['2026-11'].ativos?.length, 1);
  assert.ok(fullPayload.marketCache);

  // Re-importing same backup + a newer update from mobile merges without duplicates
  const mobileNewer = {
    ...fullPayload,
    periods: {
      ...fullPayload.periods,
      '2026-11': {
        ...fullPayload.periods['2026-11'],
        ativos: [
          {
            ...asset1,
            valorBase: 6550,
            updatedAt: '2026-11-30T12:00:00.000Z',
          },
        ],
      },
    },
  };

  const merged = parseAndMergeImportedPayloads(store, [
    { name: 'backup_pc.json', content: JSON.stringify(fullPayload) },
    { name: 'backup_celular.json', content: JSON.stringify(mobileNewer) },
  ]);

  assert.equal(merged.errors.length, 0);
  assert.equal(merged.nextStore.periods['2026-11'].ativos?.length, 1);
  assert.equal(merged.nextStore.periods['2026-11'].ativos?.[0].valorBase, 6550);
  assert.equal(merged.nextStore.periods['2026-11'].bancos[0].caixinhaCofrinho, 6550);
});
