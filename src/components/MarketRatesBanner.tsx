import React, { useState } from 'react';
import {
  Calendar,
  Check,
  Database,
  RefreshCw,
  SlidersHorizontal,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type { MarketRatesCache } from '../types/finance';
import { formatBRL } from '../utils/format';
import { getEffectiveCdiAnual } from '../utils/investments';

interface MarketRatesBannerProps {
  marketCache: MarketRatesCache;
  syncOrigin: 'network' | 'cache' | 'offline';
  isSyncing: boolean;
  syncMessage: string | null;
  onSyncNow: () => void;
  onUpdateMarketCache: (updater: (prev: MarketRatesCache) => MarketRatesCache) => void;
}

function formatSyncTimestamp(iso?: string): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getSourceLabel(source: MarketRatesCache['source']): string {
  if (source === 'brasilapi') return 'BrasilAPI';
  if (source === 'bcb') return 'Banco Central (SGS)';
  if (source === 'manual') return 'Ajuste manual';
  return 'Referência padrão local';
}

export const MarketRatesBanner: React.FC<MarketRatesBannerProps> = ({
  marketCache,
  syncOrigin,
  isSyncing,
  syncMessage,
  onSyncNow,
  onUpdateMarketCache,
}) => {
  const [showSettings, setShowSettings] = useState(false);
  const [cdiInput, setCdiInput] = useState(
    marketCache.cdiManualOverride ? String(marketCache.cdiManualOverride) : '',
  );
  const [customHolidayInput, setCustomHolidayInput] = useState('');
  const [manualTicker, setManualTicker] = useState('');
  const [manualPrice, setManualPrice] = useState('');

  const effectiveCdi = getEffectiveCdiAnual(marketCache);
  const quotesList = Object.values(marketCache.quotes || {});

  const handleSaveManualCdi = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = Number(cdiInput.replace(',', '.').trim());
    onUpdateMarketCache((prev) => ({
      ...prev,
      cdiManualOverride:
        Number.isFinite(cleaned) && cleaned > 0 ? cleaned : null,
      updatedAt: new Date().toISOString(),
    }));
  };

  const handleClearManualCdi = () => {
    setCdiInput('');
    onUpdateMarketCache((prev) => ({
      ...prev,
      cdiManualOverride: null,
    }));
  };

  const handleAddHoliday = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customHolidayInput.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return;
    onUpdateMarketCache((prev) => ({
      ...prev,
      feriadosNacionaisCustom: Array.from(
        new Set([...(prev.feriadosNacionaisCustom || []), trimmed]),
      ).sort(),
    }));
    setCustomHolidayInput('');
  };

  const handleRemoveHoliday = (dateStr: string) => {
    onUpdateMarketCache((prev) => ({
      ...prev,
      feriadosNacionaisCustom: (prev.feriadosNacionaisCustom || []).filter(
        (h) => h !== dateStr,
      ),
    }));
  };

  const handleSaveManualQuote = (e: React.FormEvent) => {
    e.preventDefault();
    const ticker = manualTicker.trim().toUpperCase();
    const price = Number(manualPrice.replace(',', '.').trim());
    if (!ticker || !Number.isFinite(price) || price <= 0) return;

    const nowIso = new Date().toISOString();
    onUpdateMarketCache((prev) => ({
      ...prev,
      quotes: {
        ...(prev.quotes || {}),
        [ticker]: {
          ticker,
          priceBRL: price,
          currency: 'BRL',
          source: 'manual',
          updatedAt: nowIso,
        },
      },
    }));
    setManualTicker('');
    setManualPrice('');
  };

  return (
    <div
      data-testid="market-rates-banner"
      className="rounded-xl border-[1.5px] border-[var(--border-subtle)] bg-[var(--bg-surface)] [box-shadow:var(--card-shadow)] p-4 space-y-3"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
          <div className="flex items-center gap-2">
            {syncOrigin === 'offline' ? (
              <WifiOff
                className="w-4 h-4 text-[var(--semantic-warning)] shrink-0"
                aria-hidden="true"
              />
            ) : syncOrigin === 'network' ? (
              <Wifi
                className="w-4 h-4 text-[var(--semantic-income)] shrink-0"
                aria-hidden="true"
              />
            ) : (
              <Database
                className="w-4 h-4 text-[var(--accent-blue)] shrink-0"
                aria-hidden="true"
              />
            )}
            <span className="font-semibold text-[var(--text-primary)]">
              Taxas &amp; Cotações
            </span>
            <span
              data-testid="market-origin-status"
              className="px-2 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[11px] font-medium text-[var(--text-secondary)]"
            >
              {syncOrigin === 'network'
                ? 'Rede'
                : syncOrigin === 'offline'
                  ? 'Offline (Cache local)'
                  : 'Cache local'}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-nums">
            <span className="text-[var(--text-secondary)] whitespace-nowrap">
              CDI:{' '}
              <strong
                data-testid="market-cdi-value"
                className="text-[var(--semantic-income)]"
              >
                {effectiveCdi.toFixed(2)}% a.a.
              </strong>
              {marketCache.cdiManualOverride ? (
                <span className="ml-1 text-[10px] font-sans text-[var(--accent-gold)]">
                  (manual)
                </span>
              ) : null}
            </span>

            <span className="text-[var(--text-secondary)] whitespace-nowrap">
              Selic:{' '}
              <strong className="text-[var(--accent-blue)]">
                {marketCache.selicAnual.toFixed(2)}% a.a.
              </strong>
            </span>

            <span className="text-[11px] font-sans text-[var(--text-muted)]">
              Fonte: {getSourceLabel(marketCache.source)} · Atualizado em{' '}
              {formatSyncTimestamp(marketCache.updatedAt)}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setShowSettings((prev) => !prev)}
            aria-expanded={showSettings}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-input)] hover:bg-[var(--bg-surface-hover)] text-xs font-medium text-[var(--text-secondary)] transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Parâmetros &amp; Cache</span>
          </button>

          <button
            type="button"
            data-testid="btn-sync-market"
            onClick={onSyncNow}
            disabled={isSyncing}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[var(--accent-blue-bg)] border border-[var(--accent-blue-border)] hover:opacity-90 disabled:opacity-60 text-xs font-semibold text-[var(--accent-blue)] transition-opacity cursor-pointer"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>
              {isSyncing ? 'Atualizando...' : 'Atualizar Taxas / Cotações'}
            </span>
          </button>
        </div>
      </div>

      {syncMessage && (
        <p
          data-testid="market-sync-message"
          className="text-xs text-[var(--text-muted)] border-t border-[var(--border-subtle)] pt-2"
        >
          {syncMessage}
        </p>
      )}

      {showSettings && (
        <div className="border-t border-[var(--border-subtle)] pt-3 grid grid-cols-1 lg:grid-cols-3 gap-4 text-xs">
          {/* Manual CDI Override */}
          <form
            onSubmit={handleSaveManualCdi}
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-3 space-y-2"
          >
            <label
              htmlFor="manual-cdi-input"
              className="block font-semibold text-[var(--text-primary)]"
            >
              CDI manual (% a.a.) — opcional
            </label>
            <p className="text-[11px] text-[var(--text-muted)]">
              Substitui temporariamente o CDI da rede/cache para simulações offline.
            </p>
            <div className="flex items-center gap-2">
              <input
                id="manual-cdi-input"
                type="number"
                step="0.01"
                min="0"
                value={cdiInput}
                onChange={(e) => setCdiInput(e.target.value)}
                placeholder={marketCache.cdiAnual.toFixed(2)}
                className="w-28 bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5 text-xs font-mono-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-[var(--accent-primary)] text-[var(--accent-primary-text)] font-semibold cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Aplicar</span>
              </button>
              {marketCache.cdiManualOverride && (
                <button
                  type="button"
                  onClick={handleClearManualCdi}
                  className="px-2 py-1.5 rounded-md border border-[var(--border-strong)] text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Auto
                </button>
              )}
            </div>
          </form>

          {/* Custom Holidays */}
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-3 space-y-2">
            <span className="flex items-center gap-1.5 font-semibold text-[var(--text-primary)]">
              <Calendar className="w-3.5 h-3.5 text-[var(--accent-blue)]" aria-hidden="true" />
              Feriados adicionais (B3/nacionais já inclusos)
            </span>
            <form onSubmit={handleAddHoliday} className="flex items-center gap-2">
              <input
                type="date"
                aria-label="Adicionar feriado personalizado"
                value={customHolidayInput}
                onChange={(e) => setCustomHolidayInput(e.target.value)}
                className="flex-1 bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2.5 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                Adicionar
              </button>
            </form>
            {(marketCache.feriadosNacionaisCustom || []).length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {marketCache.feriadosNacionaisCustom!.map((h) => (
                  <span
                    key={h}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] font-mono-nums text-[11px] text-[var(--text-secondary)]"
                  >
                    {h}
                    <button
                      type="button"
                      onClick={() => handleRemoveHoliday(h)}
                      aria-label={`Remover feriado ${h}`}
                      className="text-[var(--text-muted)] hover:text-[var(--semantic-expense)] cursor-pointer"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Manual Quote Cache / Viewer */}
          <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-3 space-y-2">
            <span className="block font-semibold text-[var(--text-primary)]">
              Cotações em cache / ajuste manual (R$)
            </span>
            <form onSubmit={handleSaveManualQuote} className="flex items-center gap-2">
              <input
                type="text"
                aria-label="Ticker para cotação manual"
                value={manualTicker}
                onChange={(e) => setManualTicker(e.target.value)}
                placeholder="Ex: BTC, PETR4"
                className="w-24 uppercase bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2 py-1.5 text-xs text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
              />
              <input
                type="number"
                step="0.01"
                min="0"
                aria-label="Preço unitário em reais"
                value={manualPrice}
                onChange={(e) => setManualPrice(e.target.value)}
                placeholder="Preço R$"
                className="flex-1 bg-[var(--bg-input)] border border-[var(--border-strong)] rounded-md px-2 py-1.5 text-xs font-mono-nums text-[var(--text-primary)] focus:outline-none focus:border-[var(--accent-underline)]"
              />
              <button
                type="submit"
                className="px-2.5 py-1.5 rounded-md border border-[var(--border-strong)] bg-[var(--bg-input)] font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                Salvar
              </button>
            </form>
            {quotesList.length > 0 ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {quotesList.map((q) => (
                  <span
                    key={q.ticker}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--border-subtle)] bg-[var(--bg-input)] font-mono-nums text-[11px] text-[var(--text-secondary)]"
                  >
                    <strong>{q.ticker}</strong>: {formatBRL(q.priceBRL)}
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-[var(--text-muted)]">
                Nenhuma cotação em cache ainda. Cadastre um ticker (ex: BTC, PETR4) e atualize.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
