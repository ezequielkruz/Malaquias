import React, { useEffect, useRef, useState } from 'react';
import {
  Archive,
  ArrowLeftRight,
  CalendarRange,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Landmark,
  Mic,
  Palette,
  PieChart,
  Plus,
  RotateCcw,
  Tags,
  Upload,
} from 'lucide-react';
import type { TabId } from '../types/finance';
import { MONTH_ABBR } from '../utils/format';
import { THEME_OPTIONS, type ThemeId } from '../utils/theme';
import { PWAInstallButton } from './PWAInstallButton';

interface HeaderNavProps {
  activeTab: TabId;
  onSelectTab: (tab: TabId) => void;
  onOpenNewTransaction: () => void;
  onOpenVoiceTransaction?: () => void;
  activeAno: number;
  activeMes: number;
  availableYears: number[];
  onChangePeriod: (ano: number, mes: number) => void;
  onExportPeriodJson: () => void;
  onExportFullBackupJson: () => void;
  onImportJsonFiles: (files: File[] | FileList) => void;
  onOpenResetModal: () => void;
  theme: ThemeId;
  onChangeTheme: (theme: ThemeId) => void;
}

const TABS: Array<{
  id: TabId;
  label: string;
  mobileLabel: string;
  Icon: React.ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;
}> = [
  { id: 'resumo', label: 'Resumo do Mês', mobileLabel: 'Resumo', Icon: PieChart },
  { id: 'controle', label: 'Controle', mobileLabel: 'Controle', Icon: ArrowLeftRight },
  { id: 'bancos', label: 'Bancos & Investimentos', mobileLabel: 'Bancos', Icon: Landmark },
  { id: 'anual', label: 'Orçamento Anual', mobileLabel: 'Anual', Icon: CalendarRange },
  { id: 'categorias', label: 'Categorias', mobileLabel: 'Categorias', Icon: Tags },
];

export const HeaderNav: React.FC<HeaderNavProps> = ({
  activeTab,
  onSelectTab,
  onOpenNewTransaction,
  onOpenVoiceTransaction,
  activeAno,
  activeMes,
  availableYears,
  onChangePeriod,
  onExportPeriodJson,
  onExportFullBackupJson,
  onImportJsonFiles,
  onOpenResetModal,
  theme,
  onChangeTheme,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const dataMenuRef = useRef<HTMLDivElement>(null);
  const [isDataMenuOpen, setIsDataMenuOpen] = useState(false);

  useEffect(() => {
    if (!isDataMenuOpen) return;

    const handlePointerDown = (event: MouseEvent | TouchEvent) => {
      const target = event.target as Node | null;
      if (dataMenuRef.current && target && !dataMenuRef.current.contains(target)) {
        setIsDataMenuOpen(false);
      }
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsDataMenuOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('touchstart', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('touchstart', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isDataMenuOpen]);

  const handlePrevMonth = () => {
    if (activeMes === 1) {
      onChangePeriod(activeAno - 1, 12);
    } else {
      onChangePeriod(activeAno, activeMes - 1);
    }
  };

  const handleNextMonth = () => {
    if (activeMes === 12) {
      onChangePeriod(activeAno + 1, 1);
    } else {
      onChangePeriod(activeAno, activeMes + 1);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      const selectedFiles = Array.from(e.target.files);
      e.target.value = '';
      onImportJsonFiles(selectedFiles);
    }
  };

  return (
    <>
      <header className="app-top-header border-b border-[var(--border-subtle)] bg-[var(--bg-header)] transition-colors">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-3 lg:py-2 lg:min-h-[68px] flex flex-wrap lg:flex-nowrap items-center justify-between gap-3 lg:gap-4">
          {/* Zone 1: Brand Title */}
          <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
            <span
              aria-hidden="true"
              className="app-brand-dot w-2.5 h-2.5 rounded-sm bg-[var(--accent-gold)] ring-2 ring-[var(--accent-blue)]/30"
            />
            <span className="app-brand-title font-display text-base lg:text-[15px] xl:text-base font-bold tracking-tight text-[var(--text-primary)]">
              Gestor Financeiro 3.10
            </span>
          </div>

          {/* Zone 2: Primary Tabs (Desktop - Icon above Label, matching Mobile cards) */}
          <nav
            aria-label="Navegação principal"
            className="hidden lg:flex items-center gap-1.5 xl:gap-2"
          >
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              const TabIcon = tab.Icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  aria-label={tab.label}
                  title={tab.label}
                  aria-current={isActive ? 'page' : undefined}
                  className={`app-nav-tab app-mobile-tab relative min-w-[68px] xl:min-w-[78px] min-h-[50px] px-2.5 xl:px-3 py-1.5 rounded-lg border-[1.5px] flex flex-col items-center justify-center gap-0.5 text-center transition-all shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-underline)] ${
                    isActive
                      ? 'border-[var(--card-gold-border)] bg-[var(--card-gold-bg)] text-[var(--text-primary)] font-bold [box-shadow:var(--card-shadow)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] font-medium hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <TabIcon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[var(--accent-gold)]' : 'text-[var(--accent-blue)]'
                    }`}
                    aria-hidden={true}
                  />
                  <span className="text-[11px] leading-tight tracking-tight whitespace-nowrap">
                    {tab.mobileLabel}
                  </span>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-2 right-2 h-[3px] rounded-t bg-[var(--accent-underline)]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Theme Selector + PWA Install + Voice Shortcut + Primary Action */}
          <div className="w-full sm:w-auto flex items-center justify-between sm:justify-end gap-1.5 sm:gap-2 shrink-0">
            <div className="app-theme-pill flex items-center gap-1.5 border-[1.5px] border-[var(--card-gold-border)] bg-[var(--card-gold-bg)] rounded-lg px-2 sm:px-2.5 py-1.5 min-w-0 flex-1 sm:flex-initial sm:max-w-[155px] 2xl:max-w-[185px] overflow-hidden">
              <Palette
                className="w-3.5 h-3.5 text-[var(--accent-gold)] shrink-0"
                aria-hidden="true"
              />
              <label htmlFor="theme-selector" className="sr-only">
                Selecionar tema de cores
              </label>
              <select
                id="theme-selector"
                aria-label="Selecionar tema de cores"
                value={theme}
                onChange={(e) => onChangeTheme(e.target.value as ThemeId)}
                className="bg-transparent text-xs font-semibold text-[var(--text-primary)] focus:outline-none cursor-pointer w-full min-w-0 truncate"
              >
                {THEME_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <PWAInstallButton />

            {onOpenVoiceTransaction && (
              <button
                type="button"
                onClick={onOpenVoiceTransaction}
                aria-label="Lançamento por voz"
                title="Lançamento por voz"
                className="inline-flex items-center justify-center p-2 2xl:px-3 2xl:py-2 rounded-lg border-[1.5px] border-[var(--card-gold-border)] bg-[var(--card-gold-bg)] hover:opacity-90 text-[var(--text-primary)] text-xs sm:text-sm font-semibold transition-opacity shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-underline)]"
              >
                <Mic className="w-4 h-4 text-[var(--accent-gold)] shrink-0" aria-hidden="true" />
                <span className="hidden 2xl:inline ml-1.5">Voz</span>
              </button>
            )}

            <button
              type="button"
              onClick={onOpenNewTransaction}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-[var(--accent-primary-text)] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-underline)]"
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Novo Lançamento</span>
            </button>
          </div>
        </div>

        {/* Mobile/Tablet Touch-Friendly Icon + Label Grid Navigation */}
        <nav
          aria-label="Navegação móvel"
          className="app-mobile-nav lg:hidden border-t border-[var(--border-subtle)] bg-[var(--bg-canvas)]/55 px-2.5 sm:px-6 py-2"
        >
          <div className="grid grid-cols-5 gap-1.5 sm:gap-2.5">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              const TabIcon = tab.Icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => onSelectTab(tab.id)}
                  aria-label={tab.label}
                  aria-current={isActive ? 'page' : undefined}
                  className={`app-nav-tab app-mobile-tab relative min-h-[52px] sm:min-h-[46px] px-1 sm:px-2.5 py-1.5 rounded-lg border-[1.5px] flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 text-center transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-underline)] ${
                    isActive
                      ? 'border-[var(--card-gold-border)] bg-[var(--card-gold-bg)] text-[var(--text-primary)] font-bold [box-shadow:var(--card-shadow)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] font-medium hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  <TabIcon
                    className={`w-4 h-4 shrink-0 ${
                      isActive ? 'text-[var(--accent-gold)]' : 'text-[var(--accent-blue)]'
                    }`}
                    aria-hidden={true}
                  />
                  <span className="text-[10px] sm:text-xs leading-tight tracking-tight truncate max-w-full">
                    <span className="sm:hidden">{tab.mobileLabel}</span>
                    <span className="hidden sm:inline">{tab.label}</span>
                  </span>
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute bottom-0 left-2 right-2 h-[3px] rounded-t bg-[var(--accent-underline)]"
                    />
                  )}
                </button>
              );
            })}
          </div>
        </nav>
      </header>

      {/* Workspace Period & Compact Data Dropdown Bar */}
      <div className="app-period-bar border-b border-[var(--border-subtle)] bg-[var(--bg-canvas)] transition-colors">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-2.5 flex items-center justify-between gap-2 sm:gap-3">
          {/* Active Period Controls */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <span className="text-xs font-bold text-[var(--accent-blue)] whitespace-nowrap">
              <span className="sm:hidden">Período</span>
              <span className="hidden sm:inline">Período Ativo</span>
            </span>
            <div className="flex items-center border-[1.5px] border-[var(--border-strong)] rounded-lg bg-[var(--bg-surface)] overflow-hidden">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="Mês anterior"
                className="p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" aria-hidden="true" />
              </button>

              <label htmlFor="period-month-select" className="sr-only">
                Mês do período ativo
              </label>
              <select
                id="period-month-select"
                value={activeMes}
                onChange={(e) =>
                  onChangePeriod(activeAno, Number(e.target.value))
                }
                className="bg-transparent text-xs sm:text-sm font-semibold text-[var(--text-primary)] px-1.5 sm:px-2 py-1.5 focus:outline-none cursor-pointer"
              >
                {MONTH_ABBR.map((abbr, idx) => (
                  <option key={abbr} value={idx + 1}>
                    {abbr}
                  </option>
                ))}
              </select>

              <span className="text-[var(--text-muted)] select-none">/</span>

              <label htmlFor="period-year-select" className="sr-only">
                Ano do período ativo
              </label>
              <select
                id="period-year-select"
                value={activeAno}
                onChange={(e) =>
                  onChangePeriod(Number(e.target.value), activeMes)
                }
                className="bg-transparent text-xs sm:text-sm font-semibold text-[var(--text-primary)] px-1.5 sm:px-2 py-1.5 font-mono-nums focus:outline-none cursor-pointer"
              >
                {availableYears.map((yr) => (
                  <option key={yr} value={yr}>
                    {yr}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleNextMonth}
                aria-label="Próximo mês"
                className="p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Compact Data & Backup Dropdown */}
          <div ref={dataMenuRef} className="relative shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".json,application/json"
              onChange={handleFileChange}
              className="hidden"
              aria-label="Selecionar arquivos JSON para importar"
            />

            <button
              type="button"
              data-testid="data-actions-menu-button"
              aria-haspopup="menu"
              aria-expanded={isDataMenuOpen}
              aria-label="Menu de dados e backup"
              title="Exportar, importar JSON ou limpar dados"
              onClick={() => setIsDataMenuOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border-[1.5px] border-[var(--border-strong)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-underline)]"
            >
              <Database
                className="w-4 h-4 text-[var(--accent-blue)] shrink-0"
                aria-hidden="true"
              />
              <span>Dados</span>
              <ChevronDown
                className={`w-3.5 h-3.5 text-[var(--text-muted)] transition-transform duration-150 ${
                  isDataMenuOpen ? 'rotate-180' : ''
                }`}
                aria-hidden="true"
              />
            </button>

            {isDataMenuOpen && (
              <div
                role="menu"
                aria-label="Ações de dados e backup"
                data-testid="data-actions-dropdown"
                className="absolute right-0 mt-2 w-72 sm:w-80 z-50 rounded-xl border-[1.5px] border-[var(--border-strong)] bg-[var(--bg-surface)] [box-shadow:var(--card-shadow)] p-1.5 space-y-1"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsDataMenuOpen(false);
                    onExportPeriodJson();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-xs sm:text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                >
                  <Download
                    className="w-4 h-4 text-[var(--semantic-income)] shrink-0"
                    aria-hidden="true"
                  />
                  <span>Exportar JSON do Período</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsDataMenuOpen(false);
                    onExportFullBackupJson();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-xs sm:text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                >
                  <Archive
                    className="w-4 h-4 text-[var(--accent-gold)] shrink-0"
                    aria-hidden="true"
                  />
                  <span>Exportar Backup Completo (Todos os Períodos)</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsDataMenuOpen(false);
                    fileInputRef.current?.click();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-xs sm:text-sm font-medium text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition-colors cursor-pointer"
                >
                  <Upload
                    className="w-4 h-4 text-[var(--accent-blue)] shrink-0"
                    aria-hidden="true"
                  />
                  <span>Importar JSON(s)</span>
                </button>

                <div className="border-t border-[var(--border-subtle)] my-1" />

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setIsDataMenuOpen(false);
                    onOpenResetModal();
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-left text-xs sm:text-sm font-semibold text-[var(--semantic-expense)] hover:bg-[var(--semantic-expense-bg)] transition-colors cursor-pointer"
                >
                  <RotateCcw
                    className="w-4 h-4 text-[var(--semantic-expense)] shrink-0"
                    aria-hidden="true"
                  />
                  <span>Limpar / Modo Zero</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </>
  );
};
