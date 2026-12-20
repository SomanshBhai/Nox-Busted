// serverSetup.js — one-click server skeleton for the all-rounder bot.
// Used by /setup (buttons: self / both / partner-only / cancel).
import {
  ChannelType,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} from 'discord.js';
import { logger } from './logger.js';
import { getWelcomeConfig, updateWelcomeConfig } from './database.js';
import { createEmbed } from './embeds.js';
import botConfigDefault, { getColor } from '../config/bot.js';
import { getGuildConfig, setGuildConfig } from '../services/config/guildConfig.js';
import {
  getServerCounters,
  saveServerCounters,
  updateCounter,
  getCounterBaseName,
} from '../services/serverstatsService.js';
import { initializeJoinToCreate } from '../services/joinToCreateService.js';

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

async function ensureCategoryByName(guild, name, match) {
  const existing = guild.channels.cache.find(
    (c) => c.type === ChannelType.GuildCategory && c.name.toLowerCase().includes(match),
  );
  if (existing) return { channel: existing, created: false };
  const channel = await guild.channels.create({
    name,
    type: ChannelType.GuildCategory,
    reason: 'ItzNox /setup',
  });
  return { channel, created: true };
}

async function setupTicketPanel(client, guild, panelChannel, themeKey) {
  const existingConfig = await getGuildConfig(client, guild.id);
  if (existingConfig?.ticketPanelChannelId && guild.channels.cache.has(existingConfig.ticketPanelChannelId)) {
    return `✔️ Ticket system already set up (panel in <#${existingConfig.ticketPanelChannelId}>)`;
  }
  const minimal = themeKey === 'minimal';
  const ticketCat = await ensureCategoryByName(guild, minimal ? 'Tickets' : '🎫｜Tickets', 'ticket');
  const closedCat = await ensureCategoryByName(guild, minimal ? 'Closed Tickets' : '🔒｜Closed Tickets', 'closed');
  const panelMessage = 'Click the button below to create a support ticket.';
  const embed = createEmbed({
    title: 'Support Tickets',
    description: panelMessage,
    color: getColor('info'),
  });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('create_ticket')
      .setLabel('Create Ticket')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('🎫'),
  );
  const sentPanel = await panelChannel.send({ embeds: [embed], components: [row] });
  const cfg = await getGuildConfig(client, guild.id);
  cfg.ticketCategoryId = ticketCat.channel.id;
  cfg.ticketClosedCategoryId = closedCat.channel.id;
  cfg.ticketStaffRoleId = null;
  cfg.ticketPanelChannelId = panelChannel.id;
  cfg.ticketPanelMessageId = sentPanel?.id || null;
  cfg.ticketPanelMessage = panelMessage;
  cfg.ticketButtonLabel = 'Create Ticket';
  cfg.maxTicketsPerUser = 3;
  cfg.dmOnClose = true;
  await setGuildConfig(client, guild.id, cfg);
  return `✅ Ticket system configured — panel posted in ${panelChannel.toString()} (set staff role with \`/ticket dashboard\`)`;
}

async function setupVerificationPanel(client, guild, channel) {
  const cfg = await getGuildConfig(client, guild.id);
  if (cfg.verification?.enabled && cfg.verification?.channelId && guild.channels.cache.has(cfg.verification.channelId)) {
    return '✔️ Verification system already set up';
  }
  const welcomeConfig = await getWelcomeConfig(client, guild.id);
  const conflict =
    Boolean(cfg.verification?.autoVerify?.enabled) ||
    Boolean(cfg.autoRole) ||
    (Array.isArray(welcomeConfig.roleIds) && welcomeConfig.roleIds.length > 0);
  if (conflict) {
    return '⚠️ Verification skipped — AutoVerify/AutoRole is configured (they conflict). Run `/verification setup` manually if needed.';
  }
  let role = guild.roles.cache.find((r) => r.name.toLowerCase().includes('verified'));
  if (!role) {
    role = await guild.roles.create({
      name: '✅ Verified',
      color: 0x57f287,
      mentionable: false,
      reason: 'ItzNox /setup verification',
    });
  }
  const botTop = guild.members.me?.roles.highest.position ?? 0;
  if (isRoleNotBelowBot(role, botTop)) return '⚠️ Verification skipped — verified role is not below my role.';
  const message = botConfigDefault.verification?.defaultMessage || 'Click the button below to verify yourself!';
  const buttonText = botConfigDefault.verification?.defaultButtonText || 'Verify';
  const embed = createEmbed({ title: 'Server Verification', description: message, color: getColor('success') });
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('verify_user')
      .setLabel(buttonText)
      .setStyle(ButtonStyle.Success)
      .setEmoji('✅'),
  );
  const sent = await channel.send({ embeds: [embed], components: [row] });
  cfg.verification = {
    enabled: true,
    channelId: channel.id,
    messageId: sent.id,
    roleId: role.id,
    message,
    buttonText,
  };
  await setGuildConfig(client, guild.id, cfg);
  return `✅ Verification configured — panel in ${channel.toString()} with role ${role.toString()}`;
}

function isRoleNotBelowBot(role, botTopPosition) {
  return role.position >= botTopPosition;
}

async function setupStatsCounter(client, guild, category) {
  const counters = (await getServerCounters(client, guild.id)) || [];
  const existing = counters.find((c) => c.type === 'members');
  if (existing) {
    const ch = guild.channels.cache.get(existing.channelId);
    return ch ? `✔️ Member counter already set up (${ch.toString()})` : '✔️ Member counter already configured';
  }
  const channel = await guild.channels.create({
    name: getCounterBaseName('members'),
    type: ChannelType.GuildVoice,
    parent: category.id,
    reason: 'ItzNox /setup server stats',
  });
  const newCounter = {
    id: Date.now().toString(),
    type: 'members',
    channelId: channel.id,
    guildId: guild.id,
    createdAt: new Date().toISOString(),
    enabled: true,
  };
  counters.push(newCounter);
  const saved = await saveServerCounters(client, guild.id, counters);
  if (!saved) {
    await channel.delete('Counter creation failed during save').catch(() => null);
    throw new Error('Could not save counter data.');
  }
  await updateCounter(client, guild, newCounter).catch(() => {});
  return `✅ Server stats counter created (${channel.toString()})`;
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

  // Birthday announcements -> welcome channel (only if unset)
  try {
    const cfg = await getGuildConfig(client, guild.id);
    if (!cfg.birthdayChannelId) {
      cfg.birthdayChannelId = welcome.channel.id;
      await setGuildConfig(client, guild.id, cfg);
      lines.push(`✅ Birthday announcements set to ${welcome.channel.toString()}`);
    } else {
      lines.push('✔️ Birthday channel already set');
    }
  } catch (error) {
    logger.warn('Setup: birthday channel failed:', error.message);
    lines.push('⚠️ Could not set birthday channel — run `/birthday setchannel`.');
  }

  // Ticket panel (only if not already configured)
  try {
    lines.push(await setupTicketPanel(client, guild, tickets.channel, themeKey));
  } catch (error) {
    logger.warn('Setup: ticket panel failed:', error.message);
    lines.push('⚠️ Ticket panel setup failed — run `/ticket setup`.');
  }

  // Verification panel in the welcome channel
  try {
    lines.push(await setupVerificationPanel(client, guild, welcome.channel));
  } catch (error) {
    logger.warn('Setup: verification panel failed:', error.message);
    lines.push('⚠️ Verification setup failed — run `/verification setup`.');
  }

  // Server stats member counter
  try {
    lines.push(await setupStatsCounter(client, guild, category.channel));
  } catch (error) {
    logger.warn('Setup: server stats counter failed:', error.message);
    lines.push('⚠️ Server stats counter failed — run `/serverstats create`.');
  }

  // Join-to-Create hub voice channel
  try {
    const hub = await ensureChannel(
      guild,
      category.channel,
      themeKey === 'minimal' ? 'join-to-create' : '🎙️Join to Create',
      ChannelType.GuildVoice,
      'join',
    );
    if (hub.created) lines.push(`✅ Created 🔊 ${hub.channel.name}`);
    try {
      await initializeJoinToCreate(client, guild.id, hub.channel.id, {});
      lines.push(`✅ Join-to-Create configured — join ${hub.channel.toString()} to get your own voice channel`);
    } catch (error) {
      lines.push(
        String(error.message || '').toLowerCase().includes('already')
          ? '✔️ Join-to-Create already configured'
          : '⚠️ Join-to-Create registration failed — run `/jointocreate setup`.',
      );
    }
  } catch (error) {
    logger.warn('Setup: join-to-create failed:', error.message);
    lines.push('⚠️ Join-to-Create setup failed — run `/jointocreate setup`.');
  }

  // 24/7 music mode persisted (bot stays in voice between songs)
  try {
    const cfg = await getGuildConfig(client, guild.id);
    if (cfg.music24Seven !== true) {
      cfg.music24Seven = true;
      await setGuildConfig(client, guild.id, cfg);
    }
    lines.push('✅ 24/7 music mode enabled — the bot stays in voice between songs');
  } catch (error) {
    logger.warn('Setup: 24/7 music mode failed:', error.message);
    lines.push('⚠️ Could not enable 24/7 music mode — toggle it with `/music 247`.');
  }

  lines.push('✅ Leveling is enabled by default — level-up cards post in your system channel.');
  return lines;
}
