import type { ProviderId } from '../types/settings';

export interface ProviderPreset {
  id: ProviderId;
  name: string;
  shortName: string;
  apiBase: string;
  defaultModel: string;
  note: string;
}

/**
 * Deliberately just two providers. The model is fixed per provider: the
 * settings UI only asks for an API key, with no model-name field.
 */
export const PROVIDERS: ProviderPreset[] = [
  {
    id: 'deepseek',
    name: 'DeepSeek',
    shortName: 'DeepSeek',
    apiBase: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    note: '官方 API · 浏览器直连',
  },
  {
    id: 'openai',
    name: 'OpenAI API',
    shortName: 'OpenAI',
    apiBase: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    note: '官方 API · 需可访问且允许浏览器跨域',
  },
];

export function getProvider(id: string): ProviderPreset {
  return PROVIDERS.find((provider) => provider.id === id) ?? PROVIDERS[0];
}

export function providerName(id: string): string {
  return getProvider(id).shortName;
}
