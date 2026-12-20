// aiClient.js — OpenAI-compatible chat calls for /ai (Groq default).
// The bot's own key comes from AI_API_KEY in .env. Users may instead store
// their own key with /ai setkey (used instead of the bot key, unlimited).

const PROVIDERS = {
  groq: {
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    // Cheap/fast chat model (low token burn); override with AI_MODEL.
    defaultModel: 'openai/gpt-oss-20b',
    label: 'Groq',
  },
  google: {
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    defaultModel: 'gemini-2.0-flash',
    label: 'Google AI Studio',
  },
  mistral: {
    endpoint: 'https://api.mistral.ai/v1/chat/completions',
    defaultModel: 'mistral-small-latest',
    label: 'Mistral',
  },
  nvidia: {
    endpoint: 'https://integrate.api.nvidia.com/v1/chat/completions',
    defaultModel: 'meta/llama-3.3-70b-instruct',
    label: 'NVIDIA NIM',
  },
  openrouter: {
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    defaultModel: 'meta-llama/llama-3.3-70b-instruct:free',
    label: 'OpenRouter',
  },
};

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
    if (key) {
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

export async function chatWithAIFallback(candidates, message, systemPrompt) {
  let lastError = null;
  for (const c of candidates) {
    try {
      return await chatWithAI({
        apiKey: c.apiKey,
        provider: c.provider,
        model: c.model,
        message,
        systemPrompt,
      });
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('No AI provider configured.');
}

export function maskApiKey(key) {
  const k = String(key || '');
  return k.length > 4 ? `••••${k.slice(-4)}` : '••••';
}

export async function chatWithAI({ apiKey, provider, model, message, systemPrompt }) {
  const p = normalizeProvider(provider);
  const config = PROVIDERS[p];
  const chosenModel = (model || '').trim() || config.defaultModel;
  if (!apiKey) throw new Error('No API key configured.');

  const res = await fetch(config.endpoint, {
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
      max_tokens: 600,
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
  'Other providers work too — set the provider in `/ai setkey` (Google AI Studio: https://aistudio.google.com/ · Mistral: https://console.mistral.ai/ · NVIDIA: https://build.nvidia.com/).',
  '-# Your key is stored only on this bot\'s server and is never shown in chat (only its last 4 characters, masked). Use `/ai removekey` anytime to delete it.',
].join('\n');
