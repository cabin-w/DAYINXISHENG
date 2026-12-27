import type { AestheticReport } from '../types/report';
import type { AppSettings, Theme } from '../types/settings';
import { DEFAULT_SETTINGS } from '../types/settings';
import { isReportLens } from '../content/lenses';

const SETTINGS_KEY = 'earscope.settings.v1';
const REPORT_KEY = 'earscope.report.v1';
const THEME_KEY = 'earscope.theme.v1';
const VIEW_KEY = 'earscope.view.v1';

export type LastView = 'home' | 'report';

function storage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isStorageAvailable(): boolean {
  const store = storage();
  if (!store) return false;
  try {
    const key = 'earscope.storage.test';
    store.setItem(key, '1');
    store.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

function safeGet(key: string): string | null {
  try {
    return storage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): boolean {
  try {
    const store = storage();
    if (!store) return false;
    store.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function safeRemove(key: string): void {
  try {
    storage()?.removeItem(key);
  } catch {
    // Storage can be unavailable in private browsing; nothing else to do.
  }
}

function stringValue(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

export function sanitizeSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_SETTINGS };
  const record = raw as Record<string, unknown>;
  const lens = isReportLens(record.lens) ? record.lens : DEFAULT_SETTINGS.lens;
  const rememberKey = typeof record.rememberKey === 'boolean' ? record.rememberKey : DEFAULT_SETTINGS.rememberKey;
  const providerId = record.providerId === 'openai' ? 'openai' : 'deepseek';
  const providerChanged = record.providerId !== providerId;
  const fallbackBase =
    providerId === 'openai' ? 'https://api.openai.com/v1' : 'https://api.deepseek.com/v1';
  const fallbackModel = providerId === 'openai' ? 'gpt-4o-mini' : 'deepseek-chat';
  return {
    providerId,
    apiBase: providerChanged ? fallbackBase : stringValue(record.apiBase, fallbackBase),
    apiKey: rememberKey ? stringValue(record.apiKey, '') : '',
    model: providerChanged ? fallbackModel : stringValue(record.model, fallbackModel),
    lens,
    rememberKey,
  };
}

export function loadSettings(): AppSettings {
  const raw = safeGet(SETTINGS_KEY);
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Persist settings; the API key is omitted when "remember" is off. */
export function saveSettings(settings: AppSettings): boolean {
  const toStore: AppSettings = {
    ...settings,
    apiKey: settings.rememberKey ? settings.apiKey : '',
  };
  return safeSet(SETTINGS_KEY, JSON.stringify(toStore));
}

export function loadReport(): AestheticReport | null {
  const raw = safeGet(REPORT_KEY);
  if (!raw) return null;
  try {
    const report = JSON.parse(raw) as Partial<AestheticReport> | null;
    if (
      !report ||
      typeof report !== 'object' ||
      !report.meta ||
      typeof report.meta.title !== 'string' ||
      typeof report.meta.generatedAt !== 'string' ||
      !report.overview ||
      typeof report.overview !== 'object' ||
      !report.charts ||
      typeof report.charts !== 'object' ||
      !report.aestheticProfile ||
      typeof report.aestheticProfile !== 'object' ||
      !Array.isArray(report.chapters) ||
      !Array.isArray(report.highlights) ||
      !Array.isArray(report.blindSpots) ||
      !report.closing ||
      typeof report.finalReview !== 'string'
    ) {
      return null;
    }
    return report as AestheticReport;
  } catch {
    return null;
  }
}

export function saveReport(report: AestheticReport): boolean {
  try {
    return safeSet(REPORT_KEY, JSON.stringify(report));
  } catch {
    return false;
  }
}

export function clearReport(): void {
  safeRemove(REPORT_KEY);
}

export function loadTheme(): Theme {
  return safeGet(THEME_KEY) === 'dark' ? 'dark' : 'light';
}

export function saveTheme(theme: Theme): void {
  safeSet(THEME_KEY, theme);
}

export function loadLastView(): LastView {
  return safeGet(VIEW_KEY) === 'report' ? 'report' : 'home';
}

export function saveLastView(view: LastView): void {
  safeSet(VIEW_KEY, view);
}

export function clearAllLocalData(): void {
  safeRemove(SETTINGS_KEY);
  safeRemove(REPORT_KEY);
  safeRemove(THEME_KEY);
  safeRemove(VIEW_KEY);
}
