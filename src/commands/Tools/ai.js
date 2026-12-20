import { SlashCommandBuilder, EmbedBuilder, MessageFlags } from 'discord.js';
import { logger } from '../../utils/logger.js';
import {
  AI_FREE_DAILY_LIMIT,
  AI_KEY_GUIDE,
  AI_PROVIDERS,
  AI_SYSTEM_PROMPT,
  chatWithAI,
  chatWithAIFallback,
  getBotAiConfig,
  getFallbackConfigs,
  maskApiKey,
  normalizeProvider,
} from '../../utils/aiClient.js';
import { createEmbed } from '../../utils/embeds.js';

// Fallback store when client.db is unavailable (in-memory only).
const memStore = new Map();

async function dbGet(client, key) {
  try {
    if (client?.db?.get) {
      const value = await client.db.get(key);
      if (value !== undefined && value !== null) return value;
    }
  } catch { /* fall through to memory */ }
  return memStore.has(key) ? memStore.get(key) : null;
}

async function dbSet(client, key, value) {
  if (value === null || value === undefined) memStore.delete(key);
  else memStore.set(key, value);
  try {
    if (client?.db?.set) await client.db.set(key, value);
  } catch { /* memory copy already stored */ }
}

function todayKeyPart() {
  return new Date().toISOString().slice(0, 10);
}

function parseUserKeyRecord(raw) {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch { return { key: raw, provider: null }; }
  }
  return raw;
}

export default {
  data: new SlashCommandBuilder()
    .setName('ai')
    .setDescription('Chat with AI (5 free chats/day, or bring your own API key)')
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub
        .setName('chat')
        .setDescription('Ask the AI something')
        .addStringOption((opt) =>
          opt.setName('message').setDescription('What do you want to ask?').setRequired(true).setMaxLength(1000),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('setkey')
        .setDescription('Save your own API key for unlimited AI chat (private reply)')
        .addStringOption((opt) =>
          opt.setName('key').setDescription('Your API key (e.g. Groq gsk_...)').setRequired(true),
        )
        .addStringOption((opt) => {
          opt
            .setName('provider')
            .setDescription('Key provider (default: bot provider)')
            .setRequired(false);
          for (const p of AI_PROVIDERS) opt.addChoices({ name: p, value: p });
          return opt;
        }),
    )
    .addSubcommand((sub) =>
      sub.setName('removekey').setDescription('Delete your saved API key'),
    )
    .addSubcommand((sub) =>
      sub.setName('usage').setDescription('See your remaining free AI chats today'),
    )
    .addSubcommand((sub) =>
      sub.setName('guide').setDescription('How to get your own free API key'),
    ),
  category: 'Tools',

  async execute(interaction, config, client) {
    const sub = interaction.options.getSubcommand();
    const userId = interaction.user.id;
    const guildId = interaction.guildId;

    if (sub === 'guide') {
      const embed = createEmbed({
        title: 'AI Key Guide',
        description: AI_KEY_GUIDE,
        color: 'primary',
      });
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === 'setkey') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const key = interaction.options.getString('key', true).trim();
      const provider = normalizeProvider(interaction.options.getString('provider') || undefined);
      if (key.length < 10) {
        await interaction.editReply('That does not look like an API key. Run `/ai guide` and try again.');
        return;
      }
      await dbSet(client, `ai:userkey:${userId}`, { key, provider });
      await interaction.editReply(
        `✅ Saved your ${provider} API key (${maskApiKey(key)}). Your AI chat is now unlimited with your own key. Run \`/ai removekey\` anytime to delete it.`,
      );
      return;
    }

    if (sub === 'removekey') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      await dbSet(client, `ai:userkey:${userId}`, null);
      await interaction.editReply('🗑️ Your saved API key has been deleted. You are back on the free 5 chats/day bot key.');
      return;
    }

    if (sub === 'usage') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const record = parseUserKeyRecord(await dbGet(client, `ai:userkey:${userId}`));
      if (record?.key) {
        await interaction.editReply(`🔑 You are using your own ${normalizeProvider(record.provider)} key (${maskApiKey(record.key)}) — **unlimited** chats.`);
        return;
      }
      const used = Number((await dbGet(client, `ai:usage:${guildId}:${userId}:${todayKeyPart()}`)) || 0);
      const left = Math.max(0, AI_FREE_DAILY_LIMIT - used);
      await interaction.editReply(`🤖 Free AI chats today: **${left} remaining** (used ${used}/${AI_FREE_DAILY_LIMIT}). Run \`/ai guide\` to bring your own key for unlimited chat.`);
      return;
    }

    if (sub === 'chat') {
      await interaction.deferReply();
      const message = interaction.options.getString('message', true).trim();
      const record = parseUserKeyRecord(await dbGet(client, `ai:userkey:${userId}`));
      const botConfig = getBotAiConfig();

      let apiKey;
      let provider;
      let usingOwnKey = false;
      if (record?.key) {
        apiKey = record.key;
        provider = normalizeProvider(record.provider);
        usingOwnKey = true;
      } else {
        apiKey = botConfig.apiKey;
        provider = botConfig.provider;
      }

      if (!apiKey) {
        await interaction.editReply(
          '🤖 AI is not configured with a bot API key on this server yet. Run `/ai guide` to add your own free key with `/ai setkey`.',
        );
        return;
      }

      const usageKey = `ai:usage:${guildId}:${userId}:${todayKeyPart()}`;
      let used = 0;
      if (!usingOwnKey) {
        used = Number((await dbGet(client, usageKey)) || 0);
        if (used >= AI_FREE_DAILY_LIMIT) {
          await interaction.editReply(
            `⏳ You have used all **${AI_FREE_DAILY_LIMIT} free AI chats today**. They reset tomorrow — or run \`/ai guide\` and bring your own API key for unlimited chat.`,
          );
          return;
        }
      }

      try {
        // Own key: single attempt. Bot key: primary, then fallback keys
        // from other providers (AI_KEY_* in .env) until one answers.
        const answer = usingOwnKey
          ? await chatWithAI({
              apiKey,
              provider,
              model: undefined,
              message,
              systemPrompt: AI_SYSTEM_PROMPT,
            })
          : await chatWithAIFallback(
              [botConfig, ...getFallbackConfigs()].filter(
                (c, i, arr) =>
                  arr.findIndex((x) => x.provider === c.provider && x.apiKey === c.apiKey) === i,
              ),
              message,
              AI_SYSTEM_PROMPT,
            );
        if (!usingOwnKey) {
          await dbSet(client, usageKey, used + 1);
        }
        await interaction.editReply({
          content: answer.length > 1900 ? `${answer.slice(0, 1897)}…` : answer,
          allowedMentions: { parse: [] },
        });
      } catch (error) {
        logger.warn('AI chat failed:', error.message);
        await interaction.editReply(
          '🤖 Sorry, the AI provider could not answer right now. Please try again in a bit.',
        );
      }
      return;
    }

    await interaction.reply({
      embeds: [new EmbedBuilder().setDescription('Unknown AI subcommand.')],
      flags: MessageFlags.Ephemeral,
    });
  },
};
