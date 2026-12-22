// leveling.js

import { EmbedBuilder } from 'discord.js';
import { logger } from '../../utils/logger.js';
import { getGuildConfig, setGuildConfig } from '../config/guildConfig.js';
import { ItzNoxError, ErrorTypes } from '../../utils/errorHandler.js';
import { addXp } from './xpSystem.js';
import { getUserLevelKey } from '../../utils/database/keys.js';

const BASE_XP = 100;
const XP_MULTIPLIER = 1.5;
const MAX_LEVEL = 1000;
const MIN_LEVEL = 0;

export const LEVEL_MODES = ['xp', 'messages'];
export const CARD_STYLES = ['default', 'minimal', 'banner'];
export const DEFAULT_ANNOUNCE_MESSAGE = '{user} has leveled up to level {level}!';

function validInt(v, min, max) {
  const n = Number(v);
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
}

/** XP awarded per message as {min,max}; accepts legacy scalar/object/range shapes. */
export function resolveXpPerMessage(cfg = {}) {
  const src = cfg?.xpRange ?? cfg?.xpPerMessage;
  if (typeof src === 'number' && Number.isFinite(src) && src >= 1) return { min: Math.floor(src), max: Math.floor(src) };
  if (src && typeof src === 'object') {
    let min = validInt(src.min, 1, 100000) ?? 15;
    let max = validInt(src.max, 1, 100000) ?? 25;
    if (min > max) [min, max] = [max, min];
    return { min, max };
  }
  return { min: 15, max: 25 };
}

export function resolveCardTheme(cfg = {}) {
  const t = (cfg?.cardTheme && typeof cfg.cardTheme === 'object') ? cfg.cardTheme : {};
  const accentRaw = t.accentColor ?? cfg?.cardAccentColor ?? null;
  const accentColor = typeof accentRaw === 'string' && /^#[0-9a-fA-F]{6}$/.test(accentRaw.trim()) ? accentRaw.trim().toLowerCase() : null;
  const bgRaw = t.backgroundUrl ?? cfg?.cardBackgroundUrl ?? null;
  let backgroundUrl = null;
  if (typeof bgRaw === 'string' && bgRaw.trim()) {
    try { const u = new URL(bgRaw.trim()); if (u.protocol === 'http:' || u.protocol === 'https:') backgroundUrl = u.href.slice(0, 500); } catch { /* invalid -> ignored */ }
  }
  const styleRaw = String(t.style ?? cfg?.cardStyle ?? 'default').toLowerCase();
  const opacityRaw = Number(t.opacity ?? cfg?.cardOpacity ?? 0.55);
  return {
    backgroundUrl,
    accentColor,
    style: CARD_STYLES.includes(styleRaw) ? styleRaw : 'default',
    opacity: Number.isFinite(opacityRaw) ? Math.min(0.95, Math.max(0, opacityRaw)) : 0.55,
  };
}

/** Normalize role rewards (map {level:roleId} or list [{level,roleId}]) to the legacy map shape. */
export function normalizeRoleRewards(input) {
  const out = {};
  if (Array.isArray(input)) {
    for (const e of input) {
      const lvl = validInt(e?.level, 0, MAX_LEVEL);
      if (lvl !== null && typeof e?.roleId === 'string' && e.roleId) out[String(lvl)] = e.roleId;
    }
  } else if (input && typeof input === 'object') {
    for (const [k, v] of Object.entries(input)) {
      const lvl = validInt(k, 0, MAX_LEVEL);
      const roleId = Array.isArray(v) ? v[0] : v;
      if (lvl !== null && typeof roleId === 'string' && roleId) out[String(lvl)] = roleId;
    }
  }
  return out;
}

/**
 * Fill/validate all leveling config keys (additive, backward compatible).
 * announceChannelId is only materialised when explicitly set or derivable from
 * levelUpChannel, so legacy guilds keep the systemChannel fallback; an explicit
 * announceChannelId:null means "no level-up announcement".
 */
export function normalizeLevelingConfig(input) {
  const cfg = (input && typeof input === 'object') ? input : {};
  const out = { ...cfg };
  const range = resolveXpPerMessage(cfg);
  out.xpPerMessage = range;
  out.xpRange = range;
  const cooldown = validInt(cfg.xpCooldownSeconds ?? cfg.xpCooldown, 0, 3600) ?? 20;
  out.xpCooldown = cooldown;
  out.xpCooldownSeconds = cooldown;
  out.enabled = cfg.enabled !== false;
  out.levelMode = LEVEL_MODES.includes(cfg.levelMode) ? cfg.levelMode : 'xp';
  out.messagesNeededPerLevel = validInt(cfg.messagesNeededPerLevel, 1, 100000) ?? 100;
  out.baseXpForLevel = validInt(cfg.baseXpForLevel, 1, 1000000); // null = legacy curve
  const growth = Number(cfg.xpGrowth ?? cfg.xpMultiplierGrowth);
  out.xpGrowth = (cfg.xpGrowth != null || cfg.xpMultiplierGrowth != null) && Number.isFinite(growth) && growth >= 1 && growth <= 5 ? growth : null;
  const mult = Number(cfg.xpMultiplier);
  out.xpMultiplier = Number.isFinite(mult) && mult > 0 ? mult : 1;
  const announceMessage = (typeof cfg.announceMessage === 'string' && cfg.announceMessage.trim())
    ? cfg.announceMessage.slice(0, 500)
    : (typeof cfg.levelUpMessage === 'string' && cfg.levelUpMessage.trim() ? cfg.levelUpMessage.slice(0, 500) : DEFAULT_ANNOUNCE_MESSAGE);
  out.announceMessage = announceMessage;
  out.levelUpMessage = announceMessage;
  if ('announceChannelId' in cfg) out.announceChannelId = cfg.announceChannelId || null;
  else if (cfg.levelUpChannel) out.announceChannelId = cfg.levelUpChannel;
  if ('levelUpChannel' in cfg) out.levelUpChannel = cfg.levelUpChannel || null;
  else out.levelUpChannel = out.announceChannelId ?? null;
  out.announceLevelUp = cfg.announceLevelUp !== false;
  out.ignoredChannels = Array.isArray(cfg.ignoredChannels) ? cfg.ignoredChannels.filter(x => typeof x === 'string') : [];
  out.ignoredRoles = Array.isArray(cfg.ignoredRoles) ? cfg.ignoredRoles.filter(x => typeof x === 'string') : [];
  out.blacklistedUsers = Array.isArray(cfg.blacklistedUsers) ? cfg.blacklistedUsers.filter(x => typeof x === 'string') : [];
  out.roleRewards = normalizeRoleRewards(cfg.roleRewards);
  out.cardTheme = resolveCardTheme(cfg);
  return out;
}

export function getXpForLevel(level, config) {
  if (!Number.isInteger(level) || level < 0 || level > MAX_LEVEL) {
    throw new ItzNoxError(
      `Invalid level: ${level}. Must be between ${MIN_LEVEL} and ${MAX_LEVEL}`,
      ErrorTypes.VALIDATION,
      'The level must be a valid number.'
    );
  }
  if (config) {
    const cfg = normalizeLevelingConfig(config);
    if (cfg.levelMode === 'messages') {
      const { min, max } = resolveXpPerMessage(cfg);
      const effectivePerMessage = ((min + max) / 2) * cfg.xpMultiplier;
      return Math.max(1, Math.round(cfg.messagesNeededPerLevel * effectivePerMessage));
    }
    if (cfg.baseXpForLevel != null || cfg.xpGrowth != null) {
      const base = cfg.baseXpForLevel ?? 100;
      const growth = cfg.xpGrowth ?? 1.5;
      return Math.max(1, Math.round(base * Math.pow(growth, level)));
    }
  }
  return 5 * Math.pow(level, 2) + 50 * level + 50;
}

export function getLevelFromXp(xp, config) {
  if (!Number.isInteger(xp) || xp < 0) {
    throw new ItzNoxError(
      `Invalid XP: ${xp}`,
      ErrorTypes.VALIDATION,
      'XP must be a non-negative number.'
    );
  }

  let level = 0;
  let xpNeeded = 0;
  
  while (xp >= getXpForLevel(level, config) && level < MAX_LEVEL) {
    xpNeeded = getXpForLevel(level, config);
    xp -= xpNeeded;
    level++;
  }
  
  return {
    level: Math.min(level, MAX_LEVEL),
    currentXp: xp,
    xpNeeded: getXpForLevel(Math.min(level, MAX_LEVEL), config)
  };
}

export function calculateTotalXp(level, currentXp = 0, config) {
  let total = currentXp;
  for (let i = 0; i < level; i++) {
    total += getXpForLevel(i, config);
  }
  return total;
}

export async function getLeaderboard(client, guildId, limit = 10) {
  try {
    
    if (!guildId || typeof guildId !== 'string') {
      throw new ItzNoxError(
        'Invalid guild ID',
        ErrorTypes.VALIDATION,
        'Guild ID is required.'
      );
    }

    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      limit = Math.min(Math.max(limit, 1), 100);
    }

    const guild = client.guilds.cache.get(guildId);
    if (!guild) {
      logger.warn(`Guild ${guildId} not found in cache`);
      return [];
    }
    
    const members = await guild.members.fetch().catch(error => {
      logger.error(`Failed to fetch members for guild ${guildId}:`, error);
      return new Map();
    });

    const leaderboard = [];
    
    for (const [userId, member] of members) {
      if (member.user.bot) continue;
      
      const data = await getUserLevelData(client, guildId, userId);
      if (data && (data.totalXp > 0 || data.level > 0)) {
        leaderboard.push({
          userId,
          username: member.user.username,
          discriminator: member.user.discriminator,
          ...data
        });
      }
    }
    
    leaderboard.sort((a, b) => b.totalXp - a.totalXp);
    
    leaderboard.forEach((entry, index) => {
      entry.rank = index + 1;
    });
    
    return leaderboard.slice(0, limit);
    
  } catch (error) {
    logger.error('Error getting leaderboard:', error);
    if (error instanceof ItzNoxError) throw error;
    throw new ItzNoxError(
      `Failed to fetch leaderboard: ${error.message}`,
      ErrorTypes.DATABASE,
      'Could not fetch the leaderboard at this time.'
    );
  }
}

export function createLeaderboardEmbed(leaderboard, guild) {
  const embed = new EmbedBuilder()
    .setTitle(`🏆 ${guild.name} Leaderboard`)
    .setColor('#2ecc71')
    .setTimestamp();
    
  if (!leaderboard || leaderboard.length === 0) {
    embed.setDescription('No users on the leaderboard yet!');
    return embed;
  }
  
  const top3 = leaderboard.slice(0, 3);
  const rest = leaderboard.slice(3);
  
  const top3Text = top3.map((user, index) => {
    const medal = ['🥇', '🥈', '🥉'][index];
    return `${medal} **#${user.rank}** ${user.username} - Level ${user.level} (${user.totalXp} XP)`;
  }).join('\n');
  
  const restText = rest.map(user => {
    return `**#${user.rank}** ${user.username} - Level ${user.level} (${user.totalXp} XP)`;
  }).join('\n');
  
  embed.setDescription(
    `**Top Members**\n${top3Text}${restText ? '\n\n' + restText : ''}`
  );
  
  return embed;
}

export async function getLevelingConfig(client, guildId) {
  try {
    const guildConfig = await getGuildConfig(client, guildId);
    return normalizeLevelingConfig(guildConfig.leveling || {});
  } catch (error) {
    logger.error(`Error getting leveling config for guild ${guildId}:`, error);
    return normalizeLevelingConfig({});
  }
}

export async function getUserLevelData(client, guildId, userId) {
  try {
    if (!guildId || !userId) {
      throw new ItzNoxError(
        'Guild ID and User ID are required',
        ErrorTypes.VALIDATION
      );
    }

    const key = getUserLevelKey(guildId, userId);
    const data = await client.db.get(key);
    
    if (!data) {
      return {
        xp: 0,
        level: 0,
        totalXp: 0,
        lastMessage: 0,
        rank: 0
      };
    }
    
    return {
      xp: Math.max(0, data.xp || 0),
      level: Math.max(0, Math.min(data.level || 0, MAX_LEVEL)),
      totalXp: Math.max(0, data.totalXp || 0),
      lastMessage: data.lastMessage || 0,
      rank: data.rank || 0
    };
  } catch (error) {
    logger.error(`Error getting user level data for ${userId}:`, error);
    if (error instanceof ItzNoxError) throw error;
    throw new ItzNoxError(
      `Failed to fetch user data: ${error.message}`,
      ErrorTypes.DATABASE,
      'Could not fetch level data at this time.'
    );
  }
}

export async function saveUserLevelData(client, guildId, userId, data) {
  try {
    if (!guildId || !userId) {
      throw new ItzNoxError(
        'Guild ID and User ID are required',
        ErrorTypes.VALIDATION
      );
    }

    if (!data || typeof data !== 'object') {
      throw new ItzNoxError(
        'Invalid user level data',
        ErrorTypes.VALIDATION
      );
    }

    const sanitizedData = {
      xp: Math.max(0, Number(data.xp) || 0),
      level: Math.max(0, Math.min(Number(data.level) || 0, MAX_LEVEL)),
      totalXp: Math.max(0, Number(data.totalXp) || 0),
      lastMessage: Number(data.lastMessage) || 0,
      rank: Number(data.rank) || 0
    };

    const key = getUserLevelKey(guildId, userId);
    await client.db.set(key, sanitizedData);
  } catch (error) {
    logger.error(`Error saving user level data for ${userId}:`, error);
    if (error instanceof ItzNoxError) throw error;
    throw new ItzNoxError(
      `Failed to save user data: ${error.message}`,
      ErrorTypes.DATABASE,
      'Could not save level data at this time.'
    );
  }
}

export async function saveLevelingConfig(client, guildId, config) {
  try {
    if (!guildId || !config) {
      throw new ItzNoxError(
        'Guild ID and config are required',
        ErrorTypes.VALIDATION
      );
    }

    const guildConfig = await getGuildConfig(client, guildId);

    if (config.xpCooldown && (config.xpCooldown < 0 || config.xpCooldown > 3600)) {
      throw new ItzNoxError(
        'XP cooldown must be between 0 and 3600 seconds',
        ErrorTypes.VALIDATION,
        'Cooldown must be between 0 and 3600 seconds.'
      );
    }

    if (config.xpRange && (config.xpRange.min < 1 || config.xpRange.max < 1 || config.xpRange.min > config.xpRange.max)) {
      throw new ItzNoxError(
        'Invalid XP range configuration',
        ErrorTypes.VALIDATION,
        'Minimum XP must be less than maximum XP, and both must be positive.'
      );
    }

    if (config.levelMode != null && !LEVEL_MODES.includes(config.levelMode)) {
      throw new ItzNoxError('Level mode must be "xp" or "messages"', ErrorTypes.VALIDATION, 'Level mode must be xp or messages.');
    }
    if (config.cardTheme != null) {
      const t = resolveCardTheme(config);
      if (config.cardTheme.style != null && !CARD_STYLES.includes(String(config.cardTheme.style).toLowerCase())) {
        throw new ItzNoxError('Invalid card style', ErrorTypes.VALIDATION, 'Card style must be default, minimal or banner.');
      }
      if (config.cardTheme.accentColor != null && config.cardTheme.accentColor !== null && !t.accentColor) {
        throw new ItzNoxError('Invalid accent color', ErrorTypes.VALIDATION, 'Accent color must be a hex color like #5865F2.');
      }
      if (config.cardTheme.backgroundUrl != null && config.cardTheme.backgroundUrl !== null && !t.backgroundUrl) {
        throw new ItzNoxError('Invalid card background URL', ErrorTypes.VALIDATION, 'Card background must be a valid http(s) URL.');
      }
    }

    guildConfig.leveling = normalizeLevelingConfig(config);
    await setGuildConfig(client, guildId, guildConfig);
    
    logger.info(`Leveling config updated for guild ${guildId}`);
  } catch (error) {
    logger.error(`Error saving leveling config for guild ${guildId}:`, error);
    if (error instanceof ItzNoxError) throw error;
    throw new ItzNoxError(
      `Failed to save config: ${error.message}`,
      ErrorTypes.DATABASE,
      'Could not save configuration at this time.'
    );
  }
}

export async function addLevels(client, guildId, userId, levels) {
  try {
    const levelingConfig = await getLevelingConfig(client, guildId);
    if (!levelingConfig?.enabled) {
      throw new ItzNoxError(
        'Leveling system is disabled on this server',
        ErrorTypes.CONFIGURATION,
        'The leveling system is currently disabled on this server.'
      );
    }

    if (!Number.isInteger(levels) || levels <= 0) {
      throw new ItzNoxError(
        `Invalid level amount: ${levels}`,
        ErrorTypes.VALIDATION,
        'You must add a positive number of levels.'
      );
    }

    const userData = await getUserLevelData(client, guildId, userId);
    const newLevel = userData.level + levels;

    if (newLevel > MAX_LEVEL) {
      throw new ItzNoxError(
        `Level ${newLevel} exceeds maximum level ${MAX_LEVEL}`,
        ErrorTypes.VALIDATION,
        `Maximum level is ${MAX_LEVEL}.`
      );
    }

    const newXp = 0;
    const newTotalXp = calculateTotalXp(newLevel, newXp, levelingConfig);

    userData.level = newLevel;
    userData.xp = newXp;
    userData.totalXp = newTotalXp;

    await saveUserLevelData(client, guildId, userId, userData);
    
    logger.info(`Added ${levels} levels to user ${userId} in guild ${guildId}`);
    return userData;
  } catch (error) {
    logger.error(`Error adding levels for user ${userId}:`, error);
    if (error instanceof ItzNoxError) throw error;
    throw new ItzNoxError(
      `Failed to add levels: ${error.message}`,
      ErrorTypes.DATABASE,
      'Could not add levels at this time.'
    );
  }
}

export async function removeLevels(client, guildId, userId, levels) {
  try {
    const levelingConfig = await getLevelingConfig(client, guildId);
    if (!levelingConfig?.enabled) {
      throw new ItzNoxError(
        'Leveling system is disabled on this server',
        ErrorTypes.CONFIGURATION,
        'The leveling system is currently disabled on this server.'
      );
    }

    if (!Number.isInteger(levels) || levels <= 0) {
      throw new ItzNoxError(
        `Invalid level amount: ${levels}`,
        ErrorTypes.VALIDATION,
        'You must remove a positive number of levels.'
      );
    }

    const userData = await getUserLevelData(client, guildId, userId);
    const newLevel = Math.max(MIN_LEVEL, userData.level - levels);

    const newXp = 0;
    const newTotalXp = calculateTotalXp(newLevel, newXp, levelingConfig);

    userData.level = newLevel;
    userData.xp = newXp;
    userData.totalXp = newTotalXp;

    await saveUserLevelData(client, guildId, userId, userData);
    
    logger.info(`Removed ${levels} levels from user ${userId} in guild ${guildId}`);
    return userData;
  } catch (error) {
    logger.error(`Error removing levels for user ${userId}:`, error);
    if (error instanceof ItzNoxError) throw error;
    throw new ItzNoxError(
      `Failed to remove levels: ${error.message}`,
      ErrorTypes.DATABASE,
      'Could not remove levels at this time.'
    );
  }
}

export async function setUserLevel(client, guildId, userId, level) {
  try {
    const levelingConfig = await getLevelingConfig(client, guildId);
    if (!levelingConfig?.enabled) {
      throw new ItzNoxError(
        'Leveling system is disabled on this server',
        ErrorTypes.CONFIGURATION,
        'The leveling system is currently disabled on this server.'
      );
    }

    if (!Number.isInteger(level) || level < MIN_LEVEL || level > MAX_LEVEL) {
      throw new ItzNoxError(
        `Invalid level: ${level}`,
        ErrorTypes.VALIDATION,
        `Level must be between ${MIN_LEVEL} and ${MAX_LEVEL}.`
      );
    }

    const userData = await getUserLevelData(client, guildId, userId);
    
    const newXp = 0;
    const newTotalXp = calculateTotalXp(level, newXp, levelingConfig);

    userData.level = level;
    userData.xp = newXp;
    userData.totalXp = newTotalXp;

    await saveUserLevelData(client, guildId, userId, userData);
    
    logger.info(`Set level for user ${userId} to ${level} in guild ${guildId}`);
    return userData;
  } catch (error) {
    logger.error(`Error setting level for user ${userId}:`, error);
    if (error instanceof ItzNoxError) throw error;
    throw new ItzNoxError(
      `Failed to set level: ${error.message}`,
      ErrorTypes.DATABASE,
      'Could not set level at this time.'
    );
  }
}

export async function deleteUserLevelData(client, guildId, userId) {
  try {
    if (!guildId || !userId) {
      throw new ItzNoxError(
        'Guild ID and User ID are required',
        ErrorTypes.VALIDATION
      );
    }

    const key = getUserLevelKey(guildId, userId);
    await client.db.delete(key);
    
    logger.debug(`Deleted level data for user ${userId} in guild ${guildId}`);
  } catch (error) {
    logger.error(`Error deleting level data for user ${userId}:`, error);
    if (error instanceof ItzNoxError) throw error;
    logger.warn(`Could not delete level data for user ${userId} in guild ${guildId}`);
  }
}