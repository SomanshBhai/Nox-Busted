import { Events, PermissionFlagsBits } from 'discord.js';
import { logger } from '../utils/logger.js';
import { getGuildConfig, setGuildConfig } from '../services/config/guildConfig.js';
import { getPartnerInviteLink } from '../config/bot.js';

export default {
  name: Events.GuildCreate,
  async execute(guild, client) {
    try {
      logger.info('Bot joined guild', {
        event: 'guild.create',
        guildId: guild.id,
        guildName: guild.name,
        memberCount: guild.memberCount,
      });

      const config = await getGuildConfig(client, guild.id);
      await setGuildConfig(client, guild.id, config);

      // Cross-invite: automatically post the partner security bot's
      // invite so adding Nox Busted also brings ItzMeekly. (Discord
      // still requires an admin to confirm the second bot's OAuth —
      // no bot can install another bot on its own.)
      try {
        const partnerLink = getPartnerInviteLink();
        const partnerId = process.env.PARTNER_CLIENT_ID || '1555141717789909012';
        if (partnerLink && !guild.members.cache.has(partnerId)) {
          const canSend = (ch) =>
            ch?.isTextBased() &&
            ch.permissionsFor(guild.members.me)?.has(PermissionFlagsBits.SendMessages);
          const channel =
            (canSend(guild.systemChannel) ? guild.systemChannel : null) ||
            guild.channels.cache.find(canSend);
          await channel?.send(
            `🎮 Thanks for adding **Nox Busted** (all-rounder)!\n` +
              `Complete the setup by also adding my partner security bot **ItzMeekly** (anti-nuke, automod, moderation):\n` +
              `${partnerLink}\n` +
              `Discord will ask an admin to confirm — one click and both bots are in.`,
          );
        }
      } catch (partnerError) {
        logger.warn(`Partner invite post failed for guild ${guild?.id}:`, partnerError);
      }
    } catch (error) {
      logger.error(`Error initializing guild ${guild?.id} on join:`, error);
    }
  },
};
