// aiClient.js — OpenAI-compatible chat calls for /ai (Groq default).
// The bot's own key comes from AI_API_KEY in .env. Users may instead store
// their own key with /ai setkey (used instead of the bot key, unlimited).

const PROVIDERS = {
  groq: {
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    // Cheap/fast chat model (low token burn); override with AI_MODEL.
    defaultModel: 'openai/gpt-oss-20b',
    // Same-key fallback models, tried when the primary model fails,
    // before moving on to the next provider candidate.
    fallbackModels: ['qwen/qwen3.8-27b'],
    label: 'Groq',
  },
  google: {
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    defaultModel: 'gemini-3.5-flash-lite',
    fallbackModels: ['gemini-3.1-flash-lite'],
    label: 'Google AI Studio',
  },
  mistral: {
    endpoint: 'https://api.mistral.ai/v1/chat/completions',
    defaultModel: 'ministral-8b-latest',
    fallbackModels: ['mistral-small-latest'],
    label: 'Mistral',
  },
  nvidia: {
    endpoint: 'https://integrate.api.nvidia.com/v1/chat/completions',
    defaultModel: 'qwen/qwen4-35b-a3b',
    fallbackModels: [],
    label: 'NVIDIA NIM',
  },
  openrouter: {
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'openrouter/free',
    fallbackModels: ['google/gemma-4-31b-it:free'],
    label: 'OpenRouter',
  },
  // Extra free-tier providers (live-verified endpoints + model IDs).
  cerebras: {
    endpoint: 'https://api.cerebras.ai/v1/chat/completions',
    defaultModel: 'gpt-oss-120b',
    fallbackModels: ['qwen-3.8-27b'],
    label: 'Cerebras',
  },
  sambanova: {
    endpoint: 'https://api.sambanova.ai/v1/chat/completions',
    defaultModel: 'gemma-4-31B-it',
    fallbackModels: ['gpt-oss-120b', 'MiniMax-M3.1-Flash'],
    label: 'SambaNova',
  },
  zai: {
    endpoint: 'https://api.z.ai/api/paas/v4/chat/completions',
    defaultModel: 'glm-5.3-flash',
    fallbackModels: ['glm-5.3-flashx'],
    label: 'Z.ai',
  },
  chutes: {
    endpoint: 'https://llm.chutes.ai/v1/chat/completions',
    defaultModel: 'Qwen/Qwen3.8-27B-TEE',
    fallbackModels: ['google/gemma-4-26B-A4B-it-TEE'],
    label: 'Chutes',
  },
  kilo: {
    endpoint: 'https://api.kilo.ai/api/gateway/chat/completions',
    defaultModel: 'kilo-auto/free',
    fallbackModels: ['nvidia/nemotron-3.5-super-vl:free', 'nvidia/nemotron-3.5-lightning:free'],
    label: 'Kilo Gateway',
  },
  // Cloudflare Workers AI (OpenAI-compatible). Needs BOTH the API token
  // (AI_KEY_CLOUDFLARE) and the account id (CLOUDFLARE_ACCOUNT_ID).
  cloudflare: {
    endpoint: 'https://api.cloudflare.com/client/v4/accounts/{account}/ai/v1/chat/completions',
    defaultModel: '@cf/qwen/qwen3.8-27b',
    fallbackModels: ['@cf/openai/gpt-oss-20b'],
    label: 'Cloudflare Workers AI',
    requiresAccountId: true,
  },
};

// Some providers need an extra id in their endpoint (Cloudflare's account).
function endpointFor(config) {
  if (!config.endpoint.includes('{account}')) return config.endpoint;
  const account = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
  return config.endpoint.replace('{account}', account);
}

function missingProviderSetup(p) {
  const config = PROVIDERS[p];
  if (config?.requiresAccountId && !(process.env.CLOUDFLARE_ACCOUNT_ID || '').trim()) {
    return 'Missing CLOUDFLARE_ACCOUNT_ID.';
  }
  return null;
}

export const AI_PROVIDERS = Object.keys(PROVIDERS);
export const AI_FREE_DAILY_LIMIT = Number(process.env.AI_FREE_DAILY_LIMIT || 5) || 5;

export function normalizeProvider(provider) {
  const key = String(provider || '').trim().toLowerCase();
  return PROVIDERS[key] ? key : 'groq';
}

export function getBotAiConfig() {
  const provider = normalizeProvider(process.env.AI_PROVIDER);
  return {
    provider,
    apiKey: (process.env.AI_API_KEY || '').trim(),
    model: (process.env.AI_MODEL || '').trim() || PROVIDERS[provider].defaultModel,
    label: PROVIDERS[provider].label,
  };
}

// Fallback bot keys: AI_KEY_GROQ / AI_KEY_GOOGLE / AI_KEY_MISTRAL /
// AI_KEY_NVIDIA / AI_KEY_OPENROUTER in .env. Tried in order when the
// primary provider/key fails (rate-limited, invalid, model gone, ...).
export function getFallbackConfigs() {
  const out = [];
  for (const p of AI_PROVIDERS) {
    const key = (process.env[`AI_KEY_${p.toUpperCase()}`] || '').trim();
    // Skip providers that still need an extra id (Cloudflare account).
    if (key && !missingProviderSetup(p)) {
      out.push({
        provider: p,
        apiKey: key,
        model: PROVIDERS[p].defaultModel,
        label: PROVIDERS[p].label,
      });
    }
  }
  return out;
}

export async function chatWithAIFallback(candidates, message, systemPrompt, options = {}) {
  let lastError = null;
  for (const c of candidates) {
    try {
      // chatWithAI tries this candidate's primary model, then its
      // per-provider fallback models (same key), and only raises once
      // every model for the candidate has failed.
      return await chatWithAI({
        apiKey: c.apiKey,
        provider: c.provider,
        model: c.model,
        message,
        systemPrompt,
        maxTokens: options.maxTokens,
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('No AI provider configured.');
}

// Models to try for one provider candidate, in order: the chosen primary
// (explicit model arg — e.g. the AI_MODEL override on the primary
// provider's bot config — or the provider default), followed by that
// provider's fallback models. Duplicates are skipped.
function modelsForProvider(provider, model) {
  const config = PROVIDERS[normalizeProvider(provider)];
  const primary = (model || '').trim() || config.defaultModel;
  const models = [primary];
  for (const m of config.fallbackModels || []) {
    if (m && m !== primary) models.push(m);
  }
  return models;
}

export function maskApiKey(key) {
  const k = String(key || '');
  return k.length > 4 ? `••••${k.slice(-4)}` : '••••';
}

export async function chatWithAI({ apiKey, provider, model, message, systemPrompt, maxTokens }) {
  const p = normalizeProvider(provider);
  if (!apiKey) throw new Error('No API key configured.');

  // Try the primary model, then this provider's fallback models (same
  // key); only raise after every model for this candidate has failed.
  let lastError = null;
  for (const m of modelsForProvider(p, model)) {
    try {
      return await callProviderModel({ apiKey, provider: p, model: m, message, systemPrompt, maxTokens });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('No API key configured.');
}

// Single chat attempt against one provider with one explicit model.
async function callProviderModel({ apiKey, provider, model, message, systemPrompt, maxTokens }) {
  const config = PROVIDERS[provider];
  const chosenModel = model;
  const tokenBudget = Math.min(4000, Math.max(60, Number(maxTokens) || 600));
  const setupIssue = missingProviderSetup(provider);
  if (setupIssue) throw new Error(`${config.label}: ${setupIssue}`);

  const res = await fetch(endpointFor(config), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      // Explicit UA: some provider edges (Cloudflare) reject default UAs.
      'User-Agent': 'ItzNox/1.0 (Discord bot; +https://github.com/SomanshBhai/Nox-Busted)',
    },
    body: JSON.stringify({
      model: chosenModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: message },
      ],
      max_tokens: tokenBudget,
      temperature: 0.7,
    }),
    signal: AbortSignal.timeout(30000),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`${config.label} API error (HTTP ${res.status}): ${body.slice(0, 200)}`);
  }

  const data = await res.json();
  const answer = data?.choices?.[0]?.message?.content?.trim();
  if (!answer) throw new Error(`${config.label} returned an empty answer.`);
  return answer;
}

export const AI_SYSTEM_PROMPT =
  'You are ItzNox, a friendly Discord assistant. Answer helpfully and concisely in plain Discord-friendly text. Do not mention being an AI model unless asked.';

export const AI_KEY_GUIDE = [
  '**Get your own free API key (takes 1 minute):**',
  '1. Open **Groq** — https://console.groq.com/',
  '2. Sign up / log in (free).',
  '3. Left menu → **API Keys** → **Create API Key**.',
  '4. Copy the key (starts with `gsk_...`).',
  '5. Run `/ai setkey` here and paste it privately.',
  '',
  'With your own key your AI chat is unlimited (limited only by that provider). Without one, the bot key gives you **5 free chats per day**.',
  'Other providers work too — set the provider in `/ai setkey` (Google AI Studio: https://aistudio.google.com/ · Mistral: https://console.mistral.ai/ · NVIDIA: https://build.nvidia.com/ · Cerebras: https://cloud.cerebras.ai/ · SambaNova: https://cloud.sambanova.ai/ · Z.ai: https://z.ai/ · Chutes: https://chutes.ai/ · Kilo: https://kilo.ai/ · Cloudflare Workers AI: https://developers.cloudflare.com/workers-ai/ — also needs CLOUDFLARE_ACCOUNT_ID in .env).',
  '-# Your key is stored only on this bot\'s server and is never shown in chat (only its last 4 characters, masked). Use `/ai removekey` anytime to delete it.',
].join('\n');
