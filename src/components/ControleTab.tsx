import React, { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Calendar, Check, Globe, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type {
  CategoryConfig,
  PeriodSnapshot,
  Transaction,
  TransactionType,
} from '../types/finance';
import {
  collectAllPeriodTransactions,
  DEFAULT_DATE_SORT_DIRECTION,
  filterTransactions,
  type DateSortDirection,
} from '../utils/calculations';
import {
  formatBRL,
  formatPeriodLabel,
  getTodayBRDate,
  maskBRDateInput,
  MONTH_ABBR,
  parseBRDate,
} from '../utils/format';
import { CurrencyInput } from './CurrencyInput';

interface ControleTabProps {
  ano: number;
  mes: number;
  transactions: Transaction[];
  periods: Record<string, PeriodSnapshot>;
  categories: CategoryConfig[];
  titulares: string[];
  formasPagamento: string[];
  onAddTransaction: (tx: Omit<Transaction, 'id'>) => void;
  onUpdateTransaction: (id: string, tx: Omit<Transaction, 'id'>) => void;
  onDeleteTransaction: (id: string) => void;
  onOpenModal: () => void;
}

export const ControleTab: React.FC<ControleTabProps> = ({
  ano,
  mes,
  transactions,
  periods,
  categories,
  titulares,
  formasPagamento,
  onAddTransaction,
  onUpdateTransaction,
  onDeleteTransaction,
  onOpenModal,
}) => {
  // Filters & Date Ordering (padrão: 'desc' = mais recente primeiro; alterne para 'asc' para crescente)
  const [search, setSearch] = useState('');
  const [searchScope, setSearchScope] = useState<'active' | 'all'>('active');
  const [sortDirection, setSortDirection] = useState<DateSortDirection>(
    DEFAULT_DATE_SORT_DIRECTION,
  );
  const [filterTipo, setFilterTipo] = useState<'TODOS' | TransactionType>('TODOS');
  const [filterCategoria, setFilterCategoria] = useState('TODAS');
  const [filterForma, setFilterForma] = useState('TODAS');
  const [filterTitular, setFilterTitular] = useState('Todos');

  // Quick-add state (shared between desktop inline row and mobile quick-add card)
  const defaultDespesaCat =
    categories.find((c) => c.tipo === 'DESPESA') || categories[0];

  const [newData, setNewData] = useState(() => getTodayBRDate());
  const lastAutoDateRef = React.useRef(newData);
  const [newTipo, setNewTipo] = useState<TransactionType>('DESPESA');
  const [newCat, setNewCat] = useState(defaultDespesaCat?.nome || 'ALIMENTAÇÃO');
  const [newDesc, setNewDesc] = useState(
    defaultDespesaCat?.subcategorias[0] || 'Supermercado',
  );
  const [newValor, setNewValor] = useState(0);
  const [newObs, setNewObs] = useState('');
  const [newForma, setNewForma] = useState(formasPagamento[0] || 'PIXD');
  const [newTitular, setNewTitular] = useState(titulares[0] || 'ezequiel');
  const [quickError, setQuickError] = useState('');
  const [showMobileQuickAdd, setShowMobileQuickAdd] = useState(false);

  // Inline edit state
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Omit<Transaction, 'id'> | null>(null);

  React.useEffect(() => {
    const syncIfNewDay = () => {
      if (typeof document !== 'undefined' && document.hidden) return;
      const today = getTodayBRDate();
      setNewData((prev) => {
        if (prev === lastAutoDateRef.current) {
          lastAutoDateRef.current = today;
          return today;
        }
        return prev;
      });
    };
    window.addEventListener('focus', syncIfNewDay);
    document.addEventListener('visibilitychange', syncIfNewDay);
    return () => {
      window.removeEventListener('focus', syncIfNewDay);
      document.removeEventListener('visibilitychange', syncIfNewDay);
    };
  }, []);

  const getCatsForType = (tipo: TransactionType) =>
    categories.filter((c) => c.tipo === tipo);

  const getSubsForCat = (tipo: TransactionType, catName: string) => {
    const found = categories.find(
      (c) => c.tipo === tipo && c.nome === catName,
    );
    return found?.subcategorias || ['Outros'];
  };

  const quickCats = getCatsForType(newTipo);
  const quickSubs = getSubsForCat(newTipo, newCat);

  const handleQuickTipoChange = (tipo: TransactionType) => {
    setNewTipo(tipo);
    const matching = getCatsForType(tipo);
    if (matching.length > 0) {
      setNewCat(matching[0].nome);
      setNewDesc(matching[0].subcategorias[0] || 'Outros');
    }
  };

  const handleQuickCatChange = (catName: string) => {
    setNewCat(catName);
    const subs = getSubsForCat(newTipo, catName);
    setNewDesc(subs[0] || 'Outros');
  };

  const handleQuickSave = () => {
    setQuickError('');
    const parsed = parseBRDate(newData);
    if (!parsed.isValid) {
      setQuickError('Data inválida. Use DD/MM/AAAA.');
      return;
    }
    if (newValor <= 0) {
      setQuickError('Informe um valor maior que R$ 0,00.');
      return;
    }

    onAddTransaction({
      data: newData,
      mes: parsed.mes,
      ano: parsed.ano,
      tipo: newTipo,
      categoria: newCat,
      descricao: newDesc,
      valor: newValor,
      obs: newObs.trim(),
      formaPagamento: newForma,
      titular: newTitular,
    });

    const today = getTodayBRDate();
    lastAutoDateRef.current = today;
    setNewData(today);
    setNewValor(0);
    setNewObs('');
    setShowMobileQuickAdd(false);
  };

  const handleQuickKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      handleQuickSave();
    }
  };

  const startEditing = (tx: Transaction) => {
    setEditingId(tx.id);
    setEditDraft({
      data: tx.data,
      mes: tx.mes,
      ano: tx.ano,
      tipo: tx.tipo,
      categoria: tx.categoria,
      descricao: tx.descricao,
      valor: tx.valor,
      obs: tx.obs,
      formaPagamento: tx.formaPagamento,
      titular: tx.titular,
      ...(tx.cartaoId ? { cartaoId: tx.cartaoId } : {}),
      ...(tx.cartaoNome ? { cartaoNome: tx.cartaoNome } : {}),
      ...(tx.parcelaAtual ? { parcelaAtual: tx.parcelaAtual } : {}),
      ...(tx.totalParcelas ? { totalParcelas: tx.totalParcelas } : {}),
      ...(tx.parcelamentoGrupoId
        ? { parcelamentoGrupoId: tx.parcelamentoGrupoId }
        : {}),
    });
  };

  const saveEditing = () => {
    if (!editingId || !editDraft) return;
    const parsed = parseBRDate(editDraft.data);
    if (!parsed.isValid || editDraft.valor <= 0) return;

    onUpdateTransaction(editingId, {
      ...editDraft,
      mes: parsed.mes,
      ano: parsed.ano,
    });
    setEditingId(null);
    setEditDraft(null);
  };

  const hasSearchText = search.trim().length > 0;
  const isSearchingAllPeriods = searchScope === 'all' || hasSearchText;

  const allPeriodTransactions = useMemo(
    () => collectAllPeriodTransactions(periods),
    [periods],
  );

  const sourceTransactions = isSearchingAllPeriods
    ? allPeriodTransactions
    : transactions;

  const filteredTransactions = useMemo(
    () =>
      filterTransactions(sourceTransactions, {
        search,
        tipo: filterTipo,
        categoria: filterCategoria,
        formaPagamento: filterForma,
        titular: filterTitular,
        sortDirection,
      }),
    [
      sourceTransactions,
      search,
      filterTipo,
      filterCategoria,
      filterForma,
      filterTitular,
      sortDirection,
    ],
  );

  const totals = useMemo(() => {
    let receitas = 0;
    let despesas = 0;
    for (const tx of filteredTransactions) {
      if (tx.tipo === 'RECEITA') receitas += tx.valor;
      else despesas += tx.valor;
    }
    return { receitas, despesas, saldo: receitas - despesas };
  }, [filteredTransactions]);

  const uniqueCategoryNames = useMemo(
    () => Array.from(new Set(categories.map((c) => c.nome))),
    [categories],
  );

  return (
    <section aria-label="Controle de Lançamentos Diários" className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="font-display text-xl sm:text-2xl font-bold text-[var(--text-primary)]">
            {isSearchingAllPeriods
              ? 'Controle — Todos os Períodos'
              : `Controle — ${formatPeriodLabel(ano, mes)}`}
          </h1>
          <p className="text-sm text-[var(--text-muted)] mt-0.5">
            {isSearchingAllPeriods
              ? 'Buscando em todos os períodos salvos · Resultados combinados de todos os meses e anos'
              : 'Planilha de lançamentos diários · Pressione Enter para salvar rapidamente na linha'}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={() =>
              setShowMobileQuickAdd((v) => {
                const next = !v;
                if (next) {
                  const today = getTodayBRDate();
                  if (newData === lastAutoDateRef.current) {
                    lastAutoDateRef.current = today;
                    setNewData(today);
                  }
                }
                return next;
              })
            }
            className="md:hidden w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border-[1.5px] border-[var(--card-gold-border)] bg-[var(--card-gold-bg)] text-[var(--text-primary)] text-sm font-semibold transition-colors cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[var(--accent-gold)]" aria-hidden="true" />
            <span>{showMobileQuickAdd ? 'Fechar Lançamento Rápido' : 'Lançamento Rápido'}</span>
          </button>

          <button
            type="button"
            onClick={onOpenModal}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border-[1.5px] border-[var(--card-gold-border)] bg-[var(--card-gold-bg)] hover:opacity-90 text-[var(--text-primary)] text-sm font-semibold transition-opacity cursor-pointer"
          >
            <Plus className="w-4 h-4 text-[var(--accent-gold)]" aria-hidden="true" />
            <span>Lançamento em Janela</span>
          </button>
        </div>
      </div>

      {/* Filter Toolbar (Search + Scope Toggle + Combined Filters) */}
      <div className="space-y-3 rounded-xl border-[1.5px] border-[var(--card-blue-border)] bg-[var(--bg-surface)] [box-shadow:var(--card-shadow)] p-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <label htmlFor="controle-search" className="sr-only">
              Buscar por descrição, observação, categoria, cartão ou período
            </label>
            <Search
              className="w-4 h-4 text-[var(--accent-blue)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              id="controle-search"
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar descrição, loja, cartão ou obs em todos os períodos..."
              className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-lg pl-9 pr-9 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] focus:outline-none focus:border-[var(--accent-underline)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Limpar busca"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <button
            type="button"
            data-testid="controle-sort-toggle"
            aria-label={
              sortDirection === 'desc'
                ? 'Ordenação: mais recentes primeiro. Clique para mais antigas.'
                : 'Ordenação: mais antigas primeiro. Clique para mais recentes.'
            }
            onClick={() =>
              setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))
            }
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border-[1.5px] border-[var(--border-strong)] bg-[var(--bg-input)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)] text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {sortDirection === 'desc' ? (
              <ArrowDown className="w-4 h-4 shrink-0 text-[var(--accent-blue)]" aria-hidden="true" />
            ) : (
              <ArrowUp className="w-4 h-4 shrink-0 text-[var(--accent-blue)]" aria-hidden="true" />
            )}
            <span>
              {sortDirection === 'desc' ? 'Data: Mais recentes' : 'Data: Mais antigas'}
            </span>
          </button>

          <button
            type="button"
            data-testid="controle-scope-toggle"
            aria-pressed={isSearchingAllPeriods}
            onClick={() => {
              if (searchScope === 'all') {
                setSearchScope('active');
              } else {
                setSearchScope('all');
              }
            }}
            className={`inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-lg border-[1.5px] text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              isSearchingAllPeriods
                ? 'border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] text-[var(--accent-blue)]'
                : 'border-[var(--border-strong)] bg-[var(--bg-input)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]'
            }`}
          >
            {isSearchingAllPeriods ? (
              <Globe className="w-4 h-4 shrink-0" aria-hidden="true" />
            ) : (
              <Calendar className="w-4 h-4 shrink-0" aria-hidden="true" />
            )}
            <span>
              {isSearchingAllPeriods
                ? 'Escopo: Todos os Períodos'
                : 'Escopo: Mês Atual'}
            </span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="filter-tipo" className="sr-only">
              Filtrar por tipo
            </label>
            <select
              id="filter-tipo"
              value={filterTipo}
              onChange={(e) => setFilterTipo(e.target.value as 'TODOS' | TransactionType)}
              className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
            >
              <option value="TODOS">Tipo: Todos</option>
              <option value="RECEITA">Tipo: RECEITA</option>
              <option value="DESPESA">Tipo: DESPESA</option>
            </select>
          </div>

          <div>
            <label htmlFor="filter-categoria" className="sr-only">
              Filtrar por categoria
            </label>
            <select
              id="filter-categoria"
              value={filterCategoria}
              onChange={(e) => setFilterCategoria(e.target.value)}
              className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
            >
              <option value="TODAS">Categoria: Todas</option>
              {uniqueCategoryNames.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-forma" className="sr-only">
              Filtrar por forma de pagamento
            </label>
            <select
              id="filter-forma"
              value={filterForma}
              onChange={(e) => setFilterForma(e.target.value)}
              className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
            >
              <option value="TODAS">Pago / Forma: Todas</option>
              {formasPagamento.map((fp) => (
                <option key={fp} value={fp}>
                  {fp}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="filter-titular" className="sr-only">
              Filtrar por titular
            </label>
            <select
              id="filter-titular"
              value={filterTitular}
              onChange={(e) => setFilterTitular(e.target.value)}
              className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-lg px-3 py-2 text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
            >
              <option value="Todos">Titular: Todos</option>
              {titulares.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {isSearchingAllPeriods && (
        <div
          data-testid="controle-all-periods-banner"
          className="rounded-xl border-[1.5px] border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm"
        >
          <div className="flex items-center gap-2 text-[var(--text-primary)]">
            <Globe className="w-4 h-4 text-[var(--accent-blue)] shrink-0" aria-hidden="true" />
            <span>
              <strong>Buscando em todos os períodos</strong> · {filteredTransactions.length} lançamento(s) encontrado(s)
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setSearchScope('active');
            }}
            className="text-xs font-semibold text-[var(--accent-blue)] hover:underline cursor-pointer"
          >
            Voltar ao Mês Atual ({formatPeriodLabel(ano, mes)})
          </button>
        </div>
      )}

      {quickError && (
        <div
          role="alert"
          className="px-4 py-2.5 rounded-lg border border-[var(--semantic-expense)]/40 bg-[var(--semantic-expense-bg)] text-[var(--semantic-expense)] text-sm"
        >
          {quickError}
        </div>
      )}

      {/* MOBILE QUICK-ADD CARD (< 768px) */}
      {showMobileQuickAdd && (
        <div className="md:hidden rounded-xl border-[1.5px] border-[var(--card-gold-border)] bg-[var(--bg-surface)] [box-shadow:var(--card-shadow)] p-4 space-y-3">
          <h2 className="font-display text-sm font-semibold text-[var(--text-primary)]">
            Novo Lançamento Rápido
          </h2>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="m-new-data" className="block text-xs text-[var(--text-muted)] mb-1">
                Data
              </label>
              <input
                id="m-new-data"
                type="text"
                value={newData}
                onChange={(e) => setNewData(maskBRDateInput(e.target.value))}
                className="w-full font-mono-nums bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-md px-2.5 py-2 text-sm text-[var(--text-primary)]"
              />
            </div>
            <div>
              <label htmlFor="m-new-tipo" className="block text-xs text-[var(--text-muted)] mb-1">
                Tipo
              </label>
              <select
                id="m-new-tipo"
                value={newTipo}
                onChange={(e) =>
                  handleQuickTipoChange(e.target.value as TransactionType)
                }
                className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-md px-2.5 py-2 text-sm font-semibold text-[var(--text-primary)]"
              >
                <option value="DESPESA">DESPESA</option>
                <option value="RECEITA">RECEITA</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label htmlFor="m-new-cat" className="block text-xs text-[var(--text-muted)] mb-1">
                Categoria
              </label>
              <select
                id="m-new-cat"
                value={newCat}
                onChange={(e) => handleQuickCatChange(e.target.value)}
                className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-md px-2.5 py-2 text-sm text-[var(--text-primary)]"
              >
                {quickCats.map((c) => (
                  <option key={c.id} value={c.nome}>
                    {c.nome}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="m-new-desc" className="block text-xs text-[var(--text-muted)] mb-1">
                Descrição
              </label>
              <select
                id="m-new-desc"
                value={quickSubs.includes(newDesc) ? newDesc : quickSubs[0]}
                onChange={(e) => setNewDesc(e.target.value)}
                className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-md px-2.5 py-2 text-sm text-[var(--text-primary)]"
              >
                {quickSubs.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="col-span-1">
              <label htmlFor="m-new-valor" className="block text-xs text-[var(--text-muted)] mb-1">
                Valor
              </label>
              <CurrencyInput
                id="m-new-valor"
                value={newValor}
                onChange={setNewValor}
                onEnter={handleQuickSave}
                className="w-full py-2"
              />
            </div>
            <div>
              <label htmlFor="m-new-forma" className="block text-xs text-[var(--text-muted)] mb-1">
                Pago
              </label>
              <select
                id="m-new-forma"
                value={newForma}
                onChange={(e) => setNewForma(e.target.value)}
                className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-md px-2 py-2 text-sm text-[var(--text-primary)]"
              >
                {formasPagamento.map((fp) => (
                  <option key={fp} value={fp}>
                    {fp}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="m-new-titular" className="block text-xs text-[var(--text-muted)] mb-1">
                Titular
              </label>
              <select
                id="m-new-titular"
                value={newTitular}
                onChange={(e) => setNewTitular(e.target.value)}
                className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-md px-2 py-2 text-sm text-[var(--text-primary)]"
              >
                {titulares.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="m-new-obs" className="block text-xs text-[var(--text-muted)] mb-1">
              Observação
            </label>
            <input
              id="m-new-obs"
              type="text"
              value={newObs}
              onChange={(e) => setNewObs(e.target.value)}
              placeholder="Detalhe ou loja..."
              className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-md px-2.5 py-2 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)]"
            />
          </div>

          <button
            type="button"
            onClick={handleQuickSave}
            className="w-full py-2.5 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-text)] text-sm font-semibold cursor-pointer"
          >
            Salvar Lançamento
          </button>
        </div>
      )}

      {/* MOBILE CARD LIST (< 768px) */}
      <div className="md:hidden space-y-3" data-testid="controle-mobile-cards">
        {filteredTransactions.length === 0 ? (
          <div className="rounded-xl border-[1.5px] border-[var(--border-subtle)] bg-[var(--bg-surface)] [box-shadow:var(--card-shadow)] p-8 text-center text-sm text-[var(--text-muted)]">
            Nenhum lançamento encontrado para os filtros atuais.
          </div>
        ) : (
          filteredTransactions.map((tx) => {
            const isEditing = editingId === tx.id && editDraft !== null;
            if (isEditing && editDraft) {
              const editCats = getCatsForType(editDraft.tipo);
              const editSubs = getSubsForCat(editDraft.tipo, editDraft.categoria);
              return (
                <div
                  key={tx.id}
                  className="rounded-xl border-[1.5px] border-[var(--accent-underline)] bg-[var(--bg-surface)] [box-shadow:var(--card-shadow)] p-4 space-y-3"
                >
                  <div className="grid grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      aria-label="Editar data"
                      value={editDraft.data}
                      onChange={(e) =>
                        setEditDraft({
                          ...editDraft,
                          data: maskBRDateInput(e.target.value),
                        })
                      }
                      className="font-mono-nums bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-2 text-sm text-[var(--text-primary)]"
                    />
                    <select
                      aria-label="Editar tipo"
                      value={editDraft.tipo}
                      onChange={(e) => {
                        const nextTipo = e.target.value as TransactionType;
                        const matching = getCatsForType(nextTipo);
                        const firstCat = matching[0];
                        setEditDraft({
                          ...editDraft,
                          tipo: nextTipo,
                          categoria: firstCat?.nome || editDraft.categoria,
                          descricao: firstCat?.subcategorias[0] || 'Outros',
                        });
                      }}
                      className="bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-2 text-sm text-[var(--text-primary)]"
                    >
                      <option value="DESPESA">DESPESA</option>
                      <option value="RECEITA">RECEITA</option>
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <select
                      aria-label="Editar categoria"
                      value={editDraft.categoria}
                      onChange={(e) => {
                        const nextCat = e.target.value;
                        const subs = getSubsForCat(editDraft.tipo, nextCat);
                        setEditDraft({
                          ...editDraft,
                          categoria: nextCat,
                          descricao: subs[0] || 'Outros',
                        });
                      }}
                      className="bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-2 text-sm text-[var(--text-primary)]"
                    >
                      {editCats.map((c) => (
                        <option key={c.id} value={c.nome}>
                          {c.nome}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Editar descrição"
                      value={
                        editSubs.includes(editDraft.descricao)
                          ? editDraft.descricao
                          : editSubs[0]
                      }
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, descricao: e.target.value })
                      }
                      className="bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-2 text-sm text-[var(--text-primary)]"
                    >
                      {editSubs.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <CurrencyInput
                      ariaLabel="Editar valor"
                      value={editDraft.valor}
                      onChange={(v) => setEditDraft({ ...editDraft, valor: v })}
                      onEnter={saveEditing}
                      className="w-full py-2"
                    />
                    <select
                      aria-label="Editar forma de pagamento"
                      value={editDraft.formaPagamento}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, formaPagamento: e.target.value })
                      }
                      className="bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2 py-2 text-sm text-[var(--text-primary)]"
                    >
                      {formasPagamento.map((fp) => (
                        <option key={fp} value={fp}>
                          {fp}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Editar titular"
                      value={editDraft.titular}
                      onChange={(e) =>
                        setEditDraft({ ...editDraft, titular: e.target.value })
                      }
                      className="bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2 py-2 text-sm text-[var(--text-primary)]"
                    >
                      {titulares.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>

                  <input
                    type="text"
                    aria-label="Editar observação"
                    value={editDraft.obs}
                    onChange={(e) =>
                      setEditDraft({ ...editDraft, obs: e.target.value })
                    }
                    className="w-full bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-2 text-sm text-[var(--text-primary)]"
                  />

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingId(null);
                        setEditDraft(null);
                      }}
                      className="py-2 rounded-lg border border-[var(--border-subtle)] text-sm font-medium text-[var(--text-secondary)] cursor-pointer"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      onClick={saveEditing}
                      className="py-2 rounded-lg bg-[var(--accent-primary)] text-[var(--accent-primary-text)] text-sm font-semibold cursor-pointer"
                    >
                      Salvar
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <article
                key={tx.id}
                className={`rounded-xl border-[1.5px] [box-shadow:var(--card-shadow)] p-4 space-y-2.5 ${
                  tx.tipo === 'RECEITA'
                    ? 'border-[var(--card-income-border)] bg-[var(--card-income-bg)]'
                    : 'border-[var(--border-subtle)] bg-[var(--bg-surface)]'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)] font-mono-nums">
                      <span>{tx.data}</span>
                      {isSearchingAllPeriods && (
                        <span
                          data-testid="tx-period-badge"
                          className="px-1.5 py-0.5 rounded border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] text-[var(--accent-blue)] text-[10px] font-semibold"
                        >
                          {MONTH_ABBR[tx.mes - 1] || String(tx.mes).padStart(2, '0')}/{tx.ano}
                        </span>
                      )}
                      <span aria-hidden="true">·</span>
                      <span
                        className={`font-semibold ${
                          tx.tipo === 'RECEITA'
                            ? 'text-[var(--semantic-income)]'
                            : 'text-[var(--semantic-expense)]'
                        }`}
                      >
                        {tx.tipo === 'RECEITA' ? '+ RECEITA' : '- DESPESA'}
                      </span>
                    </div>
                    <h3 className="mt-1 font-display text-sm font-semibold text-[var(--text-primary)]">
                      {tx.categoria} · {tx.descricao}
                    </h3>
                  </div>

                  <span
                    className={`font-mono-nums text-base font-bold shrink-0 whitespace-nowrap ${
                      tx.tipo === 'RECEITA'
                        ? 'text-[var(--semantic-income)]'
                        : 'text-[var(--semantic-expense)]'
                    }`}
                  >
                    {formatBRL(tx.valor)}
                  </span>
                </div>

                {tx.obs && (
                  <p className="text-xs text-[var(--text-secondary)]">
                    {tx.obs}
                  </p>
                )}

                <div className="pt-2 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--text-muted)] font-mono-nums">
                    <span>
                      {tx.formaPagamento}
                      {tx.cartaoNome ? ` · ${tx.cartaoNome}` : ''}
                    </span>
                    {tx.parcelaAtual && tx.totalParcelas && (
                      <span className="px-1.5 py-0.5 rounded border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] text-[var(--accent-blue)] text-[11px] font-semibold">
                        {tx.parcelaAtual}/{tx.totalParcelas}
                      </span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-sans">{tx.titular}</span>
                  </div>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => startEditing(tx)}
                      aria-label={`Editar ${tx.descricao} de ${tx.data}`}
                      className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteTransaction(tx.id)}
                      aria-label={`Excluir ${tx.descricao} de ${tx.data}`}
                      className="p-2 rounded-lg text-[var(--text-muted)] hover:text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-bg)] cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })
        )}

        {/* Mobile Totals Summary Bar */}
        <div className="rounded-xl border-[1.5px] border-[var(--card-gold-border)] bg-[var(--card-gold-bg)] [box-shadow:var(--card-shadow)] p-4 space-y-2 text-xs font-mono-nums">
          <div className="flex items-center justify-between text-[var(--text-muted)]">
            <span>Lançamentos filtrados</span>
            <strong className="text-[var(--text-primary)]">{filteredTransactions.length}</strong>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-muted)]">Receitas</span>
            <strong className="text-[var(--semantic-income)] whitespace-nowrap">{formatBRL(totals.receitas)}</strong>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-muted)]">Despesas</span>
            <strong className="text-[var(--semantic-expense)] whitespace-nowrap">{formatBRL(totals.despesas)}</strong>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)]">
            <span className="text-[var(--text-secondary)] font-semibold">Saldo</span>
            <strong
              className={`whitespace-nowrap ${
                totals.saldo >= 0
                  ? 'text-[var(--semantic-income)]'
                  : 'text-[var(--semantic-expense)]'
              }`}
            >
              {formatBRL(totals.saldo, true)}
            </strong>
          </div>
        </div>
      </div>

      {/* DESKTOP SPREADSHEET TABLE (>= 768px) */}
      <div className="hidden md:block rounded-xl border-[1.5px] border-[var(--border-subtle)] bg-[var(--bg-surface)] [box-shadow:var(--card-shadow)]">
        <div className="overflow-auto max-h-[68vh] rounded-t-[10px]">
          <table className="honey-table w-full text-left border-collapse min-w-[1060px]">
            <thead>
              <tr className="text-xs font-semibold text-[var(--text-secondary)]">
                <th className="py-3 px-3 w-40 sticky top-0 z-20 bg-[var(--bg-header)] border-b border-[var(--border-subtle)]">
                  <button
                    type="button"
                    data-testid="controle-date-header-sort"
                    onClick={() =>
                      setSortDirection((prev) => (prev === 'desc' ? 'asc' : 'desc'))
                    }
                    className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] cursor-pointer"
                    title="Alternar ordenação por data"
                  >
                    <span>Data</span>
                    {sortDirection === 'desc' ? (
                      <ArrowDown className="w-3.5 h-3.5 text-[var(--accent-blue)]" aria-hidden="true" />
                    ) : (
                      <ArrowUp className="w-3.5 h-3.5 text-[var(--accent-blue)]" aria-hidden="true" />
                    )}
                  </button>
                </th>
                <th className="py-3 px-3 w-28 sticky top-0 z-20 bg-[var(--bg-header)] border-b border-[var(--border-subtle)]">Tipo</th>
                <th className="py-3 px-3 w-40 sticky top-0 z-20 bg-[var(--bg-header)] border-b border-[var(--border-subtle)]">Categoria</th>
                <th className="py-3 px-3 w-44 sticky top-0 z-20 bg-[var(--bg-header)] border-b border-[var(--border-subtle)]">Descrição</th>
                <th className="py-3 px-3 w-36 sticky top-0 z-20 bg-[var(--bg-header)] border-b border-[var(--border-subtle)] text-right">Valor (R$)</th>
                <th className="py-3 px-3 sticky top-0 z-20 bg-[var(--bg-header)] border-b border-[var(--border-subtle)]">Obs</th>
                <th className="py-3 px-3 w-32 sticky top-0 z-20 bg-[var(--bg-header)] border-b border-[var(--border-subtle)]">Pago / Forma</th>
                <th className="py-3 px-3 w-28 sticky top-0 z-20 bg-[var(--bg-header)] border-b border-[var(--border-subtle)]">Titular</th>
                <th className="py-3 px-3 w-24 sticky top-0 z-20 bg-[var(--bg-header)] border-b border-[var(--border-subtle)] text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)] text-sm">
              {/* Quick-Entry Spreadsheet Row */}
              <tr className="bg-[var(--bg-surface-alt)]">
                <td className="p-2">
                  <input
                    type="text"
                    aria-label="Nova data do lançamento"
                    value={newData}
                    onChange={(e) => setNewData(maskBRDateInput(e.target.value))}
                    onKeyDown={handleQuickKeyDown}
                    placeholder="DD/MM/AAAA"
                    className="w-full font-mono-nums bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-md px-2 py-1.5 text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] focus:outline-none focus:border-[var(--accent-underline)]"
                  />
                </td>
                <td className="p-2">
                  <select
                    aria-label="Novo tipo do lançamento"
                    value={newTipo}
                    onChange={(e) =>
                      handleQuickTipoChange(e.target.value as TransactionType)
                    }
                    className={`w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-md px-2 py-1.5 text-xs font-semibold focus:outline-none focus:border-[var(--accent-underline)] ${
                      newTipo === 'RECEITA'
                        ? 'text-[var(--semantic-income)]'
                        : 'text-[var(--semantic-expense)]'
                    }`}
                  >
                    <option value="DESPESA">DESPESA</option>
                    <option value="RECEITA">RECEITA</option>
                  </select>
                </td>
                <td className="p-2">
                  <select
                    aria-label="Nova categoria do lançamento"
                    value={newCat}
                    onChange={(e) => handleQuickCatChange(e.target.value)}
                    className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-md px-2 py-1.5 text-xs sm:text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
                  >
                    {quickCats.map((c) => (
                      <option key={c.id} value={c.nome}>
                        {c.nome}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-2">
                  <select
                    aria-label="Nova descrição do lançamento"
                    value={quickSubs.includes(newDesc) ? newDesc : quickSubs[0]}
                    onChange={(e) => setNewDesc(e.target.value)}
                    className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-md px-2 py-1.5 text-xs sm:text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
                  >
                    {quickSubs.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-2">
                  <CurrencyInput
                    ariaLabel="Novo valor do lançamento"
                    value={newValor}
                    onChange={setNewValor}
                    onEnter={handleQuickSave}
                    className="w-full text-right"
                  />
                </td>
                <td className="p-2">
                  <input
                    type="text"
                    aria-label="Nova observação do lançamento"
                    value={newObs}
                    onChange={(e) => setNewObs(e.target.value)}
                    onKeyDown={handleQuickKeyDown}
                    placeholder="Observação rápida..."
                    className="w-full bg-[var(--bg-input)] border-[1.5px] border-[var(--border-strong)] rounded-md px-2.5 py-1.5 text-xs sm:text-sm text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] focus:outline-none focus:border-[var(--accent-underline)]"
                  />
                </td>
                <td className="p-2">
                  <select
                    aria-label="Nova forma de pagamento"
                    value={newForma}
                    onChange={(e) => setNewForma(e.target.value)}
                    className="w-full bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2 py-1.5 text-xs sm:text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  >
                    {formasPagamento.map((fp) => (
                      <option key={fp} value={fp}>
                        {fp}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-2">
                  <select
                    aria-label="Novo titular do lançamento"
                    value={newTitular}
                    onChange={(e) => setNewTitular(e.target.value)}
                    className="w-full bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2 py-1.5 text-xs sm:text-sm text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-primary)]"
                  >
                    {titulares.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="p-2 text-right">
                  <button
                    type="button"
                    onClick={handleQuickSave}
                    aria-label="Adicionar lançamento rápido"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-text)] text-xs font-semibold transition-colors cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Salvar</span>
                  </button>
                </td>
              </tr>

              {/* Existing Rows */}
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-12 text-center text-[var(--text-muted)]">
                    Nenhum lançamento encontrado para os filtros atuais.
                  </td>
                </tr>
              ) : (
                filteredTransactions.map((tx) => {
                  const isEditing = editingId === tx.id && editDraft !== null;
                  if (isEditing && editDraft) {
                    const editCats = getCatsForType(editDraft.tipo);
                    const editSubs = getSubsForCat(
                      editDraft.tipo,
                      editDraft.categoria,
                    );

                    return (
                      <tr key={tx.id} className="bg-[var(--accent-soft-bg)]">
                        <td className="p-2">
                          <input
                            type="text"
                            aria-label="Editar data"
                            value={editDraft.data}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                data: maskBRDateInput(e.target.value),
                              })
                            }
                            onKeyDown={(e) => e.key === 'Enter' && saveEditing()}
                            className="w-full font-mono-nums bg-[var(--bg-input)] border border-[var(--accent-primary)] rounded-md px-2 py-1.5 text-xs text-[var(--text-primary)]"
                          />
                        </td>
                        <td className="p-2">
                          <select
                            aria-label="Editar tipo"
                            value={editDraft.tipo}
                            onChange={(e) => {
                              const nextTipo = e.target.value as TransactionType;
                              const matching = getCatsForType(nextTipo);
                              const firstCat = matching[0];
                              setEditDraft({
                                ...editDraft,
                                tipo: nextTipo,
                                categoria: firstCat?.nome || editDraft.categoria,
                                descricao: firstCat?.subcategorias[0] || 'Outros',
                              });
                            }}
                            className="w-full bg-[var(--bg-input)] border border-[var(--accent-primary)] rounded-md px-2 py-1.5 text-xs text-[var(--text-primary)]"
                          >
                            <option value="DESPESA">DESPESA</option>
                            <option value="RECEITA">RECEITA</option>
                          </select>
                        </td>
                        <td className="p-2">
                          <select
                            aria-label="Editar categoria"
                            value={editDraft.categoria}
                            onChange={(e) => {
                              const nextCat = e.target.value;
                              const subs = getSubsForCat(editDraft.tipo, nextCat);
                              setEditDraft({
                                ...editDraft,
                                categoria: nextCat,
                                descricao: subs[0] || 'Outros',
                              });
                            }}
                            className="w-full bg-[var(--bg-input)] border border-[var(--accent-primary)] rounded-md px-2 py-1.5 text-xs text-[var(--text-primary)]"
                          >
                            {editCats.map((c) => (
                              <option key={c.id} value={c.nome}>
                                {c.nome}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <select
                            aria-label="Editar descrição"
                            value={
                              editSubs.includes(editDraft.descricao)
                                ? editDraft.descricao
                                : editSubs[0]
                            }
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                descricao: e.target.value,
                              })
                            }
                            className="w-full bg-[var(--bg-input)] border border-[var(--accent-primary)] rounded-md px-2 py-1.5 text-xs text-[var(--text-primary)]"
                          >
                            {editSubs.map((s) => (
                              <option key={s} value={s}>
                                {s}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <CurrencyInput
                            ariaLabel="Editar valor"
                            value={editDraft.valor}
                            onChange={(v) => setEditDraft({ ...editDraft, valor: v })}
                            onEnter={saveEditing}
                            className="w-full text-right"
                          />
                        </td>
                        <td className="p-2">
                          <input
                            type="text"
                            aria-label="Editar observação"
                            value={editDraft.obs}
                            onChange={(e) =>
                              setEditDraft({ ...editDraft, obs: e.target.value })
                            }
                            onKeyDown={(e) => e.key === 'Enter' && saveEditing()}
                            className="w-full bg-[var(--bg-input)] border border-[var(--accent-primary)] rounded-md px-2 py-1.5 text-xs text-[var(--text-primary)]"
                          />
                        </td>
                        <td className="p-2">
                          <select
                            aria-label="Editar forma de pagamento"
                            value={editDraft.formaPagamento}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                formaPagamento: e.target.value,
                              })
                            }
                            className="w-full bg-[var(--bg-input)] border border-[var(--accent-primary)] rounded-md px-2 py-1.5 text-xs text-[var(--text-primary)]"
                          >
                            {formasPagamento.map((fp) => (
                              <option key={fp} value={fp}>
                                {fp}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2">
                          <select
                            aria-label="Editar titular"
                            value={editDraft.titular}
                            onChange={(e) =>
                              setEditDraft({
                                ...editDraft,
                                titular: e.target.value,
                              })
                            }
                            className="w-full bg-[var(--bg-input)] border border-[var(--accent-primary)] rounded-md px-2 py-1.5 text-xs text-[var(--text-primary)]"
                          >
                            {titulares.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="p-2 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={saveEditing}
                              aria-label="Salvar edição"
                              className="p-1.5 rounded bg-[var(--accent-primary)] text-[var(--accent-primary-text)] hover:bg-[var(--accent-primary-hover)] cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingId(null);
                                setEditDraft(null);
                              }}
                              aria-label="Cancelar edição"
                              className="p-1.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[var(--text-primary)] cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr
                      key={tx.id}
                      className="hover:bg-[var(--bg-surface-hover)] transition-colors h-11"
                    >
                      <td className="py-2.5 px-3 font-mono-nums text-xs sm:text-sm text-[var(--text-secondary)]">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span>{tx.data}</span>
                          {isSearchingAllPeriods && (
                            <span
                              data-testid="tx-period-badge"
                              className="px-1.5 py-0.5 rounded border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] text-[var(--accent-blue)] text-[10px] font-semibold"
                            >
                              {MONTH_ABBR[tx.mes - 1] || String(tx.mes).padStart(2, '0')}/{tx.ano}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`font-mono-nums text-xs font-semibold ${
                            tx.tipo === 'RECEITA'
                              ? 'text-[var(--semantic-income)]'
                              : 'text-[var(--semantic-expense)]'
                          }`}
                        >
                          {tx.tipo === 'RECEITA' ? '+ RECEITA' : '- DESPESA'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-xs sm:text-sm font-medium text-[var(--text-primary)]">
                        {tx.categoria}
                      </td>
                      <td className="py-2.5 px-3 text-xs sm:text-sm text-[var(--text-primary)]">
                        {tx.descricao}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono-nums font-semibold whitespace-nowrap ${
                          tx.tipo === 'RECEITA'
                            ? 'text-[var(--semantic-income)]'
                            : 'text-[var(--semantic-expense)]'
                        }`}
                      >
                        {formatBRL(tx.valor)}
                      </td>
                      <td className="py-2.5 px-3 text-xs sm:text-sm text-[var(--text-muted)] max-w-xs truncate">
                        {tx.obs || '—'}
                      </td>
                      <td className="py-2.5 px-3 font-mono-nums text-xs text-[var(--text-secondary)]">
                        <div className="flex flex-wrap items-center gap-1">
                          <span>
                            {tx.formaPagamento}
                            {tx.cartaoNome ? ` · ${tx.cartaoNome}` : ''}
                          </span>
                          {tx.parcelaAtual && tx.totalParcelas && (
                            <span className="px-1.5 py-0.5 rounded border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] text-[var(--accent-blue)] text-[10px] font-semibold">
                              {tx.parcelaAtual}/{tx.totalParcelas}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-xs sm:text-sm text-[var(--text-secondary)]">
                        {tx.titular}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => startEditing(tx)}
                            aria-label={`Editar ${tx.descricao} de ${tx.data}`}
                            className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteTransaction(tx.id)}
                            aria-label={`Excluir ${tx.descricao} de ${tx.data}`}
                            className="p-1.5 rounded text-[var(--text-muted)] hover:text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-bg)] transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Totals Footer */}
        <div className="border-t border-[var(--border-subtle)] bg-[var(--bg-header)] px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-xs sm:text-sm">
          <span className="text-[var(--text-muted)]">
            Exibindo{' '}
            <strong className="font-mono-nums text-[var(--text-primary)]">
              {filteredTransactions.length}
            </strong>{' '}
            lançamento(s)
          </span>
          <div className="flex flex-wrap items-center gap-6 font-mono-nums">
            <span className="text-[var(--text-muted)] whitespace-nowrap">
              Receitas:{' '}
              <strong className="text-[var(--semantic-income)]">
                {formatBRL(totals.receitas)}
              </strong>
            </span>
            <span className="text-[var(--text-muted)] whitespace-nowrap">
              Despesas:{' '}
              <strong className="text-[var(--semantic-expense)]">
                {formatBRL(totals.despesas)}
              </strong>
            </span>
            <span className="text-[var(--text-muted)] whitespace-nowrap">
              Saldo:{' '}
              <strong
                className={
                  totals.saldo >= 0
                    ? 'text-[var(--semantic-income)]'
                    : 'text-[var(--semantic-expense)]'
                }
              >
                {formatBRL(totals.saldo, true)}
              </strong>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
