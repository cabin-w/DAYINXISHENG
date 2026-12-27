import type { ReportLens } from './report';

export type Theme = 'light' | 'dark';

export type SettingsSection = 'parser' | 'llm' | 'lens' | 'prompt' | 'data';

export type ProviderId = 'deepseek' | 'openai';

export interface AppSettings {
  /** Kept only for reading old localStorage snapshots; the new UI never shows it. */
  parserUrl?: string;
  providerId: ProviderId | string;
  apiBase: string;
  apiKey: string;
  model: string;
  lens: ReportLens;
  rememberKey: boolean;
}

export const DEFAULT_SETTINGS: AppSettings = {
  providerId: 'deepseek',
  apiBase: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
  lens: 'balanced',
  rememberKey: true,
};
