import type {
  BankAccount,
  BankAssetItem,
  CategoryConfig,
  CreditCardConfig,
  FinanceStore,
  FullBackupExportPayload,
  MarketRatesCache,
  PeriodExportPayload,
  PeriodSnapshot,
  Transaction,
  TransactionType,
} from '../types/finance';
import { DEFAULT_BANKS, DEFAULT_CREDIT_CARDS } from '../data/defaults';
import {
  computeDeterministicTransactionId,
  formatDateAsBR,
  generateId,
  getPeriodKey,
  MONTH_ABBR,
  parseBRDate,
  parseDateToUtcMs,
  parseFlexibleDate,
  toTimestampMs,
} from './format';
import {
  reconcileBanksWithAssets,
  sanitizeBankAssetItem,
} from './investments';
import {
  mergeMarketRatesCaches,
  sanitizeMarketRatesCache,
} from './marketSync';

export interface CategoryBreakdownItem {
  categoria: string;
  valor: number;
  percentual: number;
  count: number;
}

export interface DashboardSummary {
  totalReceitas: number;
  totalDespesas: number;
  saldoMes: number;
  totalPIXD: number;
  totalCC: number;
  totalPIXR: number;
  totalPorForma: Record<string, number>;
  despesasPorCategoria: CategoryBreakdownItem[];
  patrimonioInvestido: number;
  patrimonioLiquidoTotal: number;
}

export interface BankCalculatedMetrics {
  liquidez: number;
  investidoECripto: number;
  autoFaturaCC: number;
  manualFaturaAdjustment: number;
  faturaDeduction: number;
  subtotalLiquido: number;
}

export interface ConsolidatedBanksSummary {
  totalSaldoConta: number;
  totalComprometido: number;
  totalCaixinhas: number;
  totalLiquidez: number;
  totalInvestimentos: number;
  totalCripto: number;
  totalInvestidoECripto: number;
  totalAutoFaturaCC: number;
  unassignedFaturaCC: number;
  unassignedCardNames: string[];
  totalFaturaCC: number;
  totalDividendos: number;
  patrimonioLiquidoTotal: number;
}

export interface PeriodCreditCardInvoices {
  byBankId: Record<string, number>;
  unassignedTotal: number;
  unassignedCardNames: string[];
  totalAutoFaturaCC: number;
}

function normalizeMatchText(input?: string): string {
  return String(input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function isCreditCardExpenseTransaction(tx: Transaction): boolean {
  if (tx.tipo !== 'DESPESA') return false;
  const formaNorm = normalizeMatchText(tx.formaPagamento);
  if (
    formaNorm === 'cc' ||
    formaNorm.startsWith('cc ') ||
    formaNorm.startsWith('cc·') ||
    formaNorm.startsWith('cc-') ||
    formaNorm.includes('cartao') ||
    formaNorm.includes('credito')
  ) {
    return true;
  }
  return Boolean(tx.cartaoId || tx.cartaoNome);
}

function matchBankByText(
  candidateText: string,
  banks: BankAccount[],
): BankAccount | null {
  const candNorm = normalizeMatchText(candidateText);
  if (!candNorm || banks.length === 0) return null;

  // 1. Exact bank name match
  for (const bank of banks) {
    const bankNorm = normalizeMatchText(bank.nome);
    if (bankNorm && bankNorm === candNorm) {
      return bank;
    }
  }

  // 2. Substring / word match (preferring longest matching bank name)
  let bestBank: BankAccount | null = null;
  let bestLen = 0;
  for (const bank of banks) {
    const bankNorm = normalizeMatchText(bank.nome);
    if (bankNorm.length < 2) continue;
    if (candNorm.includes(bankNorm) || (candNorm.length >= 3 && bankNorm.includes(candNorm))) {
      if (bankNorm.length > bestLen) {
        bestLen = bankNorm.length;
        bestBank = bank;
      }
    }
  }
  return bestBank;
}

export function findMatchingBankIdForTransaction(
  tx: Transaction,
  banks: BankAccount[],
  cartoes: CreditCardConfig[] = [],
): string | null {
  if (banks.length === 0) return null;

  if (tx.cartaoNome) {
    const match = matchBankByText(tx.cartaoNome, banks);
    if (match) return match.id;
  }

  if (tx.cartaoId) {
    const card = cartoes.find((c) => c.id === tx.cartaoId);
    if (card) {
      const match = matchBankByText(card.nome, banks);
      if (match) return match.id;
    }
  }

  const formaClean = normalizeMatchText(tx.formaPagamento)
    .replace(/\b(cc|cartao|de|credito)\b/g, ' ')
    .replace(/[·\-_/]+/g, ' ')
    .trim();
  if (formaClean) {
    const match = matchBankByText(formaClean, banks);
    if (match) return match.id;
  }

  if (tx.obs) {
    const match = matchBankByText(tx.obs, banks);
    if (match) return match.id;
  }

  return null;
}

export function computePeriodCreditCardInvoices(
  transactions: Transaction[],
  banks: BankAccount[],
  cartoes: CreditCardConfig[] = [],
): PeriodCreditCardInvoices {
  const byBankId: Record<string, number> = {};
  for (const bank of banks) {
    byBankId[bank.id] = 0;
  }

  let unassignedTotal = 0;
  const unassignedNamesSet = new Set<string>();
  let totalAutoFaturaCC = 0;

  for (const tx of transactions) {
    if (!isCreditCardExpenseTransaction(tx)) continue;
    const val = Number(tx.valor) || 0;
    if (val <= 0) continue;

    totalAutoFaturaCC += val;
    const matchedBankId = findMatchingBankIdForTransaction(tx, banks, cartoes);
    if (matchedBankId && matchedBankId in byBankId) {
      byBankId[matchedBankId] += val;
    } else {
      unassignedTotal += val;
      const cardLabel =
        tx.cartaoNome?.trim() ||
        (tx.cartaoId
          ? cartoes.find((c) => c.id === tx.cartaoId)?.nome
          : undefined) ||
        tx.formaPagamento?.trim() ||
        'Cartão';
      unassignedNamesSet.add(cardLabel);
    }
  }

  return {
    byBankId,
    unassignedTotal,
    unassignedCardNames: Array.from(unassignedNamesSet),
    totalAutoFaturaCC,
  };
}

export function computeBankMetrics(
  bank: BankAccount,
  autoFaturaCC = 0,
): BankCalculatedMetrics {
  const liquidez =
    (bank.saldoConta || 0) -
    (bank.descontoComprometido || 0) +
    (bank.caixinhaCofrinho || 0);
  const investidoECripto = (bank.investimentos || 0) + (bank.criptomoedas || 0);
  const safeAuto = Math.max(0, Number(autoFaturaCC) || 0);
  const manualRaw = Number(bank.faturaCC) || 0;
  const faturaDeduction =
    safeAuto > 0
      ? Math.max(0, safeAuto + manualRaw)
      : Math.abs(manualRaw);
  const subtotalLiquido = liquidez + investidoECripto - faturaDeduction;

  return {
    liquidez,
    investidoECripto,
    autoFaturaCC: safeAuto,
    manualFaturaAdjustment: manualRaw,
    faturaDeduction,
    subtotalLiquido,
  };
}

export function computeConsolidatedBanks(
  banks: BankAccount[],
  transactions: Transaction[] = [],
  cartoes: CreditCardConfig[] = [],
): ConsolidatedBanksSummary {
  const invoices = computePeriodCreditCardInvoices(transactions, banks, cartoes);

  const base = banks.reduce<ConsolidatedBanksSummary>(
    (acc, bank) => {
      const m = computeBankMetrics(bank, invoices.byBankId[bank.id] || 0);
      acc.totalSaldoConta += bank.saldoConta || 0;
      acc.totalComprometido += bank.descontoComprometido || 0;
      acc.totalCaixinhas += bank.caixinhaCofrinho || 0;
      acc.totalLiquidez += m.liquidez;
      acc.totalInvestimentos += bank.investimentos || 0;
      acc.totalCripto += bank.criptomoedas || 0;
      acc.totalInvestidoECripto += m.investidoECripto;
      acc.totalAutoFaturaCC += m.autoFaturaCC;
      acc.totalFaturaCC += m.faturaDeduction;
      acc.totalDividendos += bank.dividendosRecebidos || 0;
      acc.patrimonioLiquidoTotal += m.subtotalLiquido;
      return acc;
    },
    {
      totalSaldoConta: 0,
      totalComprometido: 0,
      totalCaixinhas: 0,
      totalLiquidez: 0,
      totalInvestimentos: 0,
      totalCripto: 0,
      totalInvestidoECripto: 0,
      totalAutoFaturaCC: invoices.totalAutoFaturaCC,
      unassignedFaturaCC: invoices.unassignedTotal,
      unassignedCardNames: invoices.unassignedCardNames,
      totalFaturaCC: 0,
      totalDividendos: 0,
      patrimonioLiquidoTotal: 0,
    },
  );

  if (invoices.unassignedTotal > 0) {
    base.totalFaturaCC += invoices.unassignedTotal;
    base.patrimonioLiquidoTotal -= invoices.unassignedTotal;
  }
  base.totalAutoFaturaCC = invoices.totalAutoFaturaCC;
  base.unassignedFaturaCC = invoices.unassignedTotal;
  base.unassignedCardNames = invoices.unassignedCardNames;

  return base;
}

export function computeDashboardSummary(
  transactions: Transaction[],
  banks: BankAccount[],
  titularFilter = 'Todos',
  cartoes: CreditCardConfig[] = [],
): DashboardSummary {
  const filtered =
    titularFilter === 'Todos'
      ? transactions
      : transactions.filter(
          (t) => t.titular.toLowerCase() === titularFilter.toLowerCase(),
        );

  let totalReceitas = 0;
  let totalDespesas = 0;
  const totalPorForma: Record<string, number> = {};
  const expenseByCat: Record<string, { valor: number; count: number }> = {};

  for (const tx of filtered) {
    const val = Number(tx.valor) || 0;
    const forma = (tx.formaPagamento || 'OUTRO').toUpperCase();
    totalPorForma[forma] = (totalPorForma[forma] || 0) + val;

    if (tx.tipo === 'RECEITA') {
      totalReceitas += val;
    } else {
      totalDespesas += val;
      const cat = tx.categoria || 'OUTROS';
      if (!expenseByCat[cat]) {
        expenseByCat[cat] = { valor: 0, count: 0 };
      }
      expenseByCat[cat].valor += val;
      expenseByCat[cat].count += 1;
    }
  }

  const despesasPorCategoria: CategoryBreakdownItem[] = Object.entries(expenseByCat)
    .map(([categoria, data]) => ({
      categoria,
      valor: data.valor,
      count: data.count,
      percentual: totalDespesas > 0 ? (data.valor / totalDespesas) * 100 : 0,
    }))
    .sort((a, b) => b.valor - a.valor);

  const bankTotals = computeConsolidatedBanks(banks, transactions, cartoes);

  return {
    totalReceitas,
    totalDespesas,
    saldoMes: totalReceitas - totalDespesas,
    totalPIXD: totalPorForma['PIXD'] || 0,
    totalCC: totalPorForma['CC'] || 0,
    totalPIXR: totalPorForma['PIXR'] || 0,
    totalPorForma,
    despesasPorCategoria,
    patrimonioInvestido: bankTotals.totalInvestidoECripto,
    patrimonioLiquidoTotal: bankTotals.patrimonioLiquidoTotal,
  };
}

export type DateSortDirection = 'desc' | 'asc';

/**
 * Direção padrão de ordenação por data:
 * - 'desc': mais recente para o mais antigo (dateB - dateA)
 * - 'asc': mais antigo para o mais recente (dateA - dateB)
 * Para inverter o padrão global para crescente, altere esta constante para 'asc'.
 */
export const DEFAULT_DATE_SORT_DIRECTION: DateSortDirection = 'desc';

/**
 * Ordena lançamentos pela coluna Data (suportando DD/MM/YYYY e YYYY-MM-DD),
 * evitando ordenação alfabética e usando desempate estável por timestamp
 * (createdAt / updatedAt) e índice original quando houver vários no mesmo dia.
 */
export function sortTransactionsByDate(
  transactions: Transaction[],
  direction: DateSortDirection = DEFAULT_DATE_SORT_DIRECTION,
): Transaction[] {
  if (transactions.length <= 1) {
    return [...transactions];
  }

  return transactions
    .map((tx, index) => {
      const createdOrUpdated =
        (tx as Transaction & { createdAt?: string }).createdAt || tx.updatedAt;
      return {
        tx,
        index,
        dateMs: parseDateToUtcMs(tx.data, tx.ano, tx.mes),
        metaTs:
          toTimestampMs(tx.updatedAt) ||
          toTimestampMs(createdOrUpdated),
      };
    })
    .sort((a, b) => {
      if (a.dateMs !== b.dateMs) {
        return direction === 'asc' ? a.dateMs - b.dateMs : b.dateMs - a.dateMs;
      }
      if (a.metaTs !== b.metaTs) {
        return direction === 'asc' ? a.metaTs - b.metaTs : b.metaTs - a.metaTs;
      }
      return a.index - b.index;
    })
    .map((entry) => entry.tx);
}

export interface TransactionFilters {
  search?: string;
  tipo?: 'TODOS' | TransactionType;
  categoria?: string;
  formaPagamento?: string;
  titular?: string;
  sortDirection?: DateSortDirection;
}

export function normalizeSearchText(input: string): string {
  return input
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function filterTransactions(
  transactions: Transaction[],
  filters: TransactionFilters,
): Transaction[] {
  const searchNorm = normalizeSearchText(filters.search || '');

  const filtered = transactions.filter((tx) => {
    if (filters.tipo && filters.tipo !== 'TODOS' && tx.tipo !== filters.tipo) {
      return false;
    }
    if (
      filters.categoria &&
      filters.categoria !== 'TODAS' &&
      tx.categoria !== filters.categoria
    ) {
      return false;
    }
    if (
      filters.formaPagamento &&
      filters.formaPagamento !== 'TODAS' &&
      tx.formaPagamento !== filters.formaPagamento
    ) {
      return false;
    }
    if (
      filters.titular &&
      filters.titular !== 'Todos' &&
      normalizeSearchText(tx.titular) !== normalizeSearchText(filters.titular)
    ) {
      return false;
    }
    if (searchNorm) {
      const parcelaInfo =
        tx.parcelaAtual && tx.totalParcelas
          ? `${tx.parcelaAtual}/${tx.totalParcelas}`
          : '';
      const periodTag = `${MONTH_ABBR[tx.mes - 1] || ''}/${tx.ano}`;
      const hay = normalizeSearchText(
        `${tx.descricao} ${tx.obs} ${tx.categoria} ${tx.formaPagamento} ${tx.titular} ${tx.data} ${periodTag} ${tx.cartaoNome || ''} ${parcelaInfo}`,
      );
      if (!hay.includes(searchNorm)) {
        return false;
      }
    }
    return true;
  });

  return sortTransactionsByDate(
    filtered,
    filters.sortDirection ?? DEFAULT_DATE_SORT_DIRECTION,
  );
}

export function collectAllPeriodTransactions(
  periods: Record<string, PeriodSnapshot>,
  direction: DateSortDirection = DEFAULT_DATE_SORT_DIRECTION,
): Transaction[] {
  const all: Transaction[] = [];
  for (const snap of Object.values(periods)) {
    if (snap && Array.isArray(snap.lancamentos)) {
      all.push(...snap.lancamentos);
    }
  }

  return sortTransactionsByDate(all, direction);
}

export function saveTransactionInStore(
  prev: FinanceStore,
  txData: Omit<Transaction, 'id'>,
  existingId?: string,
): { nextStore: FinanceStore; targetKey: string; movedFromKey: string | null } {
  const targetKey = getPeriodKey(txData.ano, txData.mes);
  const nextPeriods = { ...prev.periods };
  let movedFromKey: string | null = null;
  const nowIso = new Date().toISOString();

  if (existingId) {
    for (const [periodKey, snap] of Object.entries(nextPeriods)) {
      if (
        periodKey !== targetKey &&
        snap.lancamentos.some((t) => t.id === existingId)
      ) {
        movedFromKey = periodKey;
        nextPeriods[periodKey] = {
          ...snap,
          lancamentos: snap.lancamentos.filter((t) => t.id !== existingId),
        };
      }
    }
  }

  const targetSnap = getOrCreatePeriodSnapshot(
    { ...prev, periods: nextPeriods },
    txData.ano,
    txData.mes,
  );

  const nextLancamentos = existingId
    ? targetSnap.lancamentos.some((t) => t.id === existingId)
      ? targetSnap.lancamentos.map((t) =>
          t.id === existingId ? { ...txData, id: existingId, updatedAt: nowIso } : t,
        )
      : [{ ...txData, id: existingId, updatedAt: nowIso }, ...targetSnap.lancamentos]
    : [{ ...txData, id: generateId('tx'), updatedAt: nowIso }, ...targetSnap.lancamentos];

  nextPeriods[targetKey] = {
    ...targetSnap,
    lancamentos: sortTransactionsByDate(nextLancamentos),
  };

  return {
    nextStore: {
      ...prev,
      periods: nextPeriods,
    },
    targetKey,
    movedFromKey,
  };
}

export function deleteTransactionFromStore(
  prev: FinanceStore,
  id: string,
): FinanceStore {
  let changed = false;
  const nextPeriods: Record<string, PeriodSnapshot> = { ...prev.periods };

  for (const [periodKey, snap] of Object.entries(nextPeriods)) {
    if (snap.lancamentos.some((t) => t.id === id)) {
      changed = true;
      nextPeriods[periodKey] = {
        ...snap,
        lancamentos: snap.lancamentos.filter((t) => t.id !== id),
      };
    }
  }

  if (!changed) return prev;
  return {
    ...prev,
    periods: nextPeriods,
  };
}

export interface AnnualSubcategoryRow {
  subcategoria: string;
  months: number[]; // length 12, index 0 = JAN
  total: number;
}

export interface AnnualCategoryGroup {
  categoria: string;
  tipo: TransactionType;
  months: number[]; // length 12
  total: number;
  subcategories: AnnualSubcategoryRow[];
}

export interface AnnualPivotResult {
  ano: number;
  receitasGroups: AnnualCategoryGroup[];
  despesasGroups: AnnualCategoryGroup[];
  totalReceitasMonths: number[];
  totalReceitasAno: number;
  totalDespesasMonths: number[];
  totalDespesasAno: number;
  saldoMonths: number[];
  saldoAno: number;
}

export function computeAnnualPivot(
  periods: Record<string, PeriodSnapshot>,
  categories: CategoryConfig[],
  ano: number,
): AnnualPivotResult {
  // Collect all transactions for the target year across all stored periods
  const yearTransactions: Transaction[] = [];
  for (const snap of Object.values(periods)) {
    if (snap.ano === ano) {
      yearTransactions.push(...snap.lancamentos);
    } else {
      // Also capture any transaction whose date/ano matches even if stored in another bucket
      for (const tx of snap.lancamentos) {
        if (tx.ano === ano) {
          yearTransactions.push(tx);
        }
      }
    }
  }

  // Deduplicate by tx.id just in case
  const seenIds = new Set<string>();
  const uniqueTx = yearTransactions.filter((tx) => {
    if (seenIds.has(tx.id)) return false;
    seenIds.add(tx.id);
    return true;
  });

  // Build map: tipo -> categoria -> subcategoria -> 12 months array
  const groupMap = new Map<string, AnnualCategoryGroup>();

  const ensureGroup = (categoria: string, tipo: TransactionType): AnnualCategoryGroup => {
    const key = `${tipo}::${categoria}`;
    let grp = groupMap.get(key);
    if (!grp) {
      grp = {
        categoria,
        tipo,
        months: Array(12).fill(0),
        total: 0,
        subcategories: [],
      };
      groupMap.set(key, grp);
    }
    return grp;
  };

  // Pre-seed groups from configured categories so the pivot stays complete and structured
  for (const cat of categories) {
    const grp = ensureGroup(cat.nome, cat.tipo);
    for (const sub of cat.subcategorias) {
      if (!grp.subcategories.some((s) => s.subcategoria === sub)) {
        grp.subcategories.push({
          subcategoria: sub,
          months: Array(12).fill(0),
          total: 0,
        });
      }
    }
  }

  const totalReceitasMonths = Array(12).fill(0);
  const totalDespesasMonths = Array(12).fill(0);

  for (const tx of uniqueTx) {
    const monthIndex = Math.min(Math.max((tx.mes || 1) - 1, 0), 11);
    const val = Number(tx.valor) || 0;
    const grp = ensureGroup(tx.categoria || 'OUTROS', tx.tipo);

    let subRow = grp.subcategories.find((s) => s.subcategoria === tx.descricao);
    if (!subRow) {
      subRow = {
        subcategoria: tx.descricao || 'Outros',
        months: Array(12).fill(0),
        total: 0,
      };
      grp.subcategories.push(subRow);
    }

    subRow.months[monthIndex] += val;
    subRow.total += val;
    grp.months[monthIndex] += val;
    grp.total += val;

    if (tx.tipo === 'RECEITA') {
      totalReceitasMonths[monthIndex] += val;
    } else {
      totalDespesasMonths[monthIndex] += val;
    }
  }

  const receitasGroups: AnnualCategoryGroup[] = [];
  const despesasGroups: AnnualCategoryGroup[] = [];

  for (const grp of groupMap.values()) {
    if (grp.tipo === 'RECEITA') {
      receitasGroups.push(grp);
    } else {
      despesasGroups.push(grp);
    }
  }

  const totalReceitasAno = totalReceitasMonths.reduce((a, b) => a + b, 0);
  const totalDespesasAno = totalDespesasMonths.reduce((a, b) => a + b, 0);
  const saldoMonths = totalReceitasMonths.map((r, idx) => r - totalDespesasMonths[idx]);
  const saldoAno = totalReceitasAno - totalDespesasAno;

  return {
    ano,
    receitasGroups,
    despesasGroups,
    totalReceitasMonths,
    totalReceitasAno,
    totalDespesasMonths,
    totalDespesasAno,
    saldoMonths,
    saldoAno,
  };
}

export function hasAnyNonZeroBankBalance(banks?: BankAccount[]): boolean {
  if (!Array.isArray(banks) || banks.length === 0) return false;
  return banks.some(
    (b) =>
      (Number(b.saldoConta) || 0) !== 0 ||
      (Number(b.descontoComprometido) || 0) !== 0 ||
      (Number(b.caixinhaCofrinho) || 0) !== 0 ||
      (Number(b.investimentos) || 0) !== 0 ||
      (Number(b.criptomoedas) || 0) !== 0 ||
      (Number(b.faturaCC) || 0) !== 0 ||
      (Number(b.dividendosRecebidos) || 0) !== 0,
  );
}

export function hasPermanentBankBalances(banks?: BankAccount[]): boolean {
  if (!Array.isArray(banks) || banks.length === 0) return false;
  return banks.some(
    (b) =>
      (Number(b.saldoConta) || 0) !== 0 ||
      (Number(b.descontoComprometido) || 0) !== 0 ||
      (Number(b.caixinhaCofrinho) || 0) !== 0 ||
      (Number(b.investimentos) || 0) !== 0 ||
      (Number(b.criptomoedas) || 0) !== 0,
  );
}

export function hasAnyAssets(ativos?: BankAssetItem[]): boolean {
  return Array.isArray(ativos) && ativos.length > 0;
}

export function isPeriodBankSnapshotManual(snap?: PeriodSnapshot): boolean {
  if (!snap) return false;
  if (snap.bancosManualmenteEditados === true) return true;
  if (snap.bancosManualmenteEditados === false) return false;
  return hasAnyNonZeroBankBalance(snap.bancos) || hasAnyAssets(snap.ativos);
}

export function makePeriodBankId(
  sourceId: string | undefined,
  bankName: string,
  targetKey: string,
): string {
  const baseFromId = sourceId
    ? String(sourceId).replace(/__\d{4}-\d{2}$/, '').trim()
    : '';
  const slug =
    normalizeMatchText(bankName).replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') ||
    'inst';
  const base = baseFromId || `bank_${slug}`;
  return `${base}__${targetKey}`;
}

export function cloneCarriedForwardBanks(
  templateBanks: BankAccount[],
  targetKey: string,
): BankAccount[] {
  return templateBanks.map((b) => ({
    ...b,
    id: makePeriodBankId(b.id, b.nome, targetKey),
    // Monthly items start at 0 in a newly carried-forward month;
    // credit card invoice will be computed automatically from the month's CC expenses
    faturaCC: 0,
    dividendosRecebidos: 0,
  }));
}

export function cloneCarriedForwardAssets(
  templateAssets: BankAssetItem[] | undefined,
  carriedBanks: BankAccount[],
): BankAssetItem[] {
  if (!Array.isArray(templateAssets) || templateAssets.length === 0) {
    return [];
  }

  return templateAssets.map((asset) => {
    const assetBankBase = String(asset.bancoId || '')
      .replace(/__\d{4}-\d{2}$/, '')
      .trim();
    const assetBankNorm = normalizeMatchText(asset.bancoNome);

    const matchedBank =
      carriedBanks.find(
        (b) =>
          b.id === asset.bancoId ||
          (assetBankBase &&
            b.id.replace(/__\d{4}-\d{2}$/, '').trim() === assetBankBase),
      ) ||
      carriedBanks.find(
        (b) => assetBankNorm && normalizeMatchText(b.nome) === assetBankNorm,
      );

    return {
      ...asset,
      bancoId: matchedBank ? matchedBank.id : asset.bancoId,
      bancoNome: matchedBank ? matchedBank.nome : asset.bancoNome,
    };
  });
}

export function findPriorTemplateBanksForPeriod(
  periods: Record<string, PeriodSnapshot>,
  targetKey: string,
): BankAccount[] | null {
  const priorKeys = Object.keys(periods)
    .filter((k) => k < targetKey)
    .sort((a, b) => b.localeCompare(a));

  // First prefer nearest prior period that was manually edited or has permanent balances/assets
  for (const k of priorKeys) {
    const snap = periods[k];
    if (
      snap?.bancos?.length &&
      (isPeriodBankSnapshotManual(snap) ||
        hasPermanentBankBalances(snap.bancos) ||
        hasAnyAssets(snap.ativos))
    ) {
      return snap.bancos;
    }
  }

  // Otherwise nearest prior period with any bank entries
  for (const k of priorKeys) {
    const snap = periods[k];
    if (snap?.bancos?.length) {
      return snap.bancos;
    }
  }

  return null;
}

export function findPriorTemplateAssetsForPeriod(
  periods: Record<string, PeriodSnapshot>,
  targetKey: string,
): BankAssetItem[] | null {
  const priorKeys = Object.keys(periods)
    .filter((k) => k < targetKey)
    .sort((a, b) => b.localeCompare(a));

  for (const k of priorKeys) {
    const snap = periods[k];
    if (
      snap &&
      (isPeriodBankSnapshotManual(snap) || hasAnyAssets(snap.ativos))
    ) {
      return Array.isArray(snap.ativos) ? snap.ativos : [];
    }
  }

  for (const k of priorKeys) {
    const snap = periods[k];
    if (hasAnyAssets(snap?.ativos)) {
      return snap.ativos!;
    }
  }

  return null;
}

export function findTemplateBanksForPeriod(
  periods: Record<string, PeriodSnapshot>,
  targetKey: string,
): BankAccount[] {
  const prior = findPriorTemplateBanksForPeriod(periods, targetKey);
  if (prior) return prior;

  const laterKeys = Object.keys(periods)
    .filter((k) => k > targetKey)
    .sort((a, b) => a.localeCompare(b));
  for (const k of laterKeys) {
    const snap = periods[k];
    if (snap?.bancos?.length && isPeriodBankSnapshotManual(snap)) {
      return snap.bancos;
    }
  }
  for (const k of laterKeys) {
    const snap = periods[k];
    if (snap?.bancos?.length) {
      return snap.bancos;
    }
  }

  return DEFAULT_BANKS;
}

export function findTemplateAssetsForPeriod(
  periods: Record<string, PeriodSnapshot>,
  targetKey: string,
): BankAssetItem[] {
  const prior = findPriorTemplateAssetsForPeriod(periods, targetKey);
  if (prior) return prior;

  const laterKeys = Object.keys(periods)
    .filter((k) => k > targetKey)
    .sort((a, b) => a.localeCompare(b));
  for (const k of laterKeys) {
    const snap = periods[k];
    if (hasAnyAssets(snap?.ativos) && isPeriodBankSnapshotManual(snap)) {
      return snap.ativos!;
    }
  }
  for (const k of laterKeys) {
    const snap = periods[k];
    if (hasAnyAssets(snap?.ativos)) {
      return snap.ativos!;
    }
  }

  return [];
}

export function propagateBankChangesToUneditedPeriods(
  periods: Record<string, PeriodSnapshot>,
  sourceKey: string,
): Record<string, PeriodSnapshot> {
  const sourceSnap = periods[sourceKey];
  if (!sourceSnap || !Array.isArray(sourceSnap.bancos)) {
    return periods;
  }

  const followingKeys = Object.keys(periods)
    .filter((k) => k > sourceKey)
    .sort((a, b) => a.localeCompare(b));

  if (followingKeys.length === 0) return periods;

  const nextPeriods = { ...periods };
  for (const k of followingKeys) {
    const target = nextPeriods[k];
    if (!target) continue;
    if (isPeriodBankSnapshotManual(target)) {
      // Stop propagating at the first manually edited following period
      break;
    }
    const carriedBanks = cloneCarriedForwardBanks(sourceSnap.bancos, k);
    const carriedAssets = cloneCarriedForwardAssets(
      sourceSnap.ativos,
      carriedBanks,
    );
    nextPeriods[k] = {
      ...target,
      bancos: reconcileBanksWithAssets(carriedBanks, carriedAssets),
      ativos: carriedAssets,
      bancosManualmenteEditados: false,
    };
  }

  return nextPeriods;
}

export function getOrCreatePeriodSnapshot(
  store: FinanceStore,
  ano: number,
  mes: number,
): PeriodSnapshot {
  const key = getPeriodKey(ano, mes);
  const existing = store.periods[key];
  if (existing) {
    if (isPeriodBankSnapshotManual(existing)) {
      const ativos = Array.isArray(existing.ativos) ? existing.ativos : [];
      return {
        ...existing,
        ativos,
        bancos:
          ativos.length > 0
            ? reconcileBanksWithAssets(existing.bancos, ativos)
            : existing.bancos,
      };
    }
    const priorBanks = findPriorTemplateBanksForPeriod(store.periods, key);
    const priorAssets = findPriorTemplateAssetsForPeriod(store.periods, key);
    if (
      priorBanks &&
      (hasPermanentBankBalances(priorBanks) ||
        hasAnyAssets(priorAssets || undefined) ||
        !Array.isArray(existing.bancos) ||
        existing.bancos.length === 0)
    ) {
      const carriedBanks = cloneCarriedForwardBanks(priorBanks, key);
      const carriedAssets = cloneCarriedForwardAssets(
        priorAssets || [],
        carriedBanks,
      );
      return {
        ...existing,
        bancos: reconcileBanksWithAssets(carriedBanks, carriedAssets),
        ativos: carriedAssets,
      };
    }
    if (Array.isArray(existing.bancos) && existing.bancos.length > 0) {
      const ativos = Array.isArray(existing.ativos) ? existing.ativos : [];
      return {
        ...existing,
        ativos,
      };
    }
    const fallbackBanks = cloneCarriedForwardBanks(
      findTemplateBanksForPeriod(store.periods, key),
      key,
    );
    const fallbackAssets = cloneCarriedForwardAssets(
      findTemplateAssetsForPeriod(store.periods, key),
      fallbackBanks,
    );
    return {
      ...existing,
      bancos: reconcileBanksWithAssets(fallbackBanks, fallbackAssets),
      ativos: fallbackAssets,
    };
  }

  const templateBanks = findTemplateBanksForPeriod(store.periods, key);
  const templateAssets = findTemplateAssetsForPeriod(store.periods, key);
  const carriedBanks = cloneCarriedForwardBanks(templateBanks, key);
  const carriedAssets = cloneCarriedForwardAssets(templateAssets, carriedBanks);

  return {
    periodoKey: key,
    ano,
    mes,
    lancamentos: [],
    bancos: reconcileBanksWithAssets(carriedBanks, carriedAssets),
    ativos: carriedAssets,
    bancosManualmenteEditados: false,
    metas: {},
  };
}

export interface BankHistoryPoint {
  periodoKey: string; // "YYYY-MM"
  ano: number;
  mes: number;
  patrimonioInvestido: number;
  patrimonioLiquido: number;
  liquidez: number;
}

export function resolveEffectivePeriodsChronological(
  periods: Record<string, PeriodSnapshot>,
  activeAno?: number,
  activeMes?: number,
): PeriodSnapshot[] {
  const workingMap: Record<string, PeriodSnapshot> = { ...periods };
  if (
    typeof activeAno === 'number' &&
    typeof activeMes === 'number' &&
    activeMes >= 1 &&
    activeMes <= 12
  ) {
    const activeKey = getPeriodKey(activeAno, activeMes);
    if (!workingMap[activeKey]) {
      const templateBanks = findTemplateBanksForPeriod(workingMap, activeKey);
      const templateAssets = findTemplateAssetsForPeriod(workingMap, activeKey);
      const carriedBanks = cloneCarriedForwardBanks(templateBanks, activeKey);
      const carriedAssets = cloneCarriedForwardAssets(templateAssets, carriedBanks);
      workingMap[activeKey] = {
        periodoKey: activeKey,
        ano: activeAno,
        mes: activeMes,
        lancamentos: [],
        bancos: reconcileBanksWithAssets(carriedBanks, carriedAssets),
        ativos: carriedAssets,
        bancosManualmenteEditados: false,
        metas: {},
      };
    }
  }

  const sorted = Object.values(workingMap).sort((a, b) =>
    a.periodoKey.localeCompare(b.periodoKey),
  );

  let lastEffectiveBanks: BankAccount[] | null = null;
  let lastEffectiveAssets: BankAssetItem[] = [];
  return sorted.map((snap) => {
    const hasBanks = Array.isArray(snap.bancos) && snap.bancos.length > 0;
    const snapAssets = Array.isArray(snap.ativos) ? snap.ativos : [];
    const manualOrNonZero =
      isPeriodBankSnapshotManual(snap) ||
      hasPermanentBankBalances(snap.bancos) ||
      hasAnyAssets(snapAssets);

    let effectiveBanks: BankAccount[];
    let effectiveAssets: BankAssetItem[];
    if (hasBanks && (manualOrNonZero || !lastEffectiveBanks)) {
      effectiveAssets = snapAssets;
      effectiveBanks =
        effectiveAssets.length > 0
          ? reconcileBanksWithAssets(snap.bancos, effectiveAssets)
          : snap.bancos;
      if (manualOrNonZero || !lastEffectiveBanks) {
        lastEffectiveBanks = effectiveBanks;
        lastEffectiveAssets = effectiveAssets;
      }
    } else if (lastEffectiveBanks) {
      const carriedBanks = cloneCarriedForwardBanks(
        lastEffectiveBanks,
        snap.periodoKey,
      );
      effectiveAssets = cloneCarriedForwardAssets(lastEffectiveAssets, carriedBanks);
      effectiveBanks = reconcileBanksWithAssets(carriedBanks, effectiveAssets);
    } else {
      effectiveBanks = snap.bancos || [];
      effectiveAssets = snapAssets;
    }

    return {
      ...snap,
      bancos: effectiveBanks,
      ativos: effectiveAssets,
    };
  });
}

export function computeBankHistory(
  periods: Record<string, PeriodSnapshot>,
  cartoes: CreditCardConfig[] = [],
  activeAno?: number,
  activeMes?: number,
): BankHistoryPoint[] {
  return resolveEffectivePeriodsChronological(periods, activeAno, activeMes)
    .filter((snap) => Array.isArray(snap.bancos) && snap.bancos.length > 0)
    .map((snap) => {
      const consolidated = computeConsolidatedBanks(
        snap.bancos,
        snap.lancamentos || [],
        cartoes,
      );
      return {
        periodoKey: snap.periodoKey,
        ano: snap.ano,
        mes: snap.mes,
        patrimonioInvestido: consolidated.totalInvestidoECripto,
        patrimonioLiquido: consolidated.patrimonioLiquidoTotal,
        liquidez: consolidated.totalLiquidez,
      };
    });
}

export interface AnnualBankInvestmentsResult {
  months: Array<number | null>; // length 12, null when before any tracked period
  latestValue: number | null;
  hasData: boolean;
}

export function computeAnnualBankInvestments(
  periods: Record<string, PeriodSnapshot>,
  ano: number,
  activeAno?: number,
  activeMes?: number,
): AnnualBankInvestmentsResult {
  const resolved = resolveEffectivePeriodsChronological(
    periods,
    activeAno,
    activeMes,
  );
  const byKey = new Map<string, number>();
  let firstTrackedKey: string | null = null;
  let latestTrackedKey: string | null = null;

  for (const snap of resolved) {
    const totalInv = snap.bancos.reduce(
      (sum, b) => sum + (b.investimentos || 0) + (b.criptomoedas || 0),
      0,
    );
    const hasTracked =
      isPeriodBankSnapshotManual(snap) ||
      hasPermanentBankBalances(snap.bancos) ||
      totalInv > 0 ||
      firstTrackedKey !== null;

    if (hasTracked && (totalInv > 0 || isPeriodBankSnapshotManual(snap) || firstTrackedKey !== null)) {
      if (!firstTrackedKey && (totalInv > 0 || isPeriodBankSnapshotManual(snap))) {
        firstTrackedKey = snap.periodoKey;
      }
      if (firstTrackedKey) {
        byKey.set(snap.periodoKey, totalInv);
        latestTrackedKey = snap.periodoKey;
      }
    }
  }

  if (!firstTrackedKey) {
    return {
      months: Array(12).fill(null),
      latestValue: null,
      hasData: false,
    };
  }

  const activeKey =
    typeof activeAno === 'number' && typeof activeMes === 'number'
      ? getPeriodKey(activeAno, activeMes)
      : null;
  const upperBoundKey =
    activeKey && (!latestTrackedKey || activeKey > latestTrackedKey)
      ? activeKey
      : latestTrackedKey;

  const months: Array<number | null> = Array(12).fill(null);
  let carryValue: number | null = null;

  // Seed carryValue from the latest tracked period prior to this year
  for (const snap of resolved) {
    if (snap.ano < ano && byKey.has(snap.periodoKey)) {
      carryValue = byKey.get(snap.periodoKey)!;
    }
  }

  for (let m = 1; m <= 12; m++) {
    const key = getPeriodKey(ano, m);
    if (byKey.has(key)) {
      carryValue = byKey.get(key)!;
      months[m - 1] = carryValue;
    } else if (
      carryValue !== null &&
      key >= firstTrackedKey &&
      (!upperBoundKey || key <= upperBoundKey)
    ) {
      months[m - 1] = carryValue;
    }
  }

  let latestValue: number | null = null;
  for (let i = 11; i >= 0; i--) {
    if (months[i] !== null) {
      latestValue = months[i];
      break;
    }
  }

  return {
    months,
    latestValue,
    hasData: months.some((v) => v !== null),
  };
}

export function normalizeAndMigrateStore(
  store: FinanceStore,
  migrationIso = new Date().toISOString(),
): { store: FinanceStore; changed: boolean } {
  let changed = false;

  const nextCartoes: CreditCardConfig[] = (
    Array.isArray(store.cartoes) ? store.cartoes : DEFAULT_CREDIT_CARDS
  ).map((c) => {
    const id = c.id || generateId('cc');
    const updatedAt = c.updatedAt || migrationIso;
    if (id !== c.id || updatedAt !== c.updatedAt) changed = true;
    return { ...c, id, updatedAt };
  });
  if (!Array.isArray(store.cartoes)) changed = true;

  const nextCategories: CategoryConfig[] = (
    Array.isArray(store.categorias) ? store.categorias : []
  ).map((cat) => {
    const id = cat.id || generateId('cat');
    const updatedAt = cat.updatedAt || migrationIso;
    if (id !== cat.id || updatedAt !== cat.updatedAt) changed = true;
    return {
      ...cat,
      id,
      updatedAt,
      subcategorias: Array.isArray(cat.subcategorias) ? [...cat.subcategorias] : ['Outros'],
    };
  });

  const nextPeriods: Record<string, PeriodSnapshot> = {};
  for (const [key, snap] of Object.entries(store.periods || {})) {
    if (!snap || typeof snap !== 'object') continue;

    const seenTxIds = new Set<string>();
    const nextLancamentos: Transaction[] = [];
    for (const tx of Array.isArray(snap.lancamentos) ? snap.lancamentos : []) {
      const id =
        tx.id && String(tx.id).trim()
          ? String(tx.id).trim()
          : computeDeterministicTransactionId({
              data: tx.data,
              descricao: tx.descricao,
              valor: tx.valor,
              tipo: tx.tipo,
              cartaoNome: tx.cartaoNome,
              formaPagamento: tx.formaPagamento,
            });
      if (seenTxIds.has(id)) {
        changed = true;
        continue;
      }
      seenTxIds.add(id);
      const updatedAt = tx.updatedAt || migrationIso;
      if (id !== tx.id || updatedAt !== tx.updatedAt) changed = true;
      nextLancamentos.push({ ...tx, id, updatedAt });
    }

    const sortedLancamentos = sortTransactionsByDate(nextLancamentos);
    const rawLancamentos = Array.isArray(snap.lancamentos) ? snap.lancamentos : [];
    const orderChanged =
      sortedLancamentos.length !== rawLancamentos.length ||
      sortedLancamentos.some((t, idx) => t.id !== rawLancamentos[idx]?.id);
    if (orderChanged) changed = true;

    const nextBancosRaw: BankAccount[] = (
      Array.isArray(snap.bancos) ? snap.bancos : []
    ).map((bank) => {
      const id = bank.id || generateId('bank');
      const updatedAt = bank.updatedAt || migrationIso;
      if (id !== bank.id || updatedAt !== bank.updatedAt) changed = true;
      return { ...bank, id, updatedAt };
    });

    const seenAssetIds = new Set<string>();
    const nextAtivos: BankAssetItem[] = [];
    if (Array.isArray(snap.ativos)) {
      for (const rawAsset of snap.ativos) {
        if (!rawAsset || typeof rawAsset !== 'object') continue;
        const matchedBank = nextBancosRaw.find(
          (b) =>
            b.id === rawAsset.bancoId ||
            normalizeMatchText(b.nome) === normalizeMatchText(rawAsset.bancoNome),
        );
        const sanitized = sanitizeBankAssetItem(rawAsset, matchedBank, migrationIso);
        if (seenAssetIds.has(sanitized.id)) {
          changed = true;
          continue;
        }
        seenAssetIds.add(sanitized.id);
        if (
          sanitized.id !== rawAsset.id ||
          sanitized.updatedAt !== rawAsset.updatedAt ||
          sanitized.bancoId !== rawAsset.bancoId
        ) {
          changed = true;
        }
        nextAtivos.push(sanitized);
      }
    }

    const nextBancos =
      nextAtivos.length > 0
        ? reconcileBanksWithAssets(nextBancosRaw, nextAtivos)
        : nextBancosRaw;

    nextPeriods[key] = {
      ...snap,
      lancamentos: sortedLancamentos,
      bancos: nextBancos,
      ...(Array.isArray(snap.ativos) ? { ativos: nextAtivos } : {}),
      metas: snap.metas || {},
    };
  }

  const nextMarketCache = store.marketCache
    ? sanitizeMarketRatesCache(store.marketCache)
    : undefined;

  return {
    store: changed
      ? {
          ...store,
          version: store.version || '3.10',
          periods: nextPeriods,
          categorias: nextCategories,
          cartoes: nextCartoes,
          ...(nextMarketCache ? { marketCache: nextMarketCache } : {}),
        }
      : store,
    changed,
  };
}

export function buildPeriodExportPayload(
  snapshot: PeriodSnapshot,
  categorias: CategoryConfig[] = [],
  cartoes: CreditCardConfig[] = [],
  marketCache?: MarketRatesCache,
): PeriodExportPayload {
  const exportedAt = new Date().toISOString();
  const snapshotAssets = Array.isArray(snapshot.ativos) ? snapshot.ativos : [];
  return {
    schemaVersion: '1.0',
    appVersion: '3.10',
    exportType: 'period',
    exportedAt,
    periodo: snapshot.periodoKey,
    exportadoEm: exportedAt,
    transacoes: sortTransactionsByDate(snapshot.lancamentos).map((tx) => ({
      ...tx,
      id:
        tx.id ||
        computeDeterministicTransactionId({
          data: tx.data,
          descricao: tx.descricao,
          valor: tx.valor,
          tipo: tx.tipo,
          cartaoNome: tx.cartaoNome,
          formaPagamento: tx.formaPagamento,
        }),
      updatedAt: tx.updatedAt || exportedAt,
    })),
    bancos: snapshot.bancos.map((b) => ({
      ...b,
      id: b.id || generateId('bank'),
      updatedAt: b.updatedAt || exportedAt,
    })),
    ativos: snapshotAssets.map((a) => ({
      ...a,
      updatedAt: a.updatedAt || exportedAt,
    })),
    categorias: categorias.map((c) => ({
      ...c,
      id: c.id || generateId('cat'),
      updatedAt: c.updatedAt || exportedAt,
    })),
    cartoes: cartoes.map((c) => ({
      ...c,
      id: c.id || generateId('cc'),
      updatedAt: c.updatedAt || exportedAt,
    })),
    metas: snapshot.metas,
    ...(marketCache ? { marketCache: sanitizeMarketRatesCache(marketCache) } : {}),
  };
}

export function buildFullBackupExportPayload(
  store: FinanceStore,
): FullBackupExportPayload {
  const exportedAt = new Date().toISOString();
  const normalized = normalizeAndMigrateStore(store, exportedAt).store;

  const exportedPeriods: Record<string, PeriodSnapshot> = {};
  for (const [key, snap] of Object.entries(normalized.periods)) {
    exportedPeriods[key] = {
      ...snap,
      lancamentos: snap.lancamentos.map((tx) => ({ ...tx })),
      bancos: snap.bancos.map((b) => ({ ...b })),
      ativos: (snap.ativos || []).map((a) => ({ ...a })),
      metas: { ...(snap.metas || {}) },
    };
  }

  return {
    schemaVersion: '2.0',
    appVersion: '3.10',
    exportType: 'full',
    exportedAt,
    exportadoEm: exportedAt,
    activeAno: normalized.activeAno,
    activeMes: normalized.activeMes,
    periods: exportedPeriods,
    categorias: normalized.categorias.map((c) => ({
      ...c,
      subcategorias: [...c.subcategorias],
    })),
    titulares: [...normalized.titulares],
    formasPagamento: [...normalized.formasPagamento],
    cartoes: normalized.cartoes.map((c) => ({ ...c })),
    ...(normalized.marketCache
      ? { marketCache: sanitizeMarketRatesCache(normalized.marketCache) }
      : {}),
  };
}

export interface ImportSummaryResult {
  nextStore: FinanceStore;
  importedPeriods: string[];
  importedTransactionsCount: number;
  addedCount: number;
  updatedCount: number;
  ignoredCount: number;
  errors: string[];
}

interface LegacyOrStandardImportPayload {
  schemaVersion?: string;
  appVersion?: string;
  version?: string;
  exportType?: 'full' | 'period' | string;
  periodo?: string;
  exportadoEm?: string;
  exportedAt?: string;
  ano?: number;
  mes?: number;
  activeAno?: number;
  activeMes?: number;
  periods?: Record<string, PeriodSnapshot>;
  transacoes?: Array<Transaction & { banco?: string }>;
  lancamentos?: Array<Transaction & { banco?: string }>;
  bancos?: BankAccount[];
  ativos?: BankAssetItem[];
  categorias?: CategoryConfig[];
  titulares?: string[];
  formasPagamento?: string[];
  cartoes?: CreditCardConfig[];
  metas?: PeriodSnapshot['metas'];
  marketCache?: MarketRatesCache;
}

function parsePeriodoField(
  parsed: Pick<LegacyOrStandardImportPayload, 'periodo' | 'ano' | 'mes'>,
): { ano: number; mes: number; isValid: boolean } {
  if (typeof parsed.periodo === 'string') {
    const m = /^(\d{4})-(\d{2})$/.exec(parsed.periodo.trim());
    if (m) {
      const ano = parseInt(m[1], 10);
      const mes = parseInt(m[2], 10);
      if (mes >= 1 && mes <= 12 && ano >= 1900 && ano <= 2100) {
        return { ano, mes, isValid: true };
      }
    }
  }
  if (
    typeof parsed.ano === 'number' &&
    typeof parsed.mes === 'number' &&
    parsed.mes >= 1 &&
    parsed.mes <= 12
  ) {
    return { ano: parsed.ano, mes: parsed.mes, isValid: true };
  }
  return { ano: 2026, mes: 1, isValid: false };
}

function mergeCategoryList(
  targetCategories: CategoryConfig[],
  incomingCategories: CategoryConfig[] | undefined,
): void {
  if (!Array.isArray(incomingCategories)) return;

  for (const impCat of incomingCategories) {
    if (!impCat || typeof impCat.nome !== 'string') continue;
    const catTipo: TransactionType = impCat.tipo === 'RECEITA' ? 'RECEITA' : 'DESPESA';
    const catName = impCat.nome.trim();
    if (!catName) continue;

    const subs = Array.isArray(impCat.subcategorias)
      ? impCat.subcategorias.map((s) => String(s).trim()).filter(Boolean)
      : [];

    const existingCat = targetCategories.find(
      (c) =>
        (impCat.id && c.id === impCat.id) ||
        (c.nome.toUpperCase() === catName.toUpperCase() && c.tipo === catTipo),
    );

    if (!existingCat) {
      const uniqueSubs: string[] = [];
      const seenSubNorm = new Set<string>();
      for (const s of subs) {
        const norm = s.toLowerCase();
        if (!seenSubNorm.has(norm)) {
          seenSubNorm.add(norm);
          uniqueSubs.push(s);
        }
      }
      targetCategories.push({
        id: impCat.id || generateId('cat'),
        updatedAt: impCat.updatedAt || new Date().toISOString(),
        nome: catName,
        tipo: catTipo,
        subcategorias: uniqueSubs.length > 0 ? uniqueSubs : ['Outros'],
      });
    } else {
      const existingSubNorm = new Set(
        existingCat.subcategorias.map((s) => s.trim().toLowerCase()),
      );
      for (const sub of subs) {
        if (!existingSubNorm.has(sub.toLowerCase())) {
          existingSubNorm.add(sub.toLowerCase());
          existingCat.subcategorias.push(sub);
        }
      }
      const impTs = toTimestampMs(impCat.updatedAt);
      const curTs = toTimestampMs(existingCat.updatedAt);
      if (impTs > curTs && impCat.updatedAt) {
        existingCat.updatedAt = impCat.updatedAt;
      }
    }
  }
}

function mergeCreditCardList(
  targetCartoes: CreditCardConfig[],
  incomingCartoes: CreditCardConfig[] | undefined,
): void {
  if (!Array.isArray(incomingCartoes)) return;

  for (const impCard of incomingCartoes) {
    if (!impCard || typeof impCard.nome !== 'string') continue;
    const cleanName = impCard.nome.trim();
    if (!cleanName) continue;
    const dueDay = Math.min(
      Math.max(Math.round(Number(impCard.diaVencimento) || 10), 1),
      31,
    );
    const existingCard = targetCartoes.find(
      (c) =>
        (impCard.id && c.id === impCard.id) ||
        c.nome.toLowerCase() === cleanName.toLowerCase(),
    );
    if (!existingCard) {
      targetCartoes.push({
        id: impCard.id || generateId('cc'),
        updatedAt: impCard.updatedAt || new Date().toISOString(),
        nome: cleanName,
        diaVencimento: dueDay,
      });
    } else {
      const impTs = toTimestampMs(impCard.updatedAt);
      const curTs = toTimestampMs(existingCard.updatedAt);
      if (impTs > curTs || (!existingCard.updatedAt && !impCard.updatedAt)) {
        existingCard.nome = cleanName;
        existingCard.diaVencimento = dueDay;
        if (impCard.updatedAt) existingCard.updatedAt = impCard.updatedAt;
      }
    }
  }
}

function mergeBanksSnapshot(
  existingBanks: BankAccount[] | undefined,
  incomingBanks: BankAccount[] | undefined,
): BankAccount[] {
  const result: BankAccount[] = (existingBanks || []).map((b) => ({ ...b }));
  if (!Array.isArray(incomingBanks) || incomingBanks.length === 0) {
    return result.length > 0 ? result : DEFAULT_BANKS.map((b) => ({ ...b }));
  }

  for (const imp of incomingBanks) {
    if (!imp || typeof imp.nome !== 'string') continue;
    const cleanName = imp.nome.trim() || 'Banco';
    const existingIdx = result.findIndex(
      (b) =>
        (imp.id && b.id === imp.id) ||
        b.nome.trim().toLowerCase() === cleanName.toLowerCase(),
    );

    const sanitizedImp: BankAccount = {
      id: imp.id || generateId('bank'),
      updatedAt: imp.updatedAt,
      nome: cleanName,
      saldoConta: Number(imp.saldoConta) || 0,
      descontoComprometido: Number(imp.descontoComprometido) || 0,
      caixinhaCofrinho: Number(imp.caixinhaCofrinho) || 0,
      investimentos: Number(imp.investimentos) || 0,
      criptomoedas: Number(imp.criptomoedas) || 0,
      faturaCC: Number(imp.faturaCC) || 0,
      dividendosRecebidos: Number(imp.dividendosRecebidos) || 0,
    };

    if (existingIdx === -1) {
      result.push({
        ...sanitizedImp,
        updatedAt: sanitizedImp.updatedAt || new Date().toISOString(),
      });
    } else {
      const existingBank = result[existingIdx];
      const impTs = toTimestampMs(sanitizedImp.updatedAt);
      const curTs = toTimestampMs(existingBank.updatedAt);
      if (impTs > curTs) {
        result[existingIdx] = {
          ...sanitizedImp,
          id: existingBank.id,
        };
      }
    }
  }

  return result;
}

function mergeAssetsSnapshot(
  existingAssets: BankAssetItem[] | undefined,
  incomingAssets: BankAssetItem[] | undefined,
  mergedBanks: BankAccount[],
  nowIso: string,
): BankAssetItem[] {
  const result: BankAssetItem[] = (existingAssets || []).map((a) => ({ ...a }));
  if (!Array.isArray(incomingAssets) || incomingAssets.length === 0) {
    return result;
  }

  for (const imp of incomingAssets) {
    if (!imp || typeof imp !== 'object' || typeof imp.nome !== 'string') continue;

    const matchedBank =
      mergedBanks.find(
        (b) =>
          b.id === imp.bancoId ||
          (imp.bancoNome &&
            normalizeMatchText(b.nome) === normalizeMatchText(imp.bancoNome)),
      ) || mergedBanks[0];

    const sanitizedImp = sanitizeBankAssetItem(imp, matchedBank, nowIso);
    const impNomeNorm = normalizeMatchText(sanitizedImp.nome);
    const impBankNorm = normalizeMatchText(sanitizedImp.bancoNome);

    const existingIdx = result.findIndex(
      (a) =>
        (sanitizedImp.id && a.id === sanitizedImp.id) ||
        (normalizeMatchText(a.nome) === impNomeNorm &&
          normalizeMatchText(a.bancoNome) === impBankNorm &&
          a.categoriaAtivo === sanitizedImp.categoriaAtivo),
    );

    if (existingIdx === -1) {
      result.push(sanitizedImp);
    } else {
      const existingAsset = result[existingIdx];
      const impTs = toTimestampMs(imp.updatedAt);
      const curTs = toTimestampMs(existingAsset.updatedAt);
      if (impTs > curTs) {
        result[existingIdx] = {
          ...sanitizedImp,
          id: existingAsset.id,
        };
      }
    }
  }

  return result;
}

/**
 * Parses one or multiple JSON file payloads (single-period exports, legacy files,
 * or full multi-period backups) and performs smart ID + updatedAt merge into the
 * FinanceStore without duplicating transactions, banks, categories, or cards.
 */
export function parseAndMergeImportedPayloads(
  currentStore: FinanceStore,
  rawFiles: Array<{ name: string; content: string }>,
): ImportSummaryResult {
  const nowIso = new Date().toISOString();
  const nextPeriods: Record<string, PeriodSnapshot> = {};
  const globalTxPeriodById = new Map<string, string>();
  let nextMarketCache = currentStore.marketCache
    ? sanitizeMarketRatesCache(currentStore.marketCache)
    : undefined;

  for (const [pKey, snap] of Object.entries(currentStore.periods)) {
    const clonedTxs = (snap.lancamentos || []).map((t) => {
      const txId =
        t.id && String(t.id).trim()
          ? String(t.id).trim()
          : computeDeterministicTransactionId({
              data: t.data,
              descricao: t.descricao,
              valor: t.valor,
              tipo: t.tipo,
              cartaoNome: t.cartaoNome,
              formaPagamento: t.formaPagamento,
            });
      globalTxPeriodById.set(txId, pKey);
      return { ...t, id: txId };
    });

    nextPeriods[pKey] = {
      ...snap,
      lancamentos: clonedTxs,
      bancos: (snap.bancos || []).map((b) => ({ ...b })),
      ativos: (snap.ativos || []).map((a) => ({ ...a })),
      metas: { ...(snap.metas || {}) },
    };
  }

  const importedPeriodsSet = new Set<string>();
  let importedTransactionsCount = 0;
  let addedCount = 0;
  let updatedCount = 0;
  let ignoredCount = 0;
  const errors: string[] = [];

  const nextCategories = currentStore.categorias.map((c) => ({
    ...c,
    subcategorias: [...c.subcategorias],
  }));

  const nextTitularesMap = new Map<string, string>();
  for (const t of currentStore.titulares) {
    const clean = t.trim();
    if (clean) nextTitularesMap.set(clean.toLowerCase(), clean);
  }
  const nextFormasMap = new Map<string, string>();
  for (const f of currentStore.formasPagamento) {
    const clean = f.trim();
    if (clean) nextFormasMap.set(clean.toLowerCase(), clean);
  }

  const addTitularUnique = (name?: string) => {
    const clean = String(name || '').trim();
    if (clean && !nextTitularesMap.has(clean.toLowerCase())) {
      nextTitularesMap.set(clean.toLowerCase(), clean);
    }
  };
  const addFormaUnique = (name?: string) => {
    const clean = String(name || '').trim();
    if (clean && !nextFormasMap.has(clean.toLowerCase())) {
      nextFormasMap.set(clean.toLowerCase(), clean);
    }
  };

  const baseCartoes = Array.isArray(currentStore.cartoes)
    ? currentStore.cartoes
    : DEFAULT_CREDIT_CARDS;
  const nextCartoes: CreditCardConfig[] = baseCartoes.map((c) => ({ ...c }));

  const mergeSinglePeriodChunk = (chunk: {
    ano: number;
    mes: number;
    rawTransactions: Array<Transaction & { banco?: string }>;
    bancos?: BankAccount[];
    ativos?: BankAssetItem[];
    bancosManualmenteEditados?: boolean;
    metas?: PeriodSnapshot['metas'];
  }) => {
    const { ano, mes, rawTransactions } = chunk;
    const chunkPeriodoKey = getPeriodKey(ano, mes);
    importedPeriodsSet.add(chunkPeriodoKey);
    const hasIncomingBanks = Array.isArray(chunk.bancos) && chunk.bancos.length > 0;
    const hasIncomingAssets = Array.isArray(chunk.ativos) && chunk.ativos.length > 0;
    const incomingBanksManual =
      chunk.bancosManualmenteEditados === true ||
      hasIncomingAssets ||
      (hasIncomingBanks && hasAnyNonZeroBankBalance(chunk.bancos));

    if (!nextPeriods[chunkPeriodoKey]) {
      const baseBanks = hasIncomingBanks
        ? mergeBanksSnapshot(undefined, chunk.bancos)
        : cloneCarriedForwardBanks(
            findTemplateBanksForPeriod(nextPeriods, chunkPeriodoKey),
            chunkPeriodoKey,
          );
      const baseAssets = hasIncomingAssets
        ? mergeAssetsSnapshot(undefined, chunk.ativos, baseBanks, nowIso)
        : cloneCarriedForwardAssets(
            findTemplateAssetsForPeriod(nextPeriods, chunkPeriodoKey),
            baseBanks,
          );
      nextPeriods[chunkPeriodoKey] = {
        periodoKey: chunkPeriodoKey,
        ano,
        mes,
        lancamentos: [],
        bancos:
          baseAssets.length > 0
            ? reconcileBanksWithAssets(baseBanks, baseAssets)
            : baseBanks,
        ativos: baseAssets,
        bancosManualmenteEditados: incomingBanksManual,
        metas: chunk.metas ? { ...chunk.metas } : {},
      };
    } else {
      const existingSnap = nextPeriods[chunkPeriodoKey];
      const mergedBanks = hasIncomingBanks
        ? mergeBanksSnapshot(existingSnap.bancos, chunk.bancos)
        : existingSnap.bancos;
      const mergedAssets = hasIncomingAssets
        ? mergeAssetsSnapshot(existingSnap.ativos, chunk.ativos, mergedBanks, nowIso)
        : existingSnap.ativos || [];
      nextPeriods[chunkPeriodoKey] = {
        ...existingSnap,
        bancos:
          mergedAssets.length > 0
            ? reconcileBanksWithAssets(mergedBanks, mergedAssets)
            : mergedBanks,
        ativos: mergedAssets,
        bancosManualmenteEditados:
          existingSnap.bancosManualmenteEditados === true || incomingBanksManual,
        metas: chunk.metas
          ? { ...existingSnap.metas, ...chunk.metas }
          : existingSnap.metas,
      };
    }

    for (const rawTx of rawTransactions) {
      if (!rawTx || typeof rawTx !== 'object') continue;

      const parsedDate = parseFlexibleDate(rawTx.data || '');
      const txMes = parsedDate.isValid ? parsedDate.mes : rawTx.mes || mes;
      const txAno = parsedDate.isValid ? parsedDate.ano : rawTx.ano || ano;
      const tipo: TransactionType = rawTx.tipo === 'RECEITA' ? 'RECEITA' : 'DESPESA';
      const catName = String(rawTx.categoria || 'OUTROS').trim();
      const descName = String(rawTx.descricao || 'Outros').trim();
      const titularName = String(rawTx.titular || 'ezequiel').trim();
      const formaName = String(rawTx.formaPagamento || 'PIXD').trim();
      const valorNum = Number(rawTx.valor) || 0;
      const formattedData = parsedDate.isValid
        ? formatDateAsBR(parsedDate.ano, parsedDate.mes, parsedDate.dia)
        : rawTx.data && String(rawTx.data).trim()
          ? String(rawTx.data).trim()
          : `01/${String(txMes).padStart(2, '0')}/${txAno}`;

      let catObj = nextCategories.find(
        (c) => c.nome.toUpperCase() === catName.toUpperCase() && c.tipo === tipo,
      );
      if (!catObj) {
        catObj = {
          id: generateId('cat'),
          updatedAt: nowIso,
          nome: catName,
          tipo,
          subcategorias: [descName],
        };
        nextCategories.push(catObj);
      } else if (
        descName &&
        !catObj.subcategorias.some((s) => s.toLowerCase() === descName.toLowerCase())
      ) {
        catObj.subcategorias.push(descName);
      }

      addTitularUnique(titularName);
      addFormaUnique(formaName);

      const hasExplicitId = Boolean(rawTx.id && String(rawTx.id).trim());
      const resolvedId = hasExplicitId
        ? String(rawTx.id).trim()
        : computeDeterministicTransactionId({
            data: formattedData,
            descricao: descName,
            valor: valorNum,
            tipo,
            banco: rawTx.banco,
            cartaoNome: rawTx.cartaoNome,
            formaPagamento: formaName,
          });

      const incomingTs = toTimestampMs(rawTx.updatedAt);
      const hasIncomingUpdatedAt = incomingTs > 0;

      const normalizedIncoming: Transaction = {
        id: resolvedId,
        updatedAt: hasIncomingUpdatedAt ? String(rawTx.updatedAt) : nowIso,
        data: formattedData,
        mes: txMes,
        ano: txAno,
        tipo,
        categoria: catObj.nome,
        descricao: descName,
        valor: valorNum,
        obs: String(rawTx.obs || ''),
        formaPagamento: formaName,
        titular: titularName,
        ...(rawTx.cartaoId ? { cartaoId: String(rawTx.cartaoId) } : {}),
        ...(rawTx.cartaoNome ? { cartaoNome: String(rawTx.cartaoNome) } : {}),
        ...(typeof rawTx.parcelaAtual === 'number' ? { parcelaAtual: rawTx.parcelaAtual } : {}),
        ...(typeof rawTx.totalParcelas === 'number' ? { totalParcelas: rawTx.totalParcelas } : {}),
        ...(rawTx.parcelamentoGrupoId
          ? { parcelamentoGrupoId: String(rawTx.parcelamentoGrupoId) }
          : {}),
      };

      const targetKey = getPeriodKey(txAno, txMes);
      importedPeriodsSet.add(targetKey);
      importedTransactionsCount += 1;

      if (!nextPeriods[targetKey]) {
        const baseBanks = hasIncomingBanks
          ? mergeBanksSnapshot(undefined, chunk.bancos)
          : cloneCarriedForwardBanks(
              findTemplateBanksForPeriod(nextPeriods, targetKey),
              targetKey,
            );
        const baseAssets = cloneCarriedForwardAssets(
          findTemplateAssetsForPeriod(nextPeriods, targetKey),
          baseBanks,
        );
        nextPeriods[targetKey] = {
          periodoKey: targetKey,
          ano: txAno,
          mes: txMes,
          lancamentos: [],
          bancos:
            baseAssets.length > 0
              ? reconcileBanksWithAssets(baseBanks, baseAssets)
              : baseBanks,
          ativos: baseAssets,
          bancosManualmenteEditados: incomingBanksManual,
          metas: {},
        };
      }

      const existingPeriodKey = globalTxPeriodById.get(resolvedId);
      if (!existingPeriodKey) {
        nextPeriods[targetKey].lancamentos.push(normalizedIncoming);
        globalTxPeriodById.set(resolvedId, targetKey);
        addedCount += 1;
        continue;
      }

      const existingBucket = nextPeriods[existingPeriodKey];
      const existingTx = existingBucket?.lancamentos.find((t) => t.id === resolvedId);
      if (!existingTx) {
        nextPeriods[targetKey].lancamentos.push(normalizedIncoming);
        globalTxPeriodById.set(resolvedId, targetKey);
        addedCount += 1;
        continue;
      }

      const existingTs = toTimestampMs(existingTx.updatedAt);

      // Keep existing if incoming lacks updatedAt or is older/same timestamp
      if (!hasIncomingUpdatedAt || incomingTs <= existingTs) {
        ignoredCount += 1;
        continue;
      }

      // Incoming has strictly newer updatedAt -> update (and move period if changed)
      if (existingPeriodKey === targetKey) {
        nextPeriods[targetKey] = {
          ...nextPeriods[targetKey],
          lancamentos: nextPeriods[targetKey].lancamentos.map((t) =>
            t.id === resolvedId ? normalizedIncoming : t,
          ),
        };
      } else {
        nextPeriods[existingPeriodKey] = {
          ...nextPeriods[existingPeriodKey],
          lancamentos: nextPeriods[existingPeriodKey].lancamentos.filter(
            (t) => t.id !== resolvedId,
          ),
        };
        nextPeriods[targetKey] = {
          ...nextPeriods[targetKey],
          lancamentos: [...nextPeriods[targetKey].lancamentos, normalizedIncoming],
        };
        globalTxPeriodById.set(resolvedId, targetKey);
      }
      updatedCount += 1;
    }
  };

  for (const file of rawFiles) {
    try {
      const parsed = JSON.parse(file.content) as LegacyOrStandardImportPayload;
      if (typeof parsed !== 'object' || parsed === null) {
        errors.push(
          `Arquivo "${file.name}" não possui o formato válido do Gestor Financeiro.`,
        );
        continue;
      }

      // Merge top-level auxiliary lists first
      mergeCategoryList(nextCategories, parsed.categorias);
      mergeCreditCardList(nextCartoes, parsed.cartoes);
      if (Array.isArray(parsed.titulares)) {
        for (const t of parsed.titulares) addTitularUnique(t);
      }
      if (Array.isArray(parsed.formasPagamento)) {
        for (const f of parsed.formasPagamento) addFormaUnique(f);
      }
      if (parsed.marketCache) {
        nextMarketCache = mergeMarketRatesCaches(
          nextMarketCache,
          parsed.marketCache,
        );
      }

      // Case 1: Full backup payload (exportType === 'full' or periods dictionary)
      if (
        (parsed.exportType === 'full' || (parsed.periods && typeof parsed.periods === 'object')) &&
        parsed.periods &&
        !Array.isArray(parsed.periods)
      ) {
        const periodEntries = Object.entries(parsed.periods);
        if (periodEntries.length === 0) {
          errors.push(`Backup "${file.name}" não contém períodos válidos.`);
          continue;
        }

        for (const [rawKey, snap] of periodEntries) {
          if (!snap || typeof snap !== 'object') continue;
          const periodInfo = parsePeriodoField({
            periodo: snap.periodoKey || rawKey,
            ano: snap.ano,
            mes: snap.mes,
          });
          if (!periodInfo.isValid) continue;

          const rawTxs = Array.isArray(snap.lancamentos)
            ? snap.lancamentos
            : [];
          mergeSinglePeriodChunk({
            ano: periodInfo.ano,
            mes: periodInfo.mes,
            rawTransactions: rawTxs,
            bancos: snap.bancos,
            ativos: snap.ativos,
            bancosManualmenteEditados: snap.bancosManualmenteEditados,
            metas: snap.metas,
          });
        }
        continue;
      }

      // Case 2: Single period export (standard or legacy)
      const periodInfo = parsePeriodoField(parsed);
      const rawTransactions = Array.isArray(parsed.transacoes)
        ? parsed.transacoes
        : Array.isArray(parsed.lancamentos)
          ? parsed.lancamentos
          : null;

      if (!periodInfo.isValid || rawTransactions === null) {
        errors.push(
          `Arquivo "${file.name}" não possui o formato válido do Gestor Financeiro.`,
        );
        continue;
      }

      mergeSinglePeriodChunk({
        ano: periodInfo.ano,
        mes: periodInfo.mes,
        rawTransactions,
        bancos: parsed.bancos,
        ativos: parsed.ativos,
        metas: parsed.metas,
      });
    } catch {
      errors.push(`Erro ao ler JSON de "${file.name}".`);
    }
  }

  // Garante ordenação cronológica em todos os períodos após importação/mesclagem
  for (const [pKey, snap] of Object.entries(nextPeriods)) {
    nextPeriods[pKey] = {
      ...snap,
      lancamentos: sortTransactionsByDate(snap.lancamentos),
    };
  }

  const importedPeriods = Array.from(importedPeriodsSet).sort();
  let activeAno = currentStore.activeAno;
  let activeMes = currentStore.activeMes;
  if (importedPeriods.length === 1) {
    const [y, m] = importedPeriods[0].split('-').map(Number);
    if (y && m) {
      activeAno = y;
      activeMes = m;
    }
  }

  return {
    nextStore: {
      ...currentStore,
      activeAno,
      activeMes,
      periods: nextPeriods,
      categorias: nextCategories,
      titulares: Array.from(nextTitularesMap.values()),
      formasPagamento: Array.from(nextFormasMap.values()),
      cartoes: nextCartoes,
      ...(nextMarketCache ? { marketCache: nextMarketCache } : {}),
    },
    importedPeriods,
    importedTransactionsCount,
    addedCount,
    updatedCount,
    ignoredCount,
    errors,
  };
}

/**
 * Clears transactions (`lancamentos`) from either the active period only
 * or all periods, while keeping Categories, Titulares, Formas de Pagamento,
 * and Bank balances completely intact.
 */
export function clearStoreTransactions(
  store: FinanceStore,
  scope: 'active' | 'all' = 'all',
): FinanceStore {
  const activeKey = getPeriodKey(store.activeAno, store.activeMes);
  const nextPeriods: Record<string, PeriodSnapshot> = {};

  for (const [key, snap] of Object.entries(store.periods)) {
    if (scope === 'all' || key === activeKey) {
      nextPeriods[key] = {
        ...snap,
        lancamentos: [],
      };
    } else {
      nextPeriods[key] = snap;
    }
  }

  // Ensure active period exists cleanly with 0 transactions
  if (!nextPeriods[activeKey]) {
    const activeSnap = getOrCreatePeriodSnapshot(store, store.activeAno, store.activeMes);
    nextPeriods[activeKey] = {
      ...activeSnap,
      lancamentos: [],
    };
  }

  return {
    ...store,
    periods: nextPeriods,
  };
}

/**
 * Fresh-start / "Modo Amigo" reset:
 * - Deletes all transactions across all periods
 * - Zeroes out all monetary fields (R$ 0,00) in Bancos & Investimentos while keeping institution names
 * - Preserves Categorias, Subcategorias, Titulares, and Formas de Pagamento intact
 */
export function resetStoreForFreshStart(store: FinanceStore): FinanceStore {
  const activeKey = getPeriodKey(store.activeAno, store.activeMes);
  const activeSnap = getOrCreatePeriodSnapshot(store, store.activeAno, store.activeMes);
  const sourceBanks =
    activeSnap.bancos.length > 0 ? activeSnap.bancos : DEFAULT_BANKS;

  const zeroedActiveBanks: BankAccount[] = sourceBanks.map((bank) => ({
    id: bank.id || generateId('bank'),
    nome: bank.nome,
    saldoConta: 0,
    descontoComprometido: 0,
    caixinhaCofrinho: 0,
    investimentos: 0,
    criptomoedas: 0,
    faturaCC: 0,
    dividendosRecebidos: 0,
  }));

  return {
    ...store,
    periods: {
      [activeKey]: {
        periodoKey: activeKey,
        ano: store.activeAno,
        mes: store.activeMes,
        lancamentos: [],
        bancos: zeroedActiveBanks,
        ativos: [],
        bancosManualmenteEditados: true,
        metas: {},
      },
    },
  };
}

export type InstallmentValueMode = 'TOTAL' | 'PARCELA';

export function clampDayToMonth(ano: number, mes: number, dia: number): number {
  const safeDay = Math.max(1, Math.min(31, Math.round(dia)));
  const maxDayInMonth = new Date(ano, mes, 0).getDate();
  return Math.min(safeDay, maxDayInMonth);
}

export function addMonthsToYearMonth(
  ano: number,
  mes: number,
  offset: number,
): { ano: number; mes: number } {
  const totalMonths = ano * 12 + (mes - 1) + offset;
  return {
    ano: Math.floor(totalMonths / 12),
    mes: (((totalMonths % 12) + 12) % 12) + 1,
  };
}

export function getDefaultFirstInstallmentStart(
  purchaseAno: number,
  purchaseMes: number,
  purchaseDia: number,
  dueDay: number,
): { ano: number; mes: number; isNextMonth: boolean } {
  if (purchaseDia > dueDay) {
    const next = addMonthsToYearMonth(purchaseAno, purchaseMes, 1);
    return { ano: next.ano, mes: next.mes, isNextMonth: true };
  }
  return { ano: purchaseAno, mes: purchaseMes, isNextMonth: false };
}

export function splitAmountIntoInstallments(
  amount: number,
  installments: number,
  mode: InstallmentValueMode,
): number[] {
  const n = Math.max(1, Math.min(24, Math.round(installments)));
  const rawCents = Math.max(0, Math.round((Number(amount) || 0) * 100));

  if (mode === 'PARCELA' || n === 1) {
    const unitValue = rawCents / 100;
    return Array.from({ length: n }, () => unitValue);
  }

  const baseCents = Math.floor(rawCents / n);
  const remainderCents = rawCents - baseCents * n;

  return Array.from({ length: n }, (_, idx) => {
    const cents = baseCents + (idx < remainderCents ? 1 : 0);
    return cents / 100;
  });
}

export interface BuildInstallmentPlanInput {
  data: string;
  tipo: TransactionType;
  categoria: string;
  descricao: string;
  valor: number;
  obs: string;
  formaPagamento: string;
  titular: string;
  card: CreditCardConfig | null;
  parcelas: number;
  valorModo: InstallmentValueMode;
  primeiraParcelaOffset?: 0 | 1; // 0 = same month as purchase, 1 = next month
}

export interface InstallmentPlanResult {
  items: Array<Omit<Transaction, 'id'>>;
  totalValor: number;
  valorParcelaBase: number;
}

export function buildInstallmentPlan(
  input: BuildInstallmentPlanInput,
): InstallmentPlanResult {
  const parsed = parseBRDate(input.data);
  const baseAno = parsed.isValid ? parsed.ano : new Date().getFullYear();
  const baseMes = parsed.isValid ? parsed.mes : new Date().getMonth() + 1;
  const baseDia = parsed.isValid ? parsed.dia : 1;
  const n = Math.max(1, Math.min(24, Math.round(input.parcelas || 1)));
  const trimmedObs = input.obs.trim();
  const isCC = input.formaPagamento.trim().toUpperCase() === 'CC';

  const dueDay = input.card ? input.card.diaVencimento : baseDia;
  const startOffset = isCC
    ? typeof input.primeiraParcelaOffset === 'number'
      ? input.primeiraParcelaOffset
      : getDefaultFirstInstallmentStart(baseAno, baseMes, baseDia, dueDay).isNextMonth
        ? 1
        : 0
    : 0;

  // Single-payment (1x) preserves single-transaction behavior while honoring CC due-day competence routing
  if (!isCC || n === 1) {
    const cleanVal = Math.round((Number(input.valor) || 0) * 100) / 100;
    const singleObs =
      isCC && input.card
        ? trimmedObs
          ? `${trimmedObs} · ${input.card.nome}`
          : input.card.nome
        : trimmedObs;

    const targetYM = isCC
      ? addMonthsToYearMonth(baseAno, baseMes, startOffset)
      : { ano: baseAno, mes: baseMes };
    const singleDate =
      isCC && startOffset > 0
        ? `${String(clampDayToMonth(targetYM.ano, targetYM.mes, dueDay)).padStart(2, '0')}/${String(targetYM.mes).padStart(2, '0')}/${targetYM.ano}`
        : input.data;

    const singleTx: Omit<Transaction, 'id'> = {
      data: singleDate,
      mes: targetYM.mes,
      ano: targetYM.ano,
      tipo: input.tipo,
      categoria: input.categoria,
      descricao: input.descricao,
      valor: cleanVal,
      obs: singleObs,
      formaPagamento: input.formaPagamento,
      titular: input.titular,
      ...(isCC && input.card
        ? {
            cartaoId: input.card.id,
            cartaoNome: input.card.nome,
          }
        : {}),
    };

    return {
      items: [singleTx],
      totalValor: cleanVal,
      valorParcelaBase: cleanVal,
    };
  }

  const startYM = addMonthsToYearMonth(baseAno, baseMes, startOffset);
  const amounts = splitAmountIntoInstallments(input.valor, n, input.valorModo);
  const groupId = generateId('parc');

  const items: Array<Omit<Transaction, 'id'>> = amounts.map((val, idx) => {
    const targetYM = addMonthsToYearMonth(startYM.ano, startYM.mes, idx);
    const alignedDay = clampDayToMonth(targetYM.ano, targetYM.mes, dueDay);
    const formattedDate = `${String(alignedDay).padStart(2, '0')}/${String(targetYM.mes).padStart(2, '0')}/${targetYM.ano}`;
    const parcelaTag = `${idx + 1}/${n}`;
    const cardTag = input.card
      ? `${input.card.nome} (${parcelaTag})`
      : `Parcela ${parcelaTag}`;
    const fullObs = trimmedObs ? `${trimmedObs} · ${cardTag}` : cardTag;

    return {
      data: formattedDate,
      mes: targetYM.mes,
      ano: targetYM.ano,
      tipo: input.tipo,
      categoria: input.categoria,
      descricao: input.descricao,
      valor: val,
      obs: fullObs,
      formaPagamento: input.formaPagamento,
      titular: input.titular,
      cartaoId: input.card?.id,
      cartaoNome: input.card?.nome,
      parcelaAtual: idx + 1,
      totalParcelas: n,
      parcelamentoGrupoId: groupId,
    };
  });

  const totalCents = amounts.reduce((sum, v) => sum + Math.round(v * 100), 0);
  return {
    items,
    totalValor: totalCents / 100,
    valorParcelaBase: amounts[amounts.length - 1] ?? 0,
  };
}

export function addTransactionsBatchToStore(
  store: FinanceStore,
  items: Array<Omit<Transaction, 'id'>>,
): FinanceStore {
  if (items.length === 0) return store;

  const nextPeriods = { ...store.periods };
  const nowIso = new Date().toISOString();

  // Insert in reverse so items[0] ends up ahead in chronological/creation order when prepending,
  // or prepend per period in order. Grouping by period and prepending preserves installment order.
  const byPeriod = new Map<string, Transaction[]>();
  for (const item of items) {
    const key = getPeriodKey(item.ano, item.mes);
    const existingList = byPeriod.get(key) || [];
    existingList.push({ ...item, id: generateId('tx'), updatedAt: nowIso });
    byPeriod.set(key, existingList);
  }

  for (const [key, newTxs] of byPeriod.entries()) {
    const sample = newTxs[0];
    const targetSnap = getOrCreatePeriodSnapshot(
      { ...store, periods: nextPeriods },
      sample.ano,
      sample.mes,
    );
    nextPeriods[key] = {
      ...targetSnap,
      lancamentos: sortTransactionsByDate([...newTxs, ...targetSnap.lancamentos]),
    };
  }

  return {
    ...store,
    periods: nextPeriods,
  };
}

export interface CumulativePeriodPoint {
  periodoKey: string; // "YYYY-MM"
  ano: number;
  mes: number;
  receitas: number;
  despesas: number;
  saldoMes: number;
  saldoAcumulado: number;
  despesasCount: number;
  parcelasCount: number;
  status: 'historico' | 'atual' | 'futuro';
}

export interface CumulativeAndFutureOverview {
  activeKey: string;
  saldoAcumuladoAnterior: number;
  saldoMesAtual: number;
  saldoAcumuladoAtePeriodo: number;
  periodosAteAtualCount: number;
  receitasAcumuladasAtePeriodo: number;
  despesasAcumuladasAtePeriodo: number;
  despesasFuturasTotal: number;
  receitasFuturasTotal: number;
  despesasFuturasCount: number;
  parcelasFuturasCount: number;
  mesesFuturosCount: number;
  proximoMesComDespesa: {
    periodoKey: string;
    ano: number;
    mes: number;
    valor: number;
  } | null;
  timeline: CumulativePeriodPoint[];
}

export function computeCumulativeAndFutureOverview(
  periods: Record<string, PeriodSnapshot>,
  activeAno: number,
  activeMes: number,
  titularFilter = 'Todos',
): CumulativeAndFutureOverview {
  const activeKey = getPeriodKey(activeAno, activeMes);

  // Deduplicate transactions across all stored periods by tx.id
  const seenIds = new Set<string>();
  const allTransactions: Transaction[] = [];
  for (const snap of Object.values(periods)) {
    for (const tx of snap.lancamentos) {
      if (seenIds.has(tx.id)) continue;
      seenIds.add(tx.id);
      if (
        titularFilter !== 'Todos' &&
        tx.titular.toLowerCase() !== titularFilter.toLowerCase()
      ) {
        continue;
      }
      allTransactions.push(tx);
    }
  }

  interface Bucket {
    ano: number;
    mes: number;
    receitas: number;
    despesas: number;
    despesasCount: number;
    parcelasCount: number;
  }

  const buckets = new Map<string, Bucket>();
  buckets.set(activeKey, {
    ano: activeAno,
    mes: activeMes,
    receitas: 0,
    despesas: 0,
    despesasCount: 0,
    parcelasCount: 0,
  });

  for (const tx of allTransactions) {
    const key = getPeriodKey(tx.ano, tx.mes);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        ano: tx.ano,
        mes: tx.mes,
        receitas: 0,
        despesas: 0,
        despesasCount: 0,
        parcelasCount: 0,
      };
      buckets.set(key, bucket);
    }

    const val = Number(tx.valor) || 0;
    if (tx.tipo === 'RECEITA') {
      bucket.receitas += val;
    } else {
      bucket.despesas += val;
      bucket.despesasCount += 1;
      if (tx.parcelaAtual && tx.totalParcelas && tx.totalParcelas > 1) {
        bucket.parcelasCount += 1;
      }
    }
  }

  const sortedKeys = Array.from(buckets.keys()).sort((a, b) =>
    a.localeCompare(b),
  );

  let runningSaldoAcumulado = 0;
  let saldoAcumuladoAnterior = 0;
  let saldoMesAtual = 0;
  let periodosAteAtualCount = 0;
  let receitasAcumuladasAtePeriodo = 0;
  let despesasAcumuladasAtePeriodo = 0;
  let despesasFuturasTotal = 0;
  let receitasFuturasTotal = 0;
  let despesasFuturasCount = 0;
  let parcelasFuturasCount = 0;
  let mesesFuturosCount = 0;
  let proximoMesComDespesa: CumulativeAndFutureOverview['proximoMesComDespesa'] =
    null;

  const timeline: CumulativePeriodPoint[] = [];

  for (const key of sortedKeys) {
    const b = buckets.get(key)!;
    const saldoMes = b.receitas - b.despesas;
    runningSaldoAcumulado += saldoMes;

    const status: CumulativePeriodPoint['status'] =
      key < activeKey ? 'historico' : key === activeKey ? 'atual' : 'futuro';

    if (status === 'historico') {
      saldoAcumuladoAnterior += saldoMes;
    } else if (status === 'atual') {
      saldoMesAtual = saldoMes;
    }

    if (key <= activeKey) {
      periodosAteAtualCount += 1;
      receitasAcumuladasAtePeriodo += b.receitas;
      despesasAcumuladasAtePeriodo += b.despesas;
    } else {
      despesasFuturasTotal += b.despesas;
      receitasFuturasTotal += b.receitas;
      despesasFuturasCount += b.despesasCount;
      parcelasFuturasCount += b.parcelasCount;
      if (b.despesas > 0) {
        mesesFuturosCount += 1;
        if (!proximoMesComDespesa) {
          proximoMesComDespesa = {
            periodoKey: key,
            ano: b.ano,
            mes: b.mes,
            valor: b.despesas,
          };
        }
      }
    }

    timeline.push({
      periodoKey: key,
      ano: b.ano,
      mes: b.mes,
      receitas: b.receitas,
      despesas: b.despesas,
      saldoMes,
      saldoAcumulado: runningSaldoAcumulado,
      despesasCount: b.despesasCount,
      parcelasCount: b.parcelasCount,
      status,
    });
  }

  return {
    activeKey,
    saldoAcumuladoAnterior,
    saldoMesAtual,
    saldoAcumuladoAtePeriodo: saldoAcumuladoAnterior + saldoMesAtual,
    periodosAteAtualCount,
    receitasAcumuladasAtePeriodo,
    despesasAcumuladasAtePeriodo,
    despesasFuturasTotal,
    receitasFuturasTotal,
    despesasFuturasCount,
    parcelasFuturasCount,
    mesesFuturosCount,
    proximoMesComDespesa,
    timeline,
  };
}


