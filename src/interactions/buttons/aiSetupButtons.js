import { MessageFlags } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { getPartnerInviteLink } from '../../config/bot.js';
import {
  getPendingPlan,
  deletePendingPlan,
  applyServerPlan,
} from '../../utils/aiSetup.js';

export default [
  {
    name: 'aisetup_apply',
    async execute(interaction, client, args = []) {
      const [choice, planId] = args;
      const pending = planId ? getPendingPlan(planId) : null;
      if (!pending) {
        await interaction.reply({
          content: 'This AI setup blueprint expired. Run `/aisetup server` again.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (pending.userId !== interaction.user.id) {
        await interaction.reply({
          content: 'Only the person who ran `/aisetup` can use these buttons.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      if (pending.guildId !== interaction.guildId) {
        await interaction.reply({
          content: 'This blueprint belongs to a different server. Run `/aisetup server` here.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      if (choice === 'cancel') {
        deletePendingPlan(planId);
        await interaction.update({
          embeds: [
            createEmbed({
              title: 'Setup cancelled',
              description: 'No changes were made. Run `/aisetup server` again anytime.',
              color: 'error',
            }),
          ],
          components: [],
        });
        return;
      }

      const wantsPartner = choice === 'both';
      deletePendingPlan(planId);
      await interaction.update({
        embeds: [
          createEmbed({
            title: '🤖 Building your server…',
            description: 'Applying the AI blueprint now — this takes a few seconds.',
            color: 'primary',
          }),
        ],
        components: [],
      });

      try {
        const result = await applyServerPlan(client, interaction.guild, pending.plan);
        const lines = [...result.lines];
        if (wantsPartner) {
          const link = getPartnerInviteLink();
          lines.push(
            '',
            '**🛡️ 2nd bot — ItzMeekly (security):**',
            link ? `[➕ Add ItzMeekly](${link})` : 'Add the ItzMeekly bot to this server (Security bot).',
            'After adding it, run `/setup` with ItzMeekly (or `+setup`) to finish its side.',
          );
        }
        await interaction.editReply({
          embeds: [
            createEmbed({
              title: wantsPartner ? '✅ AI Server Setup — ItzNox done, add ItzMeekly' : '✅ AI Server Setup complete',
              description: lines.join('\n').slice(0, 4000),
              color: 'success',
            }),
          ],
          components: [],
        });
      } catch (error) {
        logger.error('AI setup apply failed:', error);
        await interaction
          .editReply({
            embeds: [
              createEmbed({
                title: 'AI setup failed',
                description: 'Something went wrong while building the server. Check that I have **Manage Channels** (and **Manage Roles** for roles) and try again.',
                color: 'error',
              }),
            ],
            components: [],
          })
          .catch(() => {});
      }
    },
  },
];
