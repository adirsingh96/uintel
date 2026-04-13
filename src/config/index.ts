/**
 * Persistent config using chrome.storage.local.
 * Replaces expo-secure-store from the mobile app.
 * API keys are stored locally on the device — never synced to the cloud.
 */
import { useState, useEffect } from 'react';

export interface AppConfig {
  chatProvider: 'anthropic' | 'openai';
  chatModel: string;
  chatApiKey: string;
  embeddingApiKey: string;
  hasData: boolean;
}

const DEFAULTS: AppConfig = {
  chatProvider: 'anthropic',
  chatModel: 'claude-opus-4-6',
  chatApiKey: '',
  embeddingApiKey: '',
  hasData: false,
};

const CONFIG_KEY = 'uintel_config';

export async function loadConfig(): Promise<AppConfig> {
  try {
    const result = await chrome.storage.local.get(CONFIG_KEY);
    if (!result[CONFIG_KEY]) return { ...DEFAULTS };
    return { ...DEFAULTS, ...result[CONFIG_KEY] };
  } catch {
    return { ...DEFAULTS };
  }
}

export async function saveConfig(config: Partial<AppConfig>): Promise<void> {
  const current = await loadConfig();
  const updated = { ...current, ...config };
  await chrome.storage.local.set({ [CONFIG_KEY]: updated });
}

export function useConfig() {
  const [config, setConfig] = useState<AppConfig>(DEFAULTS);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadConfig().then((c) => {
      setConfig(c);
      setLoading(false);
    });
  }, []);

  const update = async (partial: Partial<AppConfig>) => {
    await saveConfig(partial);
    const next = await loadConfig();
    setConfig(next);
  };

  return { config, loading, update };
}
