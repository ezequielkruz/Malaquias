import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarRange, ChevronDown, ChevronRight } from 'lucide-react';
import type { CategoryConfig, PeriodSnapshot } from '../types/finance';
import {
  ANNUAL_MONTH_RANGES,
  getAnnualMonthRangeConfig,
  getLatestInvestmentForIndices,
  sumMonthsForIndices,
  type AnnualMonthRangeId,
} from '../utils/annualRange';
import {
  computeAnnualBankInvestments,
  computeAnnualPivot,
} from '../utils/calculations';
import { formatBRL, MONTH_ABBR } from '../utils/format';

interface OrcamentoAnualTabProps {
  ano: number;
  activeAno?: number;
  activeMes?: number;
  periods: Record<string, PeriodSnapshot>;
  categories: CategoryConfig[];
}

export const OrcamentoAnualTab: React.FC<OrcamentoAnualTabProps> = ({
  ano,
  activeAno,
  activeMes,
  periods,
  categories,
}) => {
  const pivot = useMemo(
    () => computeAnnualPivot(periods, categories, ano),
    [periods, categories, ano],
  );
  const bankInvestments = useMemo(
    () => computeAnnualBankInvestments(periods, ano, activeAno, activeMes),
    [periods, ano, activeAno, activeMes],
  );

  // Month range slice state (defaults to 'recent' OUT–DEZ to avoid horizontal overflow on desktop)
  const [monthRange, setMonthRange] = useState<AnnualMonthRangeId>('recent');
  const tableScrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (tableScrollRef.current) {
      tableScrollRef.current.scrollLeft = 0;
    }
  }, [monthRange]);

  const rangeConfig = useMemo(
    () => getAnnualMonthRangeConfig(monthRange),
    [monthRange],
  );
  const visibleMonthIndices = rangeConfig.monthIndices;
  const visibleIndexSet = useMemo(
    () => new Set<number>(visibleMonthIndices),
    [visibleMonthIndices],
  );
  const isFullYear = monthRange === 'all';

  // Expanded groups state
  const [expandedReceitasSection, setExpandedReceitasSection] = useState(true);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({
    RECEITAS: true,
    ALIMENTAÇÃO: true,
    CASA: true,
  });

  // Selected category for monthly evolution bar chart
  const [selectedChartKey, setSelectedChartKey] = useState<string>('TOTAL_DESPESAS');

  const toggleGroup = (key: string) => {
    setExpandedGroups((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Determine chart series based on selected row (keeps full 12-month view)
  const chartData = useMemo(() => {
    if (selectedChartKey === 'TOTAL_RECEITAS') {
      return {
        label: 'Total Receitas',
        color: 'bg-[var(--semantic-income)]',
        months: pivot.totalReceitasMonths,
        total: pivot.totalReceitasAno,
        isSnapshot: false,
      };
    }
    if (selectedChartKey === 'TOTAL_DESPESAS') {
      return {
        label: 'Total Despesas',
        color: 'bg-[var(--semantic-expense)]',
        months: pivot.totalDespesasMonths,
        total: pivot.totalDespesasAno,
        isSnapshot: false,
      };
    }
    if (selectedChartKey === 'SALDO') {
      return {
        label: 'Saldo Mensal (Receitas − Despesas)',
        color: 'bg-[var(--accent-secondary)]',
        months: pivot.saldoMonths,
        total: pivot.saldoAno,
        isSnapshot: false,
      };
    }
    if (selectedChartKey === 'PATRIMONIO_INVESTIDO') {
      return {
        label: 'Patrimônio Investido (Bancos + Cripto)',
        color: 'bg-[var(--accent-blue)]',
        months: bankInvestments.months.map((v) => v ?? 0),
        total: bankInvestments.latestValue ?? 0,
        isSnapshot: true,
      };
    }

    const foundRec = pivot.receitasGroups.find(
      (g) => `REC::${g.categoria}` === selectedChartKey,
    );
    if (foundRec) {
      return {
        label: `Receitas: ${foundRec.categoria}`,
        color: 'bg-[var(--semantic-income)]',
        months: foundRec.months,
        total: foundRec.total,
        isSnapshot: false,
      };
    }

    const foundDesp = pivot.despesasGroups.find(
      (g) => `DESP::${g.categoria}` === selectedChartKey,
    );
    if (foundDesp) {
      return {
        label: `Despesas: ${foundDesp.categoria}`,
        color: 'bg-[var(--semantic-invest)]',
        months: foundDesp.months,
        total: foundDesp.total,
        isSnapshot: false,
      };
    }

    return {
      label: 'Total Despesas',
      color: 'bg-[var(--semantic-expense)]',
      months: pivot.totalDespesasMonths,
      total: pivot.totalDespesasAno,
      isSnapshot: false,
    };
  }, [pivot, bankInvestments, selectedChartKey]);

  const maxChartVal = Math.max(
    ...chartData.months.map((v) => Math.abs(v)),
    1,
  );

  // Slice-aware pivot totals for the table's TOTAL column
  const sliceReceitasTotal = useMemo(
    () =>
      isFullYear
        ? pivot.totalReceitasAno
        : sumMonthsForIndices(pivot.totalReceitasMonths, visibleMonthIndices),
    [isFullYear, pivot.totalReceitasAno, pivot.totalReceitasMonths, visibleMonthIndices],
  );

  const sliceDespesasTotal = useMemo(
    () =>
      isFullYear
        ? pivot.totalDespesasAno
        : sumMonthsForIndices(pivot.totalDespesasMonths, visibleMonthIndices),
    [isFullYear, pivot.totalDespesasAno, pivot.totalDespesasMonths, visibleMonthIndices],
  );

  const sliceSaldoTotal = useMemo(
    () =>
      isFullYear
        ? pivot.saldoAno
        : sumMonthsForIndices(pivot.saldoMonths, visibleMonthIndices),
    [isFullYear, pivot.saldoAno, pivot.saldoMonths, visibleMonthIndices],
  );

  const sliceBankInvestmentLatest = useMemo(
    () =>
      isFullYear
        ? bankInvestments.latestValue
        : getLatestInvestmentForIndices(bankInvestments.months, visibleMonthIndices),
    [isFullYear, bankInvestments.latestValue, bankInvestments.months, visibleMonthIndices],
  );

  // Responsive column sizing tuned per range so tables never overflow unnecessarily
  const tableMinWidthClass =
    monthRange === 'all'
      ? 'min-w-[1160px]'
      : monthRange === 'h1' || monthRange === 'h2'
        ? 'min-w-[740px]'
        : 'min-w-[490px]';

  const monthHeaderPaddingClass =
    monthRange === 'all'
      ? 'py-3 px-2 min-w-[76px]'
      : monthRange === 'h1' || monthRange === 'h2'
        ? 'py-3 px-2.5 sm:px-3 min-w-[88px]'
        : 'py-3 px-2.5 sm:px-4 min-w-[92px] sm:min-w-[104px]';

  const monthCellPaddingClass =
    monthRange === 'all'
      ? 'px-2'
      : monthRange === 'h1' || monthRange === 'h2'
        ? 'px-2.5 sm:px-3'
        : 'px-2.5 sm:px-4';

  const totalColumnClass =
    monthRange === 'all'
      ? 'px-3 min-w-[104px]'
      : 'px-3 sm:px-4 min-w-[112px] sm:min-w-[120px]';

  const stickyColumnBaseClass =
    'sticky left-0 border-r-2 border-[var(--border-subtle)] shadow-[3px_0_8px_-5px_rgba(0,0,0,0.28)]';

  const stickyWidthClass =
    'w-36 min-w-[144px] max-w-[156px] sm:w-56 sm:min-w-[215px] sm:max-w-[235px]';

  return (
    <section aria-label="Orçamento Anual" className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            Orçamento Anual — {ano}
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-0.5">
            Visão consolidada JAN–DEZ alimentada pelo armazenamento local e arquivos JSON importados
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSelectedChartKey('TOTAL_RECEITAS')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border-[1.5px] transition-colors cursor-pointer ${
              selectedChartKey === 'TOTAL_RECEITAS'
                ? 'bg-[var(--card-income-bg)] border-[var(--card-income-border)] text-[var(--semantic-income)]'
                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
            }`}
          >
            Gráfico: Receitas
          </button>
          <button
            type="button"
            onClick={() => setSelectedChartKey('TOTAL_DESPESAS')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border-[1.5px] transition-colors cursor-pointer ${
              selectedChartKey === 'TOTAL_DESPESAS'
                ? 'bg-[var(--card-expense-bg)] border-[var(--card-expense-border)] text-[var(--semantic-expense)]'
                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
            }`}
          >
            Gráfico: Despesas
          </button>
          <button
            type="button"
            onClick={() => setSelectedChartKey('SALDO')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border-[1.5px] transition-colors cursor-pointer ${
              selectedChartKey === 'SALDO'
                ? 'bg-[var(--card-gold-bg)] border-[var(--card-gold-border)] text-[var(--text-primary)]'
                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
            }`}
          >
            Gráfico: Saldo
          </button>
          <button
            type="button"
            onClick={() => setSelectedChartKey('PATRIMONIO_INVESTIDO')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold border-[1.5px] transition-colors cursor-pointer ${
              selectedChartKey === 'PATRIMONIO_INVESTIDO'
                ? 'bg-[var(--card-blue-bg)] border-[var(--card-blue-border)] text-[var(--accent-blue)]'
                : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
            }`}
          >
            Gráfico: Investido
          </button>
        </div>
      </div>

      {/* Category Evolution Bar Chart */}
      <div className="rounded-xl border-[1.5px] border-[var(--card-blue-border)] bg-[var(--bg-surface)] [box-shadow:var(--card-shadow)] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="font-display text-sm sm:text-base font-semibold text-[var(--text-primary)]">
              Evolução Mensal: {chartData.label}
            </h2>
            <p className="text-xs text-[var(--text-muted)]">
              Clique em qualquer categoria na matriz abaixo para inspecionar sua evolução mensal (JAN–DEZ)
            </p>
          </div>
          <span className="font-mono-nums text-sm font-bold text-[var(--text-primary)] whitespace-nowrap">
            {chartData.isSnapshot ? `Posição ${ano}: ` : `Acumulado ${ano}: `}
            {formatBRL(chartData.total)}
          </span>
        </div>

        <div className="grid grid-cols-12 gap-1 sm:gap-2 items-end h-40 pt-4 border-b border-[var(--border-subtle)] pb-2">
          {MONTH_ABBR.map((mAbbr, idx) => {
            const val = chartData.months[idx] || 0;
            const pct = (Math.abs(val) / maxChartVal) * 100;
            const isInVisibleSlice = visibleIndexSet.has(idx);
            const isActiveMonth = activeAno === ano && activeMes === idx + 1;
            const barColor =
              selectedChartKey === 'SALDO'
                ? val >= 0
                  ? 'bg-[var(--semantic-income)]'
                  : 'bg-[var(--semantic-expense)]'
                : chartData.color;

            return (
              <div
                key={mAbbr}
                className={`flex flex-col items-center justify-end h-full gap-1.5 min-w-0 transition-opacity ${
                  isInVisibleSlice ? 'opacity-100' : 'opacity-50'
                }`}
                title={`${mAbbr}/${ano}: ${formatBRL(val)}`}
              >
                <span className="font-mono-nums text-[9px] sm:text-[10px] font-medium text-[var(--text-secondary)] whitespace-nowrap truncate max-w-full">
                  {val !== 0
                    ? Math.abs(val) >= 1000
                      ? `${(val / 1000).toFixed(1)}k`
                      : Math.round(val)
                    : ''}
                </span>
                <div className="w-full max-w-[32px] h-24 bg-[var(--chart-track)] rounded-t flex items-end overflow-hidden border border-[var(--border-subtle)]">
                  <div
                    className={`w-full ${barColor} transition-all duration-300`}
                    style={{
                      height: `${Math.max(pct, val !== 0 ? 5 : 0)}%`,
                    }}
                  />
                </div>
                <span
                  className={`font-mono-nums text-[9px] sm:text-[11px] font-semibold ${
                    isActiveMonth
                      ? 'text-[var(--accent-gold)] underline underline-offset-2'
                      : isInVisibleSlice
                        ? 'text-[var(--text-primary)]'
                        : 'text-[var(--text-muted)]'
                  }`}
                >
                  {mAbbr}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Pivot Matrix Card with Month Range Tabs */}
      <div className="rounded-xl border-[1.5px] border-[var(--border-subtle)] bg-[var(--bg-surface)] [box-shadow:var(--card-shadow)] min-w-0 overflow-hidden">
        {/* Range Selector & Active Slice Indicator */}
        <div className="px-3.5 sm:px-4 py-3 border-b border-[var(--border-subtle)] bg-[var(--bg-header)] flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-primary)]">
              <CalendarRange className="w-4 h-4 text-[var(--accent-gold)] shrink-0" aria-hidden="true" />
              <span>Recorte da Tabela:</span>
            </span>
            <span
              data-testid="annual-active-range-badge"
              className="inline-flex items-center px-2.5 py-0.5 rounded-md text-xs font-semibold bg-[var(--accent-soft-bg)] border border-[var(--accent-soft-border)] text-[var(--text-primary)]"
            >
              {rangeConfig.label}
            </span>
            <span className="text-xs text-[var(--text-muted)]">
              {isFullYear
                ? 'Exibindo todos os 12 meses e acumulado anual.'
                : `Exibindo ${visibleMonthIndices.length} meses · coluna TOTAL reflete ${rangeConfig.periodTag}.`}
            </span>
          </div>

          <div
            role="tablist"
            aria-label="Faixa de meses do orçamento anual"
            className="flex flex-wrap items-center gap-1.5"
          >
            {ANNUAL_MONTH_RANGES.map((opt) => {
              const isActive = opt.id === monthRange;
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setMonthRange(opt.id)}
                  className={`px-2.5 sm:px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-[var(--accent-primary)] border-[var(--accent-primary)] text-[var(--accent-primary-text)] shadow-xs'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Sticky Hint Bar (always on narrow viewports, or on tablets when showing 6/12 months) */}
        <div
          className={`px-3.5 py-1.5 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] flex items-center justify-between text-[11px] font-medium text-[var(--text-secondary)] ${
            monthRange === 'all' ? 'xl:hidden' : 'md:hidden'
          }`}
        >
          <span>Coluna fixa à esquerda</span>
          <span className="text-[var(--accent-blue)] font-semibold">
            Deslize {rangeConfig.periodTag} →
          </span>
        </div>

        <div
          ref={tableScrollRef}
          className="overflow-auto max-h-[68vh] sm:max-h-[72vh]"
        >
          <table
            className={`honey-table w-full text-left border-separate border-spacing-0 [&_tbody_td]:border-b [&_tbody_td]:border-[var(--border-subtle)] ${tableMinWidthClass}`}
          >
            <thead>
              <tr className="text-xs font-semibold text-[var(--text-secondary)]">
                <th
                  className={`py-3 px-3 sm:px-4 top-0 z-30 bg-[var(--bg-header)] border-b ${stickyColumnBaseClass} ${stickyWidthClass}`}
                >
                  Categoria / Subcategoria
                </th>
                {visibleMonthIndices.map((idx) => {
                  const m = MONTH_ABBR[idx];
                  const isActiveMonth = activeAno === ano && activeMes === idx + 1;
                  return (
                    <th
                      key={m}
                      title={isActiveMonth ? `${m}/${ano} (Período ativo)` : `${m}/${ano}`}
                      className={`${monthHeaderPaddingClass} sticky top-0 z-20 bg-[var(--bg-header)] border-b border-[var(--border-subtle)] text-right font-mono-nums whitespace-nowrap`}
                    >
                      <span className="inline-flex items-center justify-end gap-1">
                        {isActiveMonth && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-[var(--accent-gold)] inline-block shrink-0"
                            aria-label="Mês ativo"
                          />
                        )}
                        <span className={isActiveMonth ? 'underline underline-offset-4' : ''}>
                          {m}
                        </span>
                      </span>
                    </th>
                  );
                })}
                <th
                  className={`py-3 ${totalColumnClass} sticky top-0 z-20 bg-[var(--bg-header)] border-b border-[var(--border-subtle)] text-right font-mono-nums whitespace-nowrap text-[var(--text-primary)]`}
                >
                  {isFullYear ? 'TOTAL ANUAL' : `TOTAL (${rangeConfig.periodTag})`}
                </th>
              </tr>
            </thead>
            <tbody className="text-xs sm:text-sm">
              {/* FONTES DE RECEITA Header */}
              <tr className="honey-pivot-row bg-[var(--pivot-income-bg)]">
                <td
                  className={`py-2.5 px-3 sm:px-4 z-10 bg-[var(--pivot-income-bg)] ${stickyColumnBaseClass} ${stickyWidthClass} font-semibold text-[var(--semantic-income)]`}
                >
                  <button
                    type="button"
                    aria-expanded={expandedReceitasSection}
                    onClick={() =>
                      setExpandedReceitasSection((prev) => !prev)
                    }
                    className="flex items-center gap-2 w-full text-left cursor-pointer"
                  >
                    {expandedReceitasSection ? (
                      <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" />
                    ) : (
                      <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
                    )}
                    <span className="truncate">FONTES DE RECEITA</span>
                  </button>
                </td>
                {visibleMonthIndices.map((idx) => {
                  const val = pivot.totalReceitasMonths[idx] || 0;
                  return (
                    <td
                      key={idx}
                      className={`py-2.5 ${monthCellPaddingClass} text-right font-mono-nums font-semibold whitespace-nowrap text-[var(--semantic-income)]`}
                    >
                      {val > 0 ? formatBRL(val) : '—'}
                    </td>
                  );
                })}
                <td
                  className={`py-2.5 ${totalColumnClass} text-right font-mono-nums font-bold whitespace-nowrap text-[var(--semantic-income)]`}
                >
                  {formatBRL(sliceReceitasTotal)}
                </td>
              </tr>

              {expandedReceitasSection &&
                pivot.receitasGroups.map((grp) => {
                  const isOpen = !!expandedGroups[grp.categoria];
                  const isSelected = selectedChartKey === `REC::${grp.categoria}`;
                  const rowStickyBg = isSelected
                    ? 'bg-[var(--card-income-bg)]'
                    : 'bg-[var(--bg-surface)] group-hover:bg-[var(--bg-surface-alt)]';
                  const grpSliceTotal = isFullYear
                    ? grp.total
                    : sumMonthsForIndices(grp.months, visibleMonthIndices);

                  return (
                    <React.Fragment key={`rec_${grp.categoria}`}>
                      <tr
                        className={`group hover:bg-[var(--bg-surface-hover)] transition-colors ${
                          isSelected ? 'honey-current-row bg-[var(--card-income-bg)]' : ''
                        }`}
                      >
                        <td
                          className={`py-2 px-3 sm:px-4 pl-4 sm:pl-6 z-10 ${rowStickyBg} ${stickyColumnBaseClass} ${stickyWidthClass} transition-colors font-medium text-[var(--text-primary)]`}
                        >
                          <div className="flex items-center gap-1.5 min-w-0">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              aria-label={`Expandir ${grp.categoria}`}
                              onClick={() => toggleGroup(grp.categoria)}
                              className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                            >
                              {isOpen ? (
                                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                              )}
                            </button>
                            <button
                              type="button"
                              title={grp.categoria}
                              onClick={() =>
                                setSelectedChartKey(`REC::${grp.categoria}`)
                              }
                              className="text-left hover:text-[var(--semantic-income)] cursor-pointer truncate"
                            >
                              {grp.categoria}
                            </button>
                          </div>
                        </td>
                        {visibleMonthIndices.map((idx) => {
                          const val = grp.months[idx] || 0;
                          return (
                            <td
                              key={idx}
                              className={`py-2 ${monthCellPaddingClass} text-right font-mono-nums whitespace-nowrap text-[var(--semantic-income)]`}
                            >
                              {val > 0 ? formatBRL(val) : '—'}
                            </td>
                          );
                        })}
                        <td
                          className={`py-2 ${totalColumnClass} text-right font-mono-nums font-semibold whitespace-nowrap text-[var(--semantic-income)]`}
                        >
                          {formatBRL(grpSliceTotal)}
                        </td>
                      </tr>

                      {isOpen &&
                        grp.subcategories.map((sub) => {
                          const subSliceTotal = isFullYear
                            ? sub.total
                            : sumMonthsForIndices(sub.months, visibleMonthIndices);
                          return (
                            <tr
                              key={`rec_sub_${grp.categoria}_${sub.subcategoria}`}
                              className="group hover:bg-[var(--bg-surface-hover)] text-xs"
                            >
                              <td
                                title={sub.subcategoria}
                                className={`py-1.5 px-3 sm:px-4 pl-8 sm:pl-12 z-10 bg-[var(--bg-surface)] group-hover:bg-[var(--bg-surface-alt)] ${stickyColumnBaseClass} ${stickyWidthClass} text-[var(--text-muted)] truncate`}
                              >
                                {sub.subcategoria}
                              </td>
                              {visibleMonthIndices.map((idx) => {
                                const val = sub.months[idx] || 0;
                                return (
                                  <td
                                    key={idx}
                                    className={`py-1.5 ${monthCellPaddingClass} text-right font-mono-nums whitespace-nowrap text-[var(--text-muted)]`}
                                  >
                                    {val > 0 ? formatBRL(val) : '—'}
                                  </td>
                                );
                              })}
                              <td
                                className={`py-1.5 ${totalColumnClass} text-right font-mono-nums whitespace-nowrap text-[var(--text-secondary)]`}
                              >
                                {subSliceTotal > 0 ? formatBRL(subSliceTotal) : '—'}
                              </td>
                            </tr>
                          );
                        })}
                    </React.Fragment>
                  );
                })}

              {/* DESPESAS Header */}
              <tr className="honey-pivot-row bg-[var(--pivot-expense-bg)]">
                <td
                  className={`py-2.5 px-3 sm:px-4 z-10 bg-[var(--pivot-expense-bg)] ${stickyColumnBaseClass} ${stickyWidthClass} font-semibold text-[var(--semantic-expense)] truncate`}
                >
                  DESPESAS (CONSOLIDADO)
                </td>
                {visibleMonthIndices.map((idx) => {
                  const val = pivot.totalDespesasMonths[idx] || 0;
                  return (
                    <td
                      key={idx}
                      className={`py-2.5 ${monthCellPaddingClass} text-right font-mono-nums font-semibold whitespace-nowrap text-[var(--semantic-expense)]`}
                    >
                      {val > 0 ? formatBRL(val) : '—'}
                    </td>
                  );
                })}
                <td
                  className={`py-2.5 ${totalColumnClass} text-right font-mono-nums font-bold whitespace-nowrap text-[var(--semantic-expense)]`}
                >
                  {formatBRL(sliceDespesasTotal)}
                </td>
              </tr>

              {pivot.despesasGroups.map((grp) => {
                const isOpen = !!expandedGroups[grp.categoria];
                const isSelected = selectedChartKey === `DESP::${grp.categoria}`;
                const rowStickyBg = isSelected
                  ? 'bg-[var(--card-gold-bg)]'
                  : 'bg-[var(--bg-surface)] group-hover:bg-[var(--bg-surface-alt)]';
                const grpSliceTotal = isFullYear
                  ? grp.total
                  : sumMonthsForIndices(grp.months, visibleMonthIndices);

                return (
                  <React.Fragment key={`desp_${grp.categoria}`}>
                    <tr
                      className={`group hover:bg-[var(--bg-surface-hover)] transition-colors ${
                        isSelected ? 'honey-current-row bg-[var(--card-gold-bg)]' : ''
                      }`}
                    >
                      <td
                        className={`py-2 px-3 sm:px-4 pl-4 sm:pl-6 z-10 ${rowStickyBg} ${stickyColumnBaseClass} ${stickyWidthClass} transition-colors font-medium text-[var(--text-primary)]`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            aria-label={`Expandir ${grp.categoria}`}
                            onClick={() => toggleGroup(grp.categoria)}
                            className="p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer shrink-0"
                          >
                            {isOpen ? (
                              <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
                            )}
                          </button>
                          <button
                            type="button"
                            title={grp.categoria}
                            onClick={() =>
                              setSelectedChartKey(`DESP::${grp.categoria}`)
                            }
                            className="text-left hover:text-[var(--semantic-invest)] cursor-pointer truncate"
                          >
                            {grp.categoria}
                          </button>
                        </div>
                      </td>
                      {visibleMonthIndices.map((idx) => {
                        const val = grp.months[idx] || 0;
                        return (
                          <td
                            key={idx}
                            className={`py-2 ${monthCellPaddingClass} text-right font-mono-nums whitespace-nowrap text-[var(--text-secondary)]`}
                          >
                            {val > 0 ? formatBRL(val) : '—'}
                          </td>
                        );
                      })}
                      <td
                        className={`py-2 ${totalColumnClass} text-right font-mono-nums font-semibold whitespace-nowrap text-[var(--semantic-expense)]`}
                      >
                        {formatBRL(grpSliceTotal)}
                      </td>
                    </tr>

                    {isOpen &&
                      grp.subcategories.map((sub) => {
                        const subSliceTotal = isFullYear
                          ? sub.total
                          : sumMonthsForIndices(sub.months, visibleMonthIndices);
                        return (
                          <tr
                            key={`desp_sub_${grp.categoria}_${sub.subcategoria}`}
                            className="group hover:bg-[var(--bg-surface-hover)] text-xs"
                          >
                            <td
                              title={sub.subcategoria}
                              className={`py-1.5 px-3 sm:px-4 pl-8 sm:pl-12 z-10 bg-[var(--bg-surface)] group-hover:bg-[var(--bg-surface-alt)] ${stickyColumnBaseClass} ${stickyWidthClass} text-[var(--text-muted)] truncate`}
                            >
                              {sub.subcategoria}
                            </td>
                            {visibleMonthIndices.map((idx) => {
                              const val = sub.months[idx] || 0;
                              return (
                                <td
                                  key={idx}
                                  className={`py-1.5 ${monthCellPaddingClass} text-right font-mono-nums whitespace-nowrap text-[var(--text-muted)]`}
                                >
                                  {val > 0 ? formatBRL(val) : '—'}
                                </td>
                              );
                            })}
                            <td
                              className={`py-1.5 ${totalColumnClass} text-right font-mono-nums whitespace-nowrap text-[var(--text-secondary)]`}
                            >
                              {subSliceTotal > 0 ? formatBRL(subSliceTotal) : '—'}
                            </td>
                          </tr>
                        );
                      })}
                  </React.Fragment>
                );
              })}

              {/* SALDO MENSAL / ANUAL Row */}
              <tr className="honey-pivot-row bg-[var(--bg-header)] [&>td]:border-t-2 [&>td]:border-[var(--border-strong)]">
                <td
                  className={`py-3 px-3 sm:px-4 z-10 bg-[var(--bg-header)] ${stickyColumnBaseClass} ${stickyWidthClass} font-display font-bold text-[var(--text-primary)] whitespace-nowrap`}
                >
                  SALDO MENSAL / ANUAL
                </td>
                {visibleMonthIndices.map((idx) => {
                  const val = pivot.saldoMonths[idx] || 0;
                  return (
                    <td
                      key={idx}
                      className={`py-3 ${monthCellPaddingClass} text-right font-mono-nums font-bold whitespace-nowrap ${
                        val > 0
                          ? 'text-[var(--semantic-income)]'
                          : val < 0
                            ? 'text-[var(--semantic-expense)]'
                            : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {val !== 0 ? formatBRL(val, true) : '—'}
                    </td>
                  );
                })}
                <td
                  className={`py-3 ${totalColumnClass} text-right font-mono-nums font-bold whitespace-nowrap ${
                    sliceSaldoTotal >= 0
                      ? 'text-[var(--semantic-income)]'
                      : 'text-[var(--semantic-expense)]'
                  }`}
                >
                  {formatBRL(sliceSaldoTotal, true)}
                </td>
              </tr>

              {/* PATRIMÔNIO INVESTIDO (BANCOS) Row */}
              <tr
                data-testid="annual-investments-row"
                className={`honey-pivot-row transition-colors ${
                  selectedChartKey === 'PATRIMONIO_INVESTIDO'
                    ? 'bg-[var(--card-blue-bg)]'
                    : 'bg-[var(--bg-surface-alt)]'
                }`}
              >
                <td
                  className={`py-3 px-3 sm:px-4 z-10 ${stickyColumnBaseClass} ${stickyWidthClass} font-display font-bold text-[var(--accent-blue)] whitespace-nowrap ${
                    selectedChartKey === 'PATRIMONIO_INVESTIDO'
                      ? 'bg-[var(--card-blue-bg)]'
                      : 'bg-[var(--bg-surface-alt)]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedChartKey('PATRIMONIO_INVESTIDO')}
                    className="text-left hover:underline cursor-pointer truncate max-w-full"
                    title="PATRIMÔNIO INVESTIDO (BANCOS)"
                  >
                    PATRIMÔNIO INVESTIDO (BANCOS)
                  </button>
                </td>
                {visibleMonthIndices.map((idx) => {
                  const val = bankInvestments.months[idx];
                  return (
                    <td
                      key={idx}
                      className={`py-3 ${monthCellPaddingClass} text-right font-mono-nums font-semibold whitespace-nowrap ${
                        val !== null
                          ? 'text-[var(--accent-blue)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {val !== null ? formatBRL(val) : '—'}
                    </td>
                  );
                })}
                <td
                  title={
                    isFullYear
                      ? 'Posição mais recente no ano'
                      : `Posição mais recente em ${rangeConfig.periodTag}`
                  }
                  className={`py-3 ${totalColumnClass} text-right font-mono-nums font-bold whitespace-nowrap text-[var(--accent-blue)]`}
                >
                  {sliceBankInvestmentLatest !== null
                    ? formatBRL(sliceBankInvestmentLatest)
                    : '—'}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
