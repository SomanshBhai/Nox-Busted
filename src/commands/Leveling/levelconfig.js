import { SlashCommandBuilder, PermissionFlagsBits, ChannelType, MessageFlags, EmbedBuilder } from 'discord.js';
import { getLevelingConfig, saveLevelingConfig, normalizeLevelingConfig, resolveXpPerMessage, resolveCardTheme, getXpForLevel } from '../../services/leveling/leveling.js';
import { botHasPermission } from '../../utils/permissionGuard.js';
import { ItzNoxError, ErrorTypes, replyUserError } from '../../utils/errorHandler.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { logger } from '../../utils/logger.js';

function viewEmbed(cfg, guild) {
  const { min, max } = resolveXpPerMessage(cfg);
  const theme = resolveCardTheme(cfg);
  const channel = ('announceChannelId' in cfg ? cfg.announceChannelId : cfg.levelUpChannel)
    ? `<#${'announceChannelId' in cfg ? cfg.announceChannelId : cfg.levelUpChannel}>`
    : (cfg.announceLevelUp === false ? '`None (disabled)`' : '`System channel`');
  const rewards = Object.entries(cfg.roleRewards || {}).sort(([a], [b]) => Number(a) - Number(b));
  return new EmbedBuilder()
    .setTitle(`⚙️ Leveling Configuration — ${guild.name}`)
    .setColor(theme.accentColor || '#5865F2')
    .addFields(
      { name: 'Enabled', value: cfg.enabled ? '**Yes**' : '**No**', inline: true },
      { name: 'Level mode', value: cfg.levelMode === 'messages' ? `**Messages** (${cfg.messagesNeededPerLevel}/level)` : '**XP**', inline: true },
      { name: 'Announce channel', value: channel, inline: true },
      { name: 'XP per message', value: `\`${min}–${max}\``, inline: true },
      { name: 'XP cooldown', value: `\`${cfg.xpCooldownSeconds ?? cfg.xpCooldown ?? 20}s\``, inline: true },
      { name: 'XP multiplier (flat)', value: `\`${cfg.xpMultiplier ?? 1}×\``, inline: true },
      { name: 'Base XP / growth', value: cfg.levelMode === 'xp' ? `\`${cfg.baseXpForLevel ?? 'legacy'} / ${cfg.xpGrowth ?? 'legacy'}\`` : '`—`', inline: true },
      { name: 'XP for L0→1 / L9→10', value: `\`${getXpForLevel(0, cfg)} / ${getXpForLevel(9, cfg)}\``, inline: true },
      { name: 'Card', value: `${theme.style}${theme.accentColor ? ` · ${theme.accentColor}` : ''}${theme.backgroundUrl ? ' · custom bg' : ''} · opacity ${theme.opacity}`, inline: true },
      { name: 'Announce message', value: `\`${String(cfg.announceMessage || cfg.levelUpMessage || '').slice(0, 200)}\``, inline: false },
      { name: 'Role rewards', value: rewards.length ? rewards.map(([l, r]) => `L${l} → <@&${r}>`).join('\n').slice(0, 1000) : '`None`', inline: false },
      { name: 'Ignored channels / roles', value: `${(cfg.ignoredChannels || []).length} channel(s) · ${(cfg.ignoredRoles || []).length} role(s) (manage via \`/level dashboard\`)`, inline: false },
    )
    .setFooter({ text: 'Placeholders: {user} {level} {server} {xp} {xpNeeded}' })
    .setTimestamp();
}

export default {
  data: new SlashCommandBuilder()
    .setName('levelconfig')
    .setDescription('Configure leveling: XP engine, announcements, role rewards and rank cards')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
    .setDMPermission(false)
    .addSubcommand((s) => s.setName('view').setDescription('Show the current leveling configuration'))
    .addSubcommand((s) => s
      .setName('set')
      .setDescription('Change XP/announcement settings (only supplied options change)')
      .addIntegerOption((o) => o.setName('xp_per_message').setDescription('Flat XP per message (sets min=max)').setMinValue(1).setMaxValue(500))
      .addIntegerOption((o) => o.setName('xp_min').setDescription('Minimum XP per message').setMinValue(1).setMaxValue(500))
      .addIntegerOption((o) => o.setName('xp_max').setDescription('Maximum XP per message').setMinValue(1).setMaxValue(500))
      .addIntegerOption((o) => o.setName('cooldown').setDescription('Seconds between XP grants (anti-spam)').setMinValue(0).setMaxValue(3600))
      .addStringOption((o) => o.setName('mode').setDescription('Level-up mode').addChoices({ name: 'XP', value: 'xp' }, { name: 'Messages', value: 'messages' }))
      .addIntegerOption((o) => o.setName('messages_per_level').setDescription('Messages needed per level (messages mode)').setMinValue(1).setMaxValue(100000))
      .addIntegerOption((o) => o.setName('base_xp').setDescription('Base XP for exponential curve (level 0→1)').setMinValue(1).setMaxValue(1000000))
      .addNumberOption((o) => o.setName('xp_growth').setDescription('Curve growth per level, e.g. 1.5').setMinValue(1).setMaxValue(5))
      .addNumberOption((o) => o.setName('xp_multiplier').setDescription('Flat XP award multiplier, e.g. 2').setMinValue(0.1).setMaxValue(10))
      .addChannelOption((o) => o.setName('announce_channel').setDescription('Channel for level-up announcements').addChannelTypes(ChannelType.GuildText))
      .addBooleanOption((o) => o.setName('disable_announce').setDescription('True: no level-up announcement (announceChannelId=null)'))
      .addStringOption((o) => o.setName('announce_message').setDescription('Template: {user} {level} {server} {xp} {xpNeeded}').setMaxLength(500))
      .addBooleanOption((o) => o.setName('enabled').setDescription('Enable/disable the leveling system')),
    )
    .addSubcommand((s) => s
      .setName('addrole')
      .setDescription('Reward a role on level-up (replaces any reward at that level)')
      .addIntegerOption((o) => o.setName('level').setDescription('Level that grants the role').setMinValue(1).setMaxValue(1000).setRequired(true))
      .addRoleOption((o) => o.setName('role').setDescription('Role to award').setRequired(true)),
    )
    .addSubcommand((s) => s
      .setName('removerole')
      .setDescription('Remove the role reward at a level')
      .addIntegerOption((o) => o.setName('level').setDescription('Level whose reward should be removed').setMinValue(1).setMaxValue(1000).setRequired(true)),
    )
    .addSubcommand((s) => s
      .setName('card')
      .setDescription('Rank/level-up card theme (background URL, accent, style)')
      .addStringOption((o) => o.setName('background_url').setDescription('Custom background image URL, or "none" to clear').setMaxLength(500))
      .addStringOption((o) => o.setName('accent_color').setDescription('Hex accent like #5865F2, or "none" to clear').setMaxLength(7))
      .addStringOption((o) => o.setName('style').setDescription('Card style').addChoices({ name: 'default', value: 'default' }, { name: 'minimal', value: 'minimal' }, { name: 'banner', value: 'banner' }))
      .addNumberOption((o) => o.setName('opacity').setDescription('Dark overlay over custom bg (0–1, default 0.55)').setMinValue(0).setMaxValue(1)),
    ),
  category: 'Leveling',

  async execute(interaction, config, client) {
    const deferred = await InteractionHelper.safeDefer(interaction, { flags: MessageFlags.Ephemeral });
    if (!deferred) return;
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) {
      return await replyUserError(interaction, { type: ErrorTypes.PERMISSION, message: 'You need the **Manage Server** permission to use this command.' });
    }
    const sub = interaction.options.getSubcommand();
    const cfg = normalizeLevelingConfig(await getLevelingConfig(client, interaction.guildId));

    if (sub === 'view') {
      return await InteractionHelper.safeEditReply(interaction, { embeds: [viewEmbed(cfg, interaction.guild)] });
    }

    if (sub === 'set') {
      const xpMin = interaction.options.getInteger('xp_min');
      const xpMax = interaction.options.getInteger('xp_max');
      const xpFlat = interaction.options.getInteger('xp_per_message');
      const cur = resolveXpPerMessage(cfg);
      let range = { ...cur };
      if (xpFlat != null) range = { min: xpFlat, max: xpFlat };
      if (xpMin != null || xpMax != null) {
        range = { min: xpMin ?? cur.min, max: xpMax ?? cur.max };
        if (range.min > range.max) {
          return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: `Minimum XP (**${range.min}**) cannot be greater than maximum XP (**${range.max}**).` });
        }
      }
      if (xpFlat != null || xpMin != null || xpMax != null) { cfg.xpPerMessage = range; cfg.xpRange = range; }

      const cooldown = interaction.options.getInteger('cooldown');
      if (cooldown != null) { cfg.xpCooldown = cooldown; cfg.xpCooldownSeconds = cooldown; }
      const mode = interaction.options.getString('mode');
      if (mode) cfg.levelMode = mode;
      const mpl = interaction.options.getInteger('messages_per_level');
      if (mpl != null) cfg.messagesNeededPerLevel = mpl;
      const baseXp = interaction.options.getInteger('base_xp');
      if (baseXp != null) cfg.baseXpForLevel = baseXp;
      const growth = interaction.options.getNumber('xp_growth');
      if (growth != null) cfg.xpGrowth = growth;
      const mult = interaction.options.getNumber('xp_multiplier');
      if (mult != null) cfg.xpMultiplier = mult;

      const channel = interaction.options.getChannel('announce_channel');
      if (channel) {
        if (!botHasPermission(channel, ['SendMessages', 'EmbedLinks'])) {
          throw new ItzNoxError('Bot missing permissions in the specified channel', ErrorTypes.PERMISSION, `I need **SendMessages** and **EmbedLinks** permissions in ${channel} to send level-up notifications.`);
        }
        cfg.announceChannelId = channel.id;
        cfg.levelUpChannel = channel.id;
        cfg.announceLevelUp = true;
      }
      if (interaction.options.getBoolean('disable_announce')) {
        cfg.announceChannelId = null;
        cfg.levelUpChannel = null;
        cfg.announceLevelUp = false;
      }
      const msg = interaction.options.getString('announce_message');
      if (msg != null) { cfg.announceMessage = msg; cfg.levelUpMessage = msg; }
      const enabled = interaction.options.getBoolean('enabled');
      if (enabled != null) cfg.enabled = enabled;

      await saveLevelingConfig(client, interaction.guildId, cfg);
      logger.info(`Levelconfig set applied in guild ${interaction.guildId} by ${interaction.user.id}`);
      return await InteractionHelper.safeEditReply(interaction, { embeds: [viewEmbed(normalizeLevelingConfig(cfg), interaction.guild)] });
    }

    if (sub === 'addrole') {
      const level = interaction.options.getInteger('level', true);
      const role = interaction.options.getRole('role', true);
      if (role.id === interaction.guild.id) {
        return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'The **@everyone** role cannot be a level reward.' });
      }
      cfg.roleRewards = { ...(cfg.roleRewards || {}), [level]: role.id }; // replaces same-level entry
      await saveLevelingConfig(client, interaction.guildId, cfg);
      return await InteractionHelper.safeEditReply(interaction, { embeds: [viewEmbed(normalizeLevelingConfig(cfg), interaction.guild)] });
    }

    if (sub === 'removerole') {
      const level = interaction.options.getInteger('level', true);
      if (!cfg.roleRewards?.[level]) {
        return await replyUserError(interaction, { type: ErrorTypes.USER_INPUT, message: `No role reward is configured for level **${level}**.` });
      }
      cfg.roleRewards = { ...cfg.roleRewards };
      delete cfg.roleRewards[level];
      await saveLevelingConfig(client, interaction.guildId, cfg);
      return await InteractionHelper.safeEditReply(interaction, { embeds: [viewEmbed(normalizeLevelingConfig(cfg), interaction.guild)] });
    }

    if (sub === 'card') {
      const theme = { ...resolveCardTheme(cfg) };
      const bg = interaction.options.getString('background_url');
      if (bg != null) {
        if (bg.toLowerCase() === 'none') theme.backgroundUrl = null;
        else {
          let u; try { u = new URL(bg); } catch { u = null; }
          if (!u || (u.protocol !== 'http:' && u.protocol !== 'https:')) {
            return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'Background must be a valid **http(s)** URL, or `none` to clear it.' });
          }
          theme.backgroundUrl = u.href;
        }
      }
      const accent = interaction.options.getString('accent_color');
      if (accent != null) {
        if (accent.toLowerCase() === 'none') theme.accentColor = null;
        else if (!/^#[0-9a-fA-F]{6}$/.test(accent)) {
          return await replyUserError(interaction, { type: ErrorTypes.VALIDATION, message: 'Accent color must be a hex color like `#5865F2`, or `none` to clear it.' });
        } else theme.accentColor = accent.toLowerCase();
      }
      const style = interaction.options.getString('style');
      if (style) theme.style = style;
      const opacity = interaction.options.getNumber('opacity');
      if (opacity != null) theme.opacity = opacity;
      cfg.cardTheme = theme;
      await saveLevelingConfig(client, interaction.guildId, cfg);
      return await InteractionHelper.safeEditReply(interaction, { embeds: [viewEmbed(normalizeLevelingConfig(cfg), interaction.guild)] });
    }
  },
};
