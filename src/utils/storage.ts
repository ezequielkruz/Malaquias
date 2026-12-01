import type { FinanceStore } from '../types/finance';
import { createInitialFinanceStore } from '../data/defaults';
import { normalizeAndMigrateStore } from './calculations';
import {
  loadMarketRatesCache,
  mergeMarketRatesCaches,
  saveMarketRatesCache,
} from './marketSync';

const STORAGE_KEY = 'gestor_financeiro_3_10_store';

export function loadFinanceStore(): FinanceStore {
  if (typeof window === 'undefined' || !window.localStorage) {
    return createInitialFinanceStore();
  }
  const localMarket = loadMarketRatesCache();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const initial = createInitialFinanceStore();
      const syncedInitial: FinanceStore = {
        ...initial,
        marketCache: mergeMarketRatesCaches(localMarket, initial.marketCache),
      };
      saveFinanceStore(syncedInitial);
      return syncedInitial;
    }
    const parsed = JSON.parse(raw) as FinanceStore;
    if (!parsed || typeof parsed !== 'object' || !parsed.periods) {
      return createInitialFinanceStore();
    }

    const { store: migrated, changed } = normalizeAndMigrateStore(parsed);
    const mergedMarket = mergeMarketRatesCaches(localMarket, migrated.marketCache);
    const finalStore: FinanceStore = {
      ...migrated,
      marketCache: mergedMarket,
    };
    if (changed || !migrated.marketCache) {
      saveFinanceStore(finalStore);
    } else {
      saveMarketRatesCache(mergedMarket);
    }
    return finalStore;
  } catch {
    return createInitialFinanceStore();
  }
}

export function saveFinanceStore(store: FinanceStore): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    if (store.marketCache) {
      saveMarketRatesCache(store.marketCache);
    }
  } catch {
    // Ignore quota errors silently
  }
}

export function resetFinanceStore(): FinanceStore {
  const initial = createInitialFinanceStore();
  saveFinanceStore(initial);
  return initial;
}
