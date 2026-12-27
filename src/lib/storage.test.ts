import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SAMPLE_REPORT } from '../data/sampleReport';
import { DEFAULT_SETTINGS } from '../types/settings';
import {
  clearAllLocalData,
  clearReport,
  isStorageAvailable,
  loadLastView,
  loadReport,
  loadSettings,
  loadTheme,
  sanitizeSettings,
  saveLastView,
  saveReport,
  saveSettings,
  saveTheme,
} from './storage';

class MemoryStorage {
  private readonly map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

let fake: MemoryStorage;

beforeEach(() => {
  fake = new MemoryStorage();
  vi.stubGlobal('window', { localStorage: fake });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('settings persistence', () => {
  it('sanitizes corrupt or unknown fields back to safe defaults', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    const clean = sanitizeSettings({
      providerId: 9,
      apiBase: null,
      apiKey: 'sk-secret',
      model: undefined,
      lens: 'mystery',
      rememberKey: false,
    });
    expect(clean.providerId).toBe('deepseek');
    expect(clean.apiBase).toBe(DEFAULT_SETTINGS.apiBase);
    expect(clean.model).toBe(DEFAULT_SETTINGS.model);
    expect(clean.lens).toBe('balanced');
    expect(clean.rememberKey).toBe(false);
    expect(clean.apiKey).toBe('');
  });

  it('round-trips settings and omits the key when rememberKey is off', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    const withKey = {
      ...DEFAULT_SETTINGS,
      apiBase: 'https://api.deepseek.com/v1',
      apiKey: 'sk-test-123',
      model: 'deepseek-chat',
      lens: 'emotion' as const,
    };
    expect(saveSettings(withKey)).toBe(true);
    expect(loadSettings()).toEqual(withKey);

    const forgetful = { ...withKey, rememberKey: false };
    expect(saveSettings(forgetful)).toBe(true);
    const loaded = loadSettings();
    expect(loaded.rememberKey).toBe(false);
    expect(loaded.apiKey).toBe('');
    expect(fake.getItem('earscope.settings.v1')).not.toContain('sk-test-123');
  });

  it('keeps only DeepSeek / OpenAI providers and repairs legacy provider snapshots', () => {
    expect(
      sanitizeSettings({
        providerId: 'qwen',
        apiBase: 'https://dashscope.aliyuncs.com/v1',
        model: 'qwen-plus',
      }),
    ).toMatchObject({
      providerId: 'deepseek',
      apiBase: 'https://api.deepseek.com/v1',
      model: 'deepseek-chat',
    });
    expect(sanitizeSettings({ providerId: 'openai', apiBase: null })).toMatchObject({
      providerId: 'openai',
      apiBase: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
    });
    expect(sanitizeSettings({ providerId: 'openai', apiBase: 'http://127.0.0.1:4317/v1' })).toMatchObject({
      providerId: 'openai',
      apiBase: 'http://127.0.0.1:4317/v1',
    });
  });

  it('recovers from corrupt JSON', () => {
    fake.setItem('earscope.settings.v1', '{not valid');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe('report, theme and view persistence', () => {
  it('saves and restores the last report', () => {
    expect(loadReport()).toBeNull();
    expect(saveReport(SAMPLE_REPORT)).toBe(true);
    const loaded = loadReport();
    expect(loaded?.meta.title).toBe(SAMPLE_REPORT.meta.title);
    expect(loaded?.chapters).toHaveLength(4);
    expect(loaded?.charts.genres.data.length).toBeGreaterThan(0);
    clearReport();
    expect(loadReport()).toBeNull();
  });

  it('ignores malformed or wrong-shaped stored reports', () => {
    fake.setItem('earscope.report.v1', '{bad json');
    expect(loadReport()).toBeNull();
    fake.setItem('earscope.report.v1', JSON.stringify({ meta: { title: 'x' } }));
    expect(loadReport()).toBeNull();
  });

  it('persists theme and last view', () => {
    expect(loadTheme()).toBe('light');
    saveTheme('dark');
    expect(loadTheme()).toBe('dark');
    expect(loadLastView()).toBe('home');
    saveLastView('report');
    expect(loadLastView()).toBe('report');
  });

  it('clears all app keys without touching foreign storage', () => {
    fake.setItem('someone-else', 'keep');
    saveTheme('dark');
    saveLastView('report');
    saveSettings({ ...DEFAULT_SETTINGS, apiKey: 'sk-secret' });
    saveReport(SAMPLE_REPORT);
    clearAllLocalData();
    expect([...Array(fake.length).keys()].map((index) => fake.key(index))).toEqual(['someone-else']);
  });
});

describe('storage availability', () => {
  it('reports false instead of throwing when localStorage is blocked', () => {
    vi.stubGlobal('window', {
      localStorage: {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
        removeItem: () => {
          throw new Error('blocked');
        },
      },
    });
    expect(isStorageAvailable()).toBe(false);
    expect(saveReport(SAMPLE_REPORT)).toBe(false);
    expect(loadReport()).toBeNull();
  });

  it('works normally with a functioning storage', () => {
    expect(isStorageAvailable()).toBe(true);
  });
});
