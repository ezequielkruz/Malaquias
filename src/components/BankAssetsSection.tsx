import React, { useMemo, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Edit3,
  Plus,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type {
  AssetCategory,
  BankAccount,
  BankAssetItem,
  MarketRatesCache,
} from '../types/finance';
import { formatBRL } from '../utils/format';
import {
  ASSET_CATEGORY_LABELS,
  computeAssetValuation,
  formatIsoDateToBR,
  getBankFieldBucketForCategory,
  roundCurrencyCents,
  toIsoDateString,
} from '../utils/investments';
import { CurrencyInput } from './CurrencyInput';

interface BankAssetsSectionProps {
  bank: BankAccount;
  assets: BankAssetItem[];
  marketCache: MarketRatesCache;
  onAddAsset: (
    bank: BankAccount,
    data: Omit<BankAssetItem, 'id' | 'bancoId' | 'bancoNome' | 'updatedAt'>,
  ) => void;
  onUpdateAsset: (
    assetId: string,
    patch: Partial<Omit<BankAssetItem, 'id' | 'bancoId' | 'bancoNome'>>,
  ) => void;
  onDeleteAsset: (assetId: string) => void;
  onApplyYield: (
    asset: BankAssetItem,
    newConfirmedValue: number,
    yieldAmount: number,
    alsoCreateControleIncome: boolean,
  ) => void;
}

const BUCKET_SHORT_LABEL: Record<string, string> = {
  caixinhaCofrinho: 'Caixinha',
  investimentos: 'Investimentos',
  criptomoedas: 'Cripto',
};

export const BankAssetsSection: React.FC<BankAssetsSectionProps> = ({
  bank,
  assets,
  marketCache,
  onAddAsset,
  onUpdateAsset,
  onDeleteAsset,
  onApplyYield,
}) => {
  const [isExpanded, setIsExpanded] = useState(assets.length > 0);
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingAssetId, setEditingAssetId] = useState<string | null>(null);
  const [confirmApplyId, setConfirmApplyId] = useState<string | null>(null);
  const [alsoCreateReceita, setAlsoCreateReceita] = useState(true);

  const todayIso = toIsoDateString(new Date());

  // Form state
  const [nome, setNome] = useState('');
  const [categoriaAtivo, setCategoriaAtivo] = useState<AssetCategory>('caixinha');
  const [valorBase, setValorBase] = useState(0);
  const [percentualCdi, setPercentualCdi] = useState('100');
  const [taxaAnualManual, setTaxaAnualManual] = useState('');
  const [ticker, setTicker] = useState('');
  const [quantidade, setQuantidade] = useState('');
  const [dataBase, setDataBase] = useState(todayIso);

  const valuations = useMemo(() => {
    const map = new Map<string, ReturnType<typeof computeAssetValuation>>();
    for (const item of assets) {
      map.set(item.id, computeAssetValuation(item, marketCache, todayIso));
    }
    return map;
  }, [assets, marketCache, todayIso]);

  const totals = useMemo(() => {
    let confirmado = 0;
    let rendimento = 0;
    let atualizado = 0;
    for (const item of assets) {
      const val = valuations.get(item.id);
      if (!val) continue;
      confirmado += val.valorConfirmado;
      rendimento += val.rendimentoEstimado;
      atualizado += val.valorEstimadoAtualizado;
    }
    return {
      confirmado: roundCurrencyCents(confirmado),
      rendimento: roundCurrencyCents(rendimento),
      atualizado: roundCurrencyCents(atualizado),
    };
  }, [assets, valuations]);

  const resetForm = () => {
    setEditingAssetId(null);
    setNome('');
    setCategoriaAtivo('caixinha');
    setValorBase(0);
    setPercentualCdi('100');
    setTaxaAnualManual('');
    setTicker('');
    setQuantidade('');
    setDataBase(toIsoDateString(new Date()));
  };

  const openNewForm = () => {
    resetForm();
    setIsExpanded(true);
    setIsFormOpen(true);
  };

  const openEditForm = (asset: BankAssetItem) => {
    setEditingAssetId(asset.id);
    setNome(asset.nome);
    setCategoriaAtivo(asset.categoriaAtivo);
    setValorBase(asset.valorBase);
    setPercentualCdi(String(asset.percentualCdi ?? 100));
    setTaxaAnualManual(
      typeof asset.taxaAnualManual === 'number' ? String(asset.taxaAnualManual) : '',
    );
    setTicker(asset.ticker || '');
    setQuantidade(
      typeof asset.quantidade === 'number' ? String(asset.quantidade) : '',
    );
    setDataBase(asset.dataBase || todayIso);
    setIsExpanded(true);
    setIsFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nome.trim();
    if (!cleanName) return;

    const pctNum = Number(percentualCdi.replace(',', '.'));
    const taxaManualNum = Number(taxaAnualManual.replace(',', '.'));
    const qtdNum = Number(quantidade.replace(',', '.'));
    const cleanTicker = ticker.trim().toUpperCase();

    const payload: Omit<BankAssetItem, 'id' | 'bancoId' | 'bancoNome' | 'updatedAt'> = {
      nome: cleanName,
      categoriaAtivo,
      valorBase: roundCurrencyCents(valorBase),
      percentualCdi:
        Number.isFinite(pctNum) && pctNum >= 0 ? pctNum : 100,
      ...(Number.isFinite(taxaManualNum) && taxaManualNum > 0
        ? { taxaAnualManual: taxaManualNum }
        : { taxaAnualManual: undefined }),
      ...(cleanTicker ? { ticker: cleanTicker } : { ticker: undefined }),
      ...(Number.isFinite(qtdNum) && qtdNum > 0
        ? { quantidade: qtdNum }
        : { quantidade: undefined }),
      dataBase: dataBase || todayIso,
    };

    if (editingAssetId) {
      onUpdateAsset(editingAssetId, payload);
    } else {
      onAddAsset(bank, payload);
    }

    setIsFormOpen(false);
    resetForm();
  };

  const isCdiCategory =
    categoriaAtivo === 'caixinha' || categoriaAtivo === 'renda_fixa_cdi';
  const isQuoteCategory =
    categoriaAtivo === 'bolsa' || categoriaAtivo === 'cripto';
  const isManualRateCategory =
    categoriaAtivo === 'renda_fixa_prefixada' || categoriaAtivo === 'manual';

  return (
    <div
      data-testid={`bank-assets-section-${bank.id}`}
      className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-3.5 space-y-3"
    >
      {/* Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={() => setIsExpanded((prev) => !prev)}
          aria-expanded={isExpanded}
          className="flex items-center gap-2 text-left cursor-pointer group"
        >
          <Coins
            className="w-4 h-4 text-[var(--semantic-invest)] shrink-0"
            aria-hidden="true"
          />
          <span className="text-xs font-bold uppercase tracking-wide text-[var(--text-primary)] group-hover:text-[var(--accent-blue)] transition-colors">
            Caixinhas &amp; Investimentos Detalhados ({assets.length})
          </span>
          {isExpanded ? (
            <ChevronUp className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[var(--text-muted)]" aria-hidden="true" />
          )}
        </button>

        <div className="flex flex-wrap items-center gap-3">
          {assets.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-nums">
              <span className="text-[var(--text-secondary)]">
                Confirmado:{' '}
                <strong className="text-[var(--text-primary)]">
                  {formatBRL(totals.confirmado)}
                </strong>
              </span>
              <span className="text-[var(--text-secondary)]">
                Est. Úteis:{' '}
                <strong
                  className={
                    totals.rendimento >= 0
                      ? 'text-[var(--semantic-income)]'
                      : 'text-[var(--semantic-expense)]'
                  }
                >
                  {formatBRL(totals.rendimento, true)}
                </strong>
              </span>
              <span className="text-[var(--text-secondary)]">
                Atualizado:{' '}
                <strong className="text-[var(--accent-blue)]">
                  {formatBRL(totals.atualizado)}
                </strong>
              </span>
            </div>
          )}

          <button
            type="button"
            data-testid={`btn-add-asset-${bank.id}`}
            onClick={openNewForm}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-[var(--accent-blue-border)] bg-[var(--accent-blue-bg)] text-[var(--accent-blue)] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Novo Item</span>
          </button>
        </div>
      </div>

      {isExpanded && (
        <div className="space-y-3">
          {/* Add / Edit Inline Form */}
          {isFormOpen && (
            <form
              onSubmit={handleSubmit}
              data-testid={`asset-form-${bank.id}`}
              className="rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] p-3.5 space-y-3"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold text-[var(--text-primary)]">
                  {editingAssetId
                    ? `Editar Item — ${bank.nome}`
                    : `Adicionar Caixinha / Investimento em ${bank.nome}`}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setIsFormOpen(false);
                    resetForm();
                  }}
                  className="text-xs text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Fechar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label
                    htmlFor={`asset-name-${bank.id}`}
                    className="block text-[11px] font-medium text-[var(--text-muted)] mb-1"
                  >
                    Nome do ativo / caixinha
                  </label>
                  <input
                    id={`asset-name-${bank.id}`}
                    type="text"
                    required
                    value={nome}
                    onChange={(e) => setNome(e.target.value)}
                    placeholder="Ex: Caixinha Reserva, Tesouro..."
                    className="w-full bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] focus:outline-none focus:border-[var(--accent-underline)]"
                  />
                </div>

                <div>
                  <label
                    htmlFor={`asset-cat-${bank.id}`}
                    className="block text-[11px] font-medium text-[var(--text-muted)] mb-1"
                  >
                    Categoria
                  </label>
                  <select
                    id={`asset-cat-${bank.id}`}
                    value={categoriaAtivo}
                    onChange={(e) =>
                      setCategoriaAtivo(e.target.value as AssetCategory)
                    }
                    className="w-full bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
                  >
                    {Object.entries(ASSET_CATEGORY_LABELS).map(([val, label]) => (
                      <option key={val} value={val}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor={`asset-val-${bank.id}`}
                    className="block text-[11px] font-medium text-[var(--text-muted)] mb-1"
                  >
                    Valor Base Confirmado (R$)
                  </label>
                  <CurrencyInput
                    id={`asset-val-${bank.id}`}
                    value={valorBase}
                    onChange={setValorBase}
                    className="w-full text-right"
                  />
                </div>

                <div>
                  <label
                    htmlFor={`asset-date-${bank.id}`}
                    className="block text-[11px] font-medium text-[var(--text-muted)] mb-1"
                  >
                    Data Base (início do cálculo)
                  </label>
                  <input
                    id={`asset-date-${bank.id}`}
                    type="date"
                    required
                    value={dataBase}
                    onChange={(e) => setDataBase(e.target.value)}
                    className="w-full bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
                  />
                </div>

                {isCdiCategory && (
                  <>
                    <div>
                      <label
                        htmlFor={`asset-cdi-${bank.id}`}
                        className="block text-[11px] font-medium text-[var(--text-muted)] mb-1"
                      >
                        Percentual do CDI (%)
                      </label>
                      <input
                        id={`asset-cdi-${bank.id}`}
                        type="number"
                        step="0.5"
                        min="0"
                        value={percentualCdi}
                        onChange={(e) => setPercentualCdi(e.target.value)}
                        placeholder="100"
                        className="w-full bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`asset-taxa-manual-${bank.id}`}
                        className="block text-[11px] font-medium text-[var(--text-muted)] mb-1"
                      >
                        Taxa anual fallback (% — opcional)
                      </label>
                      <input
                        id={`asset-taxa-manual-${bank.id}`}
                        type="number"
                        step="0.01"
                        min="0"
                        value={taxaAnualManual}
                        onChange={(e) => setTaxaAnualManual(e.target.value)}
                        placeholder="Opcional"
                        className="w-full bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
                      />
                    </div>
                  </>
                )}

                {isManualRateCategory && (
                  <div>
                    <label
                      htmlFor={`asset-taxa-pref-${bank.id}`}
                      className="block text-[11px] font-medium text-[var(--text-muted)] mb-1"
                    >
                      Taxa anual (% a.a.)
                    </label>
                    <input
                      id={`asset-taxa-pref-${bank.id}`}
                      type="number"
                      step="0.01"
                      min="0"
                      value={taxaAnualManual}
                      onChange={(e) => setTaxaAnualManual(e.target.value)}
                      placeholder="Ex: 12.50"
                      className="w-full bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
                    />
                  </div>
                )}

                {isQuoteCategory && (
                  <>
                    <div>
                      <label
                        htmlFor={`asset-ticker-${bank.id}`}
                        className="block text-[11px] font-medium text-[var(--text-muted)] mb-1"
                      >
                        Ticker (ex: {categoriaAtivo === 'cripto' ? 'BTC, ETH' : 'PETR4, IVVB11'})
                      </label>
                      <input
                        id={`asset-ticker-${bank.id}`}
                        type="text"
                        value={ticker}
                        onChange={(e) => setTicker(e.target.value)}
                        placeholder={categoriaAtivo === 'cripto' ? 'BTC' : 'PETR4'}
                        className="w-full uppercase bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`asset-qtd-${bank.id}`}
                        className="block text-[11px] font-medium text-[var(--text-muted)] mb-1"
                      >
                        Quantidade (opcional p/ cotação)
                      </label>
                      <input
                        id={`asset-qtd-${bank.id}`}
                        type="number"
                        step="any"
                        min="0"
                        value={quantidade}
                        onChange={(e) => setQuantidade(e.target.value)}
                        placeholder="Ex: 10 ou 0.025"
                        className="w-full bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
                      />
                    </div>

                    <div>
                      <label
                        htmlFor={`asset-taxa-quote-${bank.id}`}
                        className="block text-[11px] font-medium text-[var(--text-muted)] mb-1"
                      >
                        Taxa anual fallback (% — opcional)
                      </label>
                      <input
                        id={`asset-taxa-quote-${bank.id}`}
                        type="number"
                        step="0.01"
                        min="0"
                        value={taxaAnualManual}
                        onChange={(e) => setTaxaAnualManual(e.target.value)}
                        placeholder="Se sem cotação"
                        className="w-full bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
                      />
                    </div>
                  </>
                )}
              </div>

              <div className="flex flex-wrap justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsFormOpen(false);
                    resetForm();
                  }}
                  className="px-3 py-1.5 rounded-md border border-[var(--border-strong)] text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  data-testid={`btn-save-asset-${bank.id}`}
                  className="px-3.5 py-1.5 rounded-md bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-xs font-semibold text-[var(--accent-primary-text)] cursor-pointer"
                >
                  {editingAssetId ? 'Salvar Alterações' : 'Adicionar Item'}
                </button>
              </div>
            </form>
          )}

          {/* Assets List */}
          {assets.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-1">
              Nenhum item detalhado cadastrado em {bank.nome}. Adicione uma caixinha, renda fixa, ação ou cripto para estimar o rendimento por dias úteis e consolidar automaticamente nos totais do banco.
            </p>
          ) : (
            <div className="space-y-2">
              {assets.map((asset) => {
                const val = valuations.get(asset.id);
                if (!val) return null;
                const bucket = getBankFieldBucketForCategory(asset.categoriaAtivo);
                const isConfirming = confirmApplyId === asset.id;
                const hasYieldDiff = Math.abs(val.rendimentoEstimado) >= 0.01;

                return (
                  <div
                    key={asset.id}
                    data-testid={`asset-card-${asset.id}`}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 space-y-2.5"
                  >
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-[var(--text-primary)]">
                            {asset.nome}
                          </span>
                          <span className="px-1.5 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[10px] font-medium text-[var(--text-secondary)]">
                            {ASSET_CATEGORY_LABELS[asset.categoriaAtivo]}
                          </span>
                          <span className="text-[10px] font-medium text-[var(--accent-blue)]">
                            → Soma em {BUCKET_SHORT_LABEL[bucket]}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-[var(--text-muted)]">
                          <span>Data base: {formatIsoDateToBR(asset.dataBase)}</span>
                          {val.valuationMode === 'cdi' && (
                            <span>
                              {asset.percentualCdi}% CDI ({val.taxaAnualEfetiva.toFixed(2)}% a.a.)
                            </span>
                          )}
                          {val.valuationMode === 'prefixada' && (
                            <span>Taxa: {val.taxaAnualEfetiva.toFixed(2)}% a.a.</span>
                          )}
                          {val.valuationMode === 'cotacao' && val.quoteUsed && (
                            <span>
                              {asset.ticker} · {asset.quantidade} ×{' '}
                              {formatBRL(val.quoteUsed.priceBRL)}
                            </span>
                          )}
                          {asset.ticker && val.valuationMode !== 'cotacao' && (
                            <span>
                              Ticker: {asset.ticker}
                              {asset.quantidade ? ` · Qtd: ${asset.quantidade}` : ''}
                            </span>
                          )}
                          {asset.ultimoRendimentoAplicadoEm && (
                            <span className="text-[var(--semantic-income)]">
                              Consolidado em{' '}
                              {formatIsoDateToBR(asset.ultimoRendimentoAplicadoEm)}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* 3 Valuation Columns + Actions */}
                      <div className="flex flex-wrap items-center justify-between lg:justify-end gap-4">
                        <div className="grid grid-cols-3 gap-3 text-right font-mono-nums">
                          <div>
                            <span className="block font-sans text-[10px] text-[var(--text-muted)]">
                              Valor Confirmado
                            </span>
                            <span
                              data-testid={`asset-confirmed-${asset.id}`}
                              className="text-xs font-bold text-[var(--text-primary)] whitespace-nowrap"
                            >
                              {formatBRL(val.valorConfirmado)}
                            </span>
                          </div>

                          <div>
                            <span className="block font-sans text-[10px] text-[var(--text-muted)]">
                              {val.valuationMode === 'cotacao'
                                ? 'Variação (Cotação)'
                                : `Est. (${val.diasUteis} ${val.diasUteis === 1 ? 'dia útil' : 'dias úteis'})`}
                            </span>
                            <span
                              data-testid={`asset-yield-${asset.id}`}
                              className={`text-xs font-bold whitespace-nowrap ${
                                val.rendimentoEstimado >= 0
                                  ? 'text-[var(--semantic-income)]'
                                  : 'text-[var(--semantic-expense)]'
                              }`}
                            >
                              {formatBRL(val.rendimentoEstimado, true)}
                            </span>
                          </div>

                          <div>
                            <span className="block font-sans text-[10px] text-[var(--text-muted)]">
                              Estimado Atualizado
                            </span>
                            <span
                              data-testid={`asset-estimated-${asset.id}`}
                              className="text-xs font-bold text-[var(--accent-blue)] whitespace-nowrap"
                            >
                              {formatBRL(val.valorEstimadoAtualizado)}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            data-testid={`btn-apply-yield-${asset.id}`}
                            disabled={!hasYieldDiff}
                            onClick={() => {
                              setConfirmApplyId(isConfirming ? null : asset.id);
                              setAlsoCreateReceita(val.rendimentoEstimado > 0);
                            }}
                            title={
                              hasYieldDiff
                                ? 'Consolidar rendimento estimado no valor confirmado'
                                : 'Sem rendimento acumulado para aplicar'
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[var(--card-income-border)] bg-[var(--card-income-bg)] text-[var(--semantic-income)] text-[11px] font-semibold hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                          >
                            <Sparkles className="w-3 h-3 shrink-0" aria-hidden="true" />
                            <span>Aplicar Rendimento Estimado</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditForm(asset)}
                            aria-label={`Editar ${asset.nome}`}
                            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>

                          <button
                            type="button"
                            onClick={() => onDeleteAsset(asset.id)}
                            aria-label={`Remover ${asset.nome}`}
                            className="p-1.5 rounded-md text-[var(--text-muted)] hover:text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-bg)] cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    </div>

                    {isConfirming && (
                      <div className="border-t border-[var(--border-subtle)] pt-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs bg-[var(--bg-surface-alt)] rounded-md p-2.5">
                        <div className="space-y-1">
                          <p className="text-[var(--text-primary)] font-medium">
                            Atualizar valor confirmado para{' '}
                            <strong className="font-mono-nums text-[var(--semantic-income)]">
                              {formatBRL(val.valorEstimadoAtualizado)}
                            </strong>{' '}
                            e reiniciar data base para{' '}
                            <strong>{formatIsoDateToBR(todayIso)}</strong>?
                          </p>
                          {val.rendimentoEstimado > 0 && (
                            <label className="inline-flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={alsoCreateReceita}
                                onChange={(e) => setAlsoCreateReceita(e.target.checked)}
                                className="rounded border-[var(--border-strong)]"
                              />
                              <span>
                                Lançar também <strong>+ RECEITA (Investimentos)</strong> de{' '}
                                {formatBRL(val.rendimentoEstimado)} no Controle
                              </span>
                            </label>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmApplyId(null)}
                            className="px-2.5 py-1 rounded border border-[var(--border-strong)] text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            data-testid={`btn-confirm-apply-yield-${asset.id}`}
                            onClick={() => {
                              onApplyYield(
                                asset,
                                val.valorEstimadoAtualizado,
                                val.rendimentoEstimado,
                                val.rendimentoEstimado > 0 && alsoCreateReceita,
                              );
                              setConfirmApplyId(null);
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1 rounded bg-[var(--accent-primary)] text-[var(--accent-primary-text)] text-xs font-semibold hover:bg-[var(--accent-primary-hover)] cursor-pointer"
                          >
                            <Check className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Confirmar</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
