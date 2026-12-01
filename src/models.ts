import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type { generateText } from 'ai';
import { createOllama } from 'ollama-ai-provider-v2';

import { loadLocalEnv } from './env.js';

export type AppModel = Parameters<typeof generateText>[0]['model'];
export type ModelProfile = 'cloud' | 'local';
export type ModelRole = 'analyzer' | 'refactorer' | 'verifier';

export interface ModelDescriptor {
  readonly role: ModelRole;
  readonly profile: ModelProfile;
  readonly family: 'google' | 'ollama';
  readonly modelId: string;
  readonly isFreeTier: boolean;
}

export function getModelDescriptor(role: ModelRole, profile: ModelProfile): ModelDescriptor {
  loadLocalEnv();
  const cloudModel = process.env.CLOUD_MODEL || 'gemini-3.5-flash-lite';
  const localModel = process.env.LOCAL_MODEL || 'qwen3:4b';

  // Крос-модельна ізоляція: у хмарному профілі верифікатор працює на іншій родині (локальна Ollama)
  if (role === 'verifier' && profile === 'cloud') {
    return {
      role,
      profile: 'local',
      family: 'ollama',
      modelId: localModel,
      isFreeTier: true,
    };
  }
  if (profile === 'local') {
    return {
      role,
      profile: 'local',
      family: 'ollama',
      modelId: localModel,
      isFreeTier: true,
    };
  }
  return {
    role,
    profile: 'cloud',
    family: 'google',
    modelId: cloudModel,
    isFreeTier: true,
  };
}

export function createModelForRole(role: ModelRole, profile: ModelProfile): {
  model: AppModel;
  descriptor: ModelDescriptor;
} {
  loadLocalEnv();
  const descriptor = getModelDescriptor(role, profile);

  if (descriptor.family === 'ollama') {
    const baseURL = process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434/api';
    const ollama = createOllama({ baseURL });
    return { model: ollama(descriptor.modelId), descriptor };
  }

  const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('Відсутній GEMINI_API_KEY / GOOGLE_GENERATIVE_AI_API_KEY у середовищі або .env.local');
  }
  const google = createGoogleGenerativeAI({ apiKey });
  return { model: google(descriptor.modelId), descriptor };
}
