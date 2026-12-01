export type AnnualMonthRangeId = 'all' | 'h1' | 'h2' | 'recent';

export interface AnnualMonthRangeConfig {
  id: AnnualMonthRangeId;
  label: string;
  shortLabel: string;
  periodTag: string;
  monthIndices: readonly number[];
  description: string;
}

export const ANNUAL_MONTH_RANGES: readonly AnnualMonthRangeConfig[] = [
  {
    id: 'all',
    label: 'Todos (JAN–DEZ)',
    shortLabel: 'Todos',
    periodTag: 'JAN–DEZ',
    monthIndices: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    description: 'Visão anual completa (12 meses)',
  },
  {
    id: 'h1',
    label: '1º Sem. (JAN–JUN)',
    shortLabel: '1º Sem.',
    periodTag: 'JAN–JUN',
    monthIndices: [0, 1, 2, 3, 4, 5],
    description: '1º Semestre (6 meses)',
  },
  {
    id: 'h2',
    label: '2º Sem. (JUL–DEZ)',
    shortLabel: '2º Sem.',
    periodTag: 'JUL–DEZ',
    monthIndices: [6, 7, 8, 9, 10, 11],
    description: '2º Semestre (6 meses)',
  },
  {
    id: 'recent',
    label: 'Recentes (OUT–DEZ)',
    shortLabel: 'Recentes',
    periodTag: 'OUT–DEZ',
    monthIndices: [9, 10, 11],
    description: 'Último trimestre (3 meses)',
  },
] as const;

export function getAnnualMonthRangeConfig(
  rangeId: AnnualMonthRangeId,
): AnnualMonthRangeConfig {
  return (
    ANNUAL_MONTH_RANGES.find((item) => item.id === rangeId) ??
    ANNUAL_MONTH_RANGES[3]
  );
}

/**
 * Sums monthly values strictly for the selected month indices (0-based 0..11),
 * avoiding floating-point drift by rounding to cents.
 */
export function sumMonthsForIndices(
  months: readonly number[],
  indices: readonly number[],
): number {
  let totalCents = 0;
  for (const idx of indices) {
    const val = months[idx];
    if (typeof val === 'number' && Number.isFinite(val)) {
      totalCents += Math.round(val * 100);
    }
  }
  return totalCents / 100;
}

/**
 * Returns the latest non-null investment balance within the selected month indices.
 */
export function getLatestInvestmentForIndices(
  months: readonly (number | null)[],
  indices: readonly number[],
): number | null {
  for (let i = indices.length - 1; i >= 0; i -= 1) {
    const idx = indices[i];
    const val = months[idx];
    if (val !== null && val !== undefined && Number.isFinite(val)) {
      return val;
    }
  }
  return null;
}
