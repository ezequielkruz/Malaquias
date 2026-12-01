import type {
  AssetCategory,
  BankAccount,
  BankAssetItem,
  CachedQuoteEntry,
  MarketRatesCache,
} from '../types/finance';

export const DEFAULT_CDI_ANUAL = 10.65;
export const DEFAULT_SELIC_ANUAL = 10.75;
export const BUSINESS_DAYS_PER_YEAR = 252;

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  caixinha: 'Caixinha / Cofrinho',
  renda_fixa_cdi: 'Renda Fixa (CDI)',
  renda_fixa_prefixada: 'Renda Fixa (Prefixada)',
  bolsa: 'Bolsa (Ações / FIIs / ETFs)',
  cripto: 'Criptomoedas',
  manual: 'Outro / Manual',
};

export function createUniqueUuid(prefix = 'id'): string {
  try {
    if (
      typeof globalThis !== 'undefined' &&
      globalThis.crypto &&
      typeof globalThis.crypto.randomUUID === 'function'
    ) {
      return globalThis.crypto.randomUUID();
    }
  } catch {
    // Fallback below
  }
  const rnd = Math.random().toString(36).slice(2, 10);
  const ts = Date.now().toString(36);
  return `${prefix}_${ts}_${rnd}`;
}

export function roundCurrencyCents(value: number): number {
  return Math.round((Number(value) || 0) * 100) / 100;
}

export function toIsoDateString(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatIsoDateToBR(isoDate?: string): string {
  if (!isoDate) return '—';
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function parseIsoDateUTC(isoDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  if (!match) return null;
  const year = parseInt(match[1], 10);
  const month = parseInt(match[2], 10);
  const day = parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return null;
  }
  return dt;
}

/**
 * Computes Easter Sunday (UTC) for a given Gregorian year using Meeus/Jones/Butcher.
 */
function computeEasterSundayUTC(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function addUtcDays(date: Date, days: number): Date {
  const next = new Date(date.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function toUtcIsoKey(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * National fixed Brazilian holidays (MM-DD), including Nov 20 (Consciência Negra).
 */
const BRAZIL_FIXED_HOLIDAYS_MM_DD = new Set([
  '01-01', // Confraternização Universal
  '04-21', // Tiradentes
  '05-01', // Dia do Trabalho
  '09-07', // Independência do Brasil
  '10-12', // Nossa Senhora Aparecida
  '11-02', // Finados
  '11-15', // Proclamação da República
  '11-20', // Dia Nacional de Zumbi e da Consciência Negra
  '12-25', // Natal
]);

const movableHolidayCache = new Map<number, Set<string>>();

function getBrazilianMovableHolidaysForYear(year: number): Set<string> {
  const cached = movableHolidayCache.get(year);
  if (cached) return cached;

  const easter = computeEasterSundayUTC(year);
  const set = new Set<string>([
    toUtcIsoKey(addUtcDays(easter, -48)), // Segunda de Carnaval (B3/FEBRABAN)
    toUtcIsoKey(addUtcDays(easter, -47)), // Terça de Carnaval (B3/FEBRABAN)
    toUtcIsoKey(addUtcDays(easter, -2)), // Sexta-feira Santa
    toUtcIsoKey(addUtcDays(easter, 60)), // Corpus Christi
  ]);
  movableHolidayCache.set(year, set);
  return set;
}

export interface BusinessDaysOptions {
  customHolidays?: string[]; // YYYY-MM-DD or MM-DD
  includeMovableHolidays?: boolean;
}

export function isBrazilianHoliday(
  utcDate: Date,
  options: BusinessDaysOptions = {},
): boolean {
  const iso = toUtcIsoKey(utcDate);
  const mmdd = iso.slice(5);
  if (BRAZIL_FIXED_HOLIDAYS_MM_DD.has(mmdd)) {
    return true;
  }
  if (options.includeMovableHolidays !== false) {
    const movable = getBrazilianMovableHolidaysForYear(utcDate.getUTCFullYear());
    if (movable.has(iso)) return true;
  }
  if (Array.isArray(options.customHolidays) && options.customHolidays.length > 0) {
    for (const h of options.customHolidays) {
      const clean = String(h || '').trim();
      if (!clean) continue;
      if (clean === iso || clean === mmdd) return true;
    }
  }
  return false;
}

export function isBrazilianBusinessDay(
  utcDate: Date,
  options: BusinessDaysOptions = {},
): boolean {
  const dow = utcDate.getUTCDay();
  if (dow === 0 || dow === 6) return false;
  return !isBrazilianHoliday(utcDate, options);
}

/**
 * Counts Brazilian business days strictly after `dataBase` up to `dataFinal` inclusive:
 * `(dataBase, dataFinal]`. Never counts Saturdays, Sundays, or national holidays.
 */
export function countBusinessDaysBR(
  dataBaseIso: string,
  dataFinalIso: string = toIsoDateString(new Date()),
  options: BusinessDaysOptions = {},
): number {
  const start = parseIsoDateUTC(dataBaseIso);
  const end = parseIsoDateUTC(dataFinalIso);
  if (!start || !end || end.getTime() <= start.getTime()) {
    return 0;
  }

  let count = 0;
  const cursor = addUtcDays(start, 1);
  // Guard against absurd ranges (> 50 years)
  const maxEnd = Math.min(end.getTime(), start.getTime() + 366 * 50 * 86400000);
  while (cursor.getTime() <= maxEnd) {
    if (isBrazilianBusinessDay(cursor, options)) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return count;
}

export function getEffectiveCdiAnual(marketCache?: MarketRatesCache | null): number {
  if (
    marketCache &&
    typeof marketCache.cdiManualOverride === 'number' &&
    marketCache.cdiManualOverride > 0
  ) {
    return marketCache.cdiManualOverride;
  }
  if (marketCache && typeof marketCache.cdiAnual === 'number' && marketCache.cdiAnual > 0) {
    return marketCache.cdiAnual;
  }
  return DEFAULT_CDI_ANUAL;
}

/**
 * Computes daily business-day compound rate for CDI-linked investments:
 * taxaDiaria = Math.pow(1 + (cdiAnual / 100) * (percentualCdi / 100), 1 / 252) - 1
 */
export function computeDailyBusinessDayRate(
  annualRatePercent: number,
  percentualIndexador = 100,
): number {
  const safeAnnual = Math.max(0, Number(annualRatePercent) || 0);
  const safePct = Math.max(0, Number(percentualIndexador) || 0);
  const effectiveAnnual = (safeAnnual / 100) * (safePct / 100);
  if (effectiveAnnual <= 0) return 0;
  return Math.pow(1 + effectiveAnnual, 1 / BUSINESS_DAYS_PER_YEAR) - 1;
}

export interface AssetValuationResult {
  assetId: string;
  valorConfirmado: number;
  diasUteis: number;
  taxaAnualEfetiva: number;
  taxaDiaria: number;
  rendimentoEstimado: number;
  valorEstimadoAtualizado: number;
  quoteUsed: CachedQuoteEntry | null;
  valuationMode: 'cdi' | 'prefixada' | 'cotacao' | 'manual';
}

export function computeAssetValuation(
  asset: BankAssetItem,
  marketCache?: MarketRatesCache | null,
  referenceIsoDate: string = toIsoDateString(new Date()),
): AssetValuationResult {
  const valorConfirmado = Math.max(0, roundCurrencyCents(asset.valorBase));
  const diasUteis = countBusinessDaysBR(asset.dataBase, referenceIsoDate, {
    customHolidays: marketCache?.feriadosNacionaisCustom,
  });

  const tickerNorm = String(asset.ticker || '')
    .trim()
    .toUpperCase();
  const qtd = Number(asset.quantidade) || 0;
  const quoteEntry =
    tickerNorm && marketCache?.quotes?.[tickerNorm]
      ? marketCache.quotes[tickerNorm]
      : null;

  // 1. Quote-based valuation for Bolsa / Cripto when ticker + quantity + cached quote exist
  if (
    (asset.categoriaAtivo === 'bolsa' || asset.categoriaAtivo === 'cripto') &&
    tickerNorm &&
    qtd > 0 &&
    quoteEntry &&
    quoteEntry.priceBRL > 0
  ) {
    const valorMercado = roundCurrencyCents(qtd * quoteEntry.priceBRL);
    const variacao = roundCurrencyCents(valorMercado - valorConfirmado);
    return {
      assetId: asset.id,
      valorConfirmado,
      diasUteis,
      taxaAnualEfetiva: 0,
      taxaDiaria: 0,
      rendimentoEstimado: variacao,
      valorEstimadoAtualizado: valorMercado,
      quoteUsed: quoteEntry,
      valuationMode: 'cotacao',
    };
  }

  // 2. CDI-linked assets (Caixinha / Renda Fixa CDI)
  if (
    asset.categoriaAtivo === 'caixinha' ||
    asset.categoriaAtivo === 'renda_fixa_cdi'
  ) {
    const cdiBase = getEffectiveCdiAnual(marketCache);
    const pctCdi =
      typeof asset.percentualCdi === 'number' && asset.percentualCdi > 0
        ? asset.percentualCdi
        : 100;
    const manualFallback = Number(asset.taxaAnualManual) || 0;

    let taxaAnualEfetiva = cdiBase * (pctCdi / 100);
    let taxaDiaria = computeDailyBusinessDayRate(cdiBase, pctCdi);
    if (taxaDiaria <= 0 && manualFallback > 0) {
      taxaAnualEfetiva = manualFallback;
      taxaDiaria = computeDailyBusinessDayRate(manualFallback, 100);
    }

    const factor = diasUteis > 0 && taxaDiaria > 0 ? Math.pow(1 + taxaDiaria, diasUteis) : 1;
    const valorEstimadoAtualizado = roundCurrencyCents(valorConfirmado * factor);
    const rendimentoEstimado = roundCurrencyCents(
      valorEstimadoAtualizado - valorConfirmado,
    );

    return {
      assetId: asset.id,
      valorConfirmado,
      diasUteis,
      taxaAnualEfetiva,
      taxaDiaria,
      rendimentoEstimado,
      valorEstimadoAtualizado,
      quoteUsed: quoteEntry,
      valuationMode: 'cdi',
    };
  }

  // 3. Prefixed rate or manual annual rate fallback
  const manualAnnual = Number(asset.taxaAnualManual) || 0;
  if (
    (asset.categoriaAtivo === 'renda_fixa_prefixada' || manualAnnual > 0) &&
    manualAnnual > 0
  ) {
    const taxaDiaria = computeDailyBusinessDayRate(manualAnnual, 100);
    const factor = diasUteis > 0 ? Math.pow(1 + taxaDiaria, diasUteis) : 1;
    const valorEstimadoAtualizado = roundCurrencyCents(valorConfirmado * factor);
    const rendimentoEstimado = roundCurrencyCents(
      valorEstimadoAtualizado - valorConfirmado,
    );

    return {
      assetId: asset.id,
      valorConfirmado,
      diasUteis,
      taxaAnualEfetiva: manualAnnual,
      taxaDiaria,
      rendimentoEstimado,
      valorEstimadoAtualizado,
      quoteUsed: quoteEntry,
      valuationMode: 'prefixada',
    };
  }

  return {
    assetId: asset.id,
    valorConfirmado,
    diasUteis,
    taxaAnualEfetiva: 0,
    taxaDiaria: 0,
    rendimentoEstimado: 0,
    valorEstimadoAtualizado: valorConfirmado,
    quoteUsed: quoteEntry,
    valuationMode: 'manual',
  };
}

export type BankFieldBucket = 'caixinhaCofrinho' | 'investimentos' | 'criptomoedas';

export function getBankFieldBucketForCategory(
  categoria: AssetCategory,
): BankFieldBucket {
  if (categoria === 'caixinha') return 'caixinhaCofrinho';
  if (categoria === 'cripto') return 'criptomoedas';
  return 'investimentos';
}

function normalizeBankName(name?: string): string {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function getAssetsForBank(
  bank: Pick<BankAccount, 'id' | 'nome'>,
  ativos: BankAssetItem[] = [],
): BankAssetItem[] {
  const bankNorm = normalizeBankName(bank.nome);
  return ativos.filter(
    (a) =>
      a.bancoId === bank.id ||
      (bankNorm.length > 0 && normalizeBankName(a.bancoNome) === bankNorm),
  );
}

/**
 * Reconciles BankAccount totals (`caixinhaCofrinho`, `investimentos`, `criptomoedas`)
 * from detailed BankAssetItem entries whenever a bank has items in a bucket.
 * Buckets with 0 detailed items remain untouched for manual editing unless `zeroEmptyBuckets` is set.
 */
export function reconcileBanksWithAssets(
  bancos: BankAccount[],
  ativos: BankAssetItem[] = [],
  options: { zeroEmptyBucketsForAffectedBanks?: Set<string> } = {},
): BankAccount[] {
  if (!Array.isArray(bancos) || bancos.length === 0) return bancos;

  return bancos.map((bank) => {
    const bankAssets = getAssetsForBank(bank, ativos);
    const affectedBuckets = options.zeroEmptyBucketsForAffectedBanks;

    if (bankAssets.length === 0 && !affectedBuckets) {
      return bank;
    }

    let caixinhaSum = 0;
    let caixinhaCount = 0;
    let investSum = 0;
    let investCount = 0;
    let criptoSum = 0;
    let criptoCount = 0;

    for (const item of bankAssets) {
      const val = roundCurrencyCents(item.valorBase);
      const bucket = getBankFieldBucketForCategory(item.categoriaAtivo);
      if (bucket === 'caixinhaCofrinho') {
        caixinhaSum += val;
        caixinhaCount += 1;
      } else if (bucket === 'criptomoedas') {
        criptoSum += val;
        criptoCount += 1;
      } else {
        investSum += val;
        investCount += 1;
      }
    }

    return {
      ...bank,
      caixinhaCofrinho:
        caixinhaCount > 0
          ? roundCurrencyCents(caixinhaSum)
          : affectedBuckets?.has(`${bank.id}::caixinhaCofrinho`)
            ? 0
            : bank.caixinhaCofrinho,
      investimentos:
        investCount > 0
          ? roundCurrencyCents(investSum)
          : affectedBuckets?.has(`${bank.id}::investimentos`)
            ? 0
            : bank.investimentos,
      criptomoedas:
        criptoCount > 0
          ? roundCurrencyCents(criptoSum)
          : affectedBuckets?.has(`${bank.id}::criptomoedas`)
            ? 0
            : bank.criptomoedas,
    };
  });
}

export function sanitizeBankAssetItem(
  raw: Partial<BankAssetItem>,
  fallbackBank?: Pick<BankAccount, 'id' | 'nome'>,
  nowIso: string = new Date().toISOString(),
): BankAssetItem {
  const validCategories: AssetCategory[] = [
    'caixinha',
    'renda_fixa_cdi',
    'renda_fixa_prefixada',
    'bolsa',
    'cripto',
    'manual',
  ];
  const categoriaAtivo: AssetCategory = validCategories.includes(
    raw.categoriaAtivo as AssetCategory,
  )
    ? (raw.categoriaAtivo as AssetCategory)
    : 'caixinha';

  const cleanTicker = raw.ticker
    ? String(raw.ticker).trim().toUpperCase()
    : undefined;
  const cleanQty =
    typeof raw.quantidade === 'number' && raw.quantidade > 0
      ? raw.quantidade
      : undefined;
  const cleanTaxaManual =
    typeof raw.taxaAnualManual === 'number' && raw.taxaAnualManual >= 0
      ? raw.taxaAnualManual
      : undefined;

  const parsedBaseDate = parseIsoDateUTC(String(raw.dataBase || ''));
  const dataBase = parsedBaseDate
    ? String(raw.dataBase).trim()
    : toIsoDateString(new Date());

  return {
    id:
      raw.id && String(raw.id).trim()
        ? String(raw.id).trim()
        : createUniqueUuid('asset'),
    updatedAt: raw.updatedAt || nowIso,
    nome: String(raw.nome || 'Investimento').trim() || 'Investimento',
    bancoId: String(raw.bancoId || fallbackBank?.id || '').trim(),
    bancoNome: String(raw.bancoNome || fallbackBank?.nome || '').trim(),
    categoriaAtivo,
    valorBase: Math.max(0, roundCurrencyCents(Number(raw.valorBase) || 0)),
    percentualCdi:
      typeof raw.percentualCdi === 'number' && raw.percentualCdi >= 0
        ? raw.percentualCdi
        : 100,
    ...(cleanTaxaManual !== undefined ? { taxaAnualManual: cleanTaxaManual } : {}),
    ...(cleanTicker ? { ticker: cleanTicker } : {}),
    ...(cleanQty !== undefined ? { quantidade: cleanQty } : {}),
    dataBase,
    ...(raw.ultimoRendimentoAplicadoEm
      ? { ultimoRendimentoAplicadoEm: String(raw.ultimoRendimentoAplicadoEm) }
      : {}),
  };
}
