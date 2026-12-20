// serverSetup.js — one-click server skeleton for the all-rounder bot.
// Used by /setup (buttons: self / both / partner-only / cancel).
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { logger } from './logger.js';
import { getWelcomeConfig, updateWelcomeConfig } from './database.js';

export const SETUP_THEMES = {
  dark: {
    label: 'Dark Duo',
    category: '🎮 ItzNox',
    welcome: '👋welcome',
    tickets: '🎫tickets',
    music: '🎵Music Lounge',
    general: '💬general-chat',
  },
  red: {
    label: 'Shield Red',
    category: '🛡️ ItzNox',
    welcome: '🛡️welcome',
    tickets: '🎫tickets',
    music: '🎵Music Lounge',
    general: '💬general-chat',
  },
  minimal: {
    label: 'Clean Minimal',
    category: 'ItzNox',
    welcome: 'welcome',
    tickets: 'tickets',
    music: 'music-lounge',
    general: 'general-chat',
  },
};

async function ensureCategory(guild, theme) {
  // Reuse an existing Nox category regardless of its theme prefix.
  const existing = guild.channels.cache.find(
    (c) => c.type === ChannelType.GuildCategory && (c.name.toLowerCase().includes('nox busted') || c.name.toLowerCase().includes('itznox')),
  );
  if (existing) return { channel: existing, created: false };
  const channel = await guild.channels.create({
    name: theme.category,
    type: ChannelType.GuildCategory,
    reason: 'ItzNox /setup',
  });
  return { channel, created: true };
}

async function ensureChannel(guild, category, name, type, matchText) {
  const existing = guild.channels.cache.find(
    (c) => c.type === type && c.parentId === category.id && c.name.toLowerCase().includes(matchText),
  ) || guild.channels.cache.find(
    (c) => c.type === type && c.name.toLowerCase().includes(matchText),
  );
  if (existing) return { channel: existing, created: false };
  const channel = await guild.channels.create({
    name,
    type,
    parent: category.id,
    reason: 'ItzNox /setup',
  });
  return { channel, created: true };
}

/**
 * Create the all-rounder server skeleton (idempotent) and enable the
 * welcome system pointing at the welcome channel.
 * Returns human-readable summary lines.
 */
export async function runAllrounderSetup(client, guild, themeKey = 'dark') {
  const theme = SETUP_THEMES[themeKey] || SETUP_THEMES.dark;
  const lines = [];
  if (!guild.members.me?.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return ['⚠️ I need the **Manage Channels** permission to set up channels automatically.'];
  }

  try {
    if (client?.db?.set) await client.db.set(`setup:theme:${guild.id}`, themeKey);
  } catch { /* theme label is cosmetic; ignore storage failures */ }
  lines.push(`🎨 Theme: **${theme.label}** (saved for this server)`);

  const category = await ensureCategory(guild, theme);
  lines.push(`${category.created ? '✅ Created' : '✔️ Found'} category **${category.channel.name}**`);

  // Existing channels are reused (matched by core name, any prefix);
  // missing ones are created with the chosen theme's naming.
  const welcome = await ensureChannel(guild, category.channel, theme.welcome, ChannelType.GuildText, 'welcome');
  lines.push(`${welcome.created ? '✅ Created' : '✔️ Found'} #${welcome.channel.name}`);

  const tickets = await ensureChannel(guild, category.channel, theme.tickets, ChannelType.GuildText, 'ticket');
  lines.push(`${tickets.created ? '✅ Created' : '✔️ Found'} #${tickets.channel.name}`);

  const music = await ensureChannel(guild, category.channel, theme.music, ChannelType.GuildVoice, 'music');
  lines.push(`${music.created ? '✅ Created' : '✔️ Found'} 🔊 ${music.channel.name}`);

  const general = await ensureChannel(guild, category.channel, theme.general, ChannelType.GuildText, 'general');
  lines.push(`${general.created ? '✅ Created' : '✔️ Found'} #${general.channel.name}`);

  try {
    const welcomeConfig = await getWelcomeConfig(client, guild.id);
    const needsChannel =
      !welcomeConfig.channelId || !guild.channels.cache.has(welcomeConfig.channelId);
    await updateWelcomeConfig(client, guild.id, {
      enabled: true,
      channelId: needsChannel ? welcome.channel.id : welcomeConfig.channelId,
    });
    lines.push(`✅ Welcome system **enabled** in ${welcome.channel.toString()}`);
  } catch (error) {
    logger.warn('Setup: could not enable welcome system:', error.message);
    lines.push('⚠️ Could not enable the welcome system automatically — run `/welcome` to configure it.');
  }

  lines.push('✅ Leveling is enabled by default — level-up cards post in your system channel.');
  lines.push('🎫 Use `/ticket` in the tickets channel to set up support tickets.');
  return lines;
}
