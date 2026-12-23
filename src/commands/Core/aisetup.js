import {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
} from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { getPartnerInviteLink } from '../../config/bot.js';
import {
  generateServerPlan,
  generatePanelCustomization,
  applyServerPlan,
  applyPanelCustomization,
  summarizeServerPlan,
  storePendingPlan,
} from '../../utils/aiSetup.js';

function partnerBlock() {
  const link = getPartnerInviteLink();
  return [
    '',
    '**🛡️ 2nd bot — ItzMeekly (security):**',
    link ? `[➕ Add ItzMeekly](${link})` : 'Add the ItzMeekly bot to this server (Security bot).',
    'After adding it, run `/setup` with ItzMeekly (or `+setup`) to finish its side.',
  ].join('\n');
}

function botLabel(choice) {
  if (choice === 'both') return 'ItzNox + ItzMeekly';
  return 'ItzNox only';
}

export default {
  data: new SlashCommandBuilder()
    .setName('aisetup')
    .setDescription('Let AI design your whole server or restyle your ticket panel from a description')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageChannels)
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub
        .setName('server')
        .setDescription('Describe how your server should look — AI designs and builds it')
        .addStringOption((option) =>
          option
            .setName('description')
            .setDescription('e.g. Anime gaming community: dark purple, rules, LFG, voice lounges, VIP roles')
            .setRequired(true)
            .setMinLength(10)
            .setMaxLength(1500),
        )
        .addStringOption((option) =>
          option
            .setName('bot')
            .setDescription('Which bot(s) should set it up? (default: ask me after the AI plan)')
            .setRequired(false)
            .addChoices(
              { name: 'Ask me after generating the plan', value: 'ask' },
              { name: 'ItzNox only (all-rounder)', value: 'nox' },
              { name: 'Both — ItzNox now + add ItzMeekly (security)', value: 'both' },
            ),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName('panel')
        .setDescription('Describe how your ticket panel should look — AI restyles it to look premium')
        .addStringOption((option) =>
          option
            .setName('description')
            .setDescription('e.g. "Dark navy gaming panel, neon accent, categories for support, billing, reports"')
            .setRequired(true)
            .setMinLength(5)
            .setMaxLength(1000),
        ),
    ),
  category: 'Core',

  async execute(interaction, config, client) {
    const sub = interaction.options.getSubcommand();
    const guild = interaction.guild;

    if (sub === 'server') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const description = interaction.options.getString('description', true).trim();
      const chosen = interaction.options.getString('bot') || 'ask';

      let plan;
      try {
        plan = await generateServerPlan(description);
      } catch (error) {
        logger.warn('AI setup plan generation failed:', error.message);
        await interaction.editReply({
          embeds: [
            createEmbed({
              title: '🤖 AI could not design the server',
              description: `${error.message}\n\nTry again in a moment, or use \`/setup\` for the classic theme setup.`,
              color: 'error',
            }),
          ],
        });
        return;
      }

      const summary = summarizeServerPlan(plan);

      if (chosen === 'ask') {
        const planId = storePendingPlan(interaction.user.id, interaction.guildId, plan);
        const embed = createEmbed({
          title: '🤖 AI Server Blueprint — which bot(s) should build it?',
          description: `${summary}\n\n♻️ Existing server? Matching roles/channels are **reused and moved into place — nothing is deleted**, no duplicates.\n\n**Pick the scope below.** Buttons are for you only.`,
          color: 'primary',
        });
        const row = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`aisetup_apply:nox:${planId}`)
            .setLabel('Setup ItzNox only')
            .setStyle(ButtonStyle.Primary),
          new ButtonBuilder()
            .setCustomId(`aisetup_apply:both:${planId}`)
            .setLabel('Setup both bots')
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(`aisetup_apply:cancel:${planId}`)
            .setLabel('Cancel')
            .setStyle(ButtonStyle.Secondary),
        );
        await interaction.editReply({ embeds: [embed], components: [row] });
        return;
      }

      // Direct choice (nox / both): apply immediately.
      await interaction.editReply({
        embeds: [
          createEmbed({
            title: '🤖 Building your server…',
            description: `${summary}\n\nApplying the blueprint now — this takes a few seconds.`,
            color: 'primary',
          }),
        ],
      });
      try {
        const result = await applyServerPlan(client, guild, plan);
        const lines = [...result.lines];
        if (chosen === 'both') lines.push(partnerBlock());
        await interaction.editReply({
          embeds: [
            createEmbed({
              title: chosen === 'both' ? '✅ AI Server Setup — ItzNox done, add ItzMeekly' : '✅ AI Server Setup complete',
              description: lines.join('\n').slice(0, 4000),
              color: 'success',
            }),
          ],
          components: [],
        });
      } catch (error) {
        logger.error('AI setup apply failed:', error);
        await interaction.editReply({
          embeds: [
            createEmbed({
              title: 'AI setup failed',
              description: 'Something went wrong while building the server. Check that I have **Manage Channels** (and **Manage Roles** for roles) and try again.',
              color: 'error',
            }),
          ],
        });
      }
      return;
    }

    if (sub === 'panel') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const description = interaction.options.getString('description', true).trim();
      let panel;
      try {
        panel = await generatePanelCustomization(description);
      } catch (error) {
        logger.warn('AI panel generation failed:', error.message);
        await interaction.editReply({
          embeds: [
            createEmbed({
              title: '🤖 AI could not design the panel',
              description: `${error.message}\n\nTry again in a moment, or edit it manually with \`/ticket dashboard\`.`,
              color: 'error',
            }),
          ],
        });
        return;
      }
      try {
        const result = await applyPanelCustomization(client, guild, panel);
        const state = result.edited
          ? '✅ Existing ticket panel restyled in place.'
          : result.posted
            ? '✅ Ticket panel posted in your tickets channel.'
            : '✅ Panel look saved — run `/ticket setup` to post it, or `/ticket dashboard` to edit further.';
        const embed = createEmbed({
          title: '🎫 AI Ticket Panel updated',
          description: [
            state,
            '',
            `**Title:** ${panel.title}`,
            `**Footer:** ${panel.footer}`,
            `**Color:** \`${panel.color}\``,
            `**Button:** ${panel.buttonLabel}`,
            `**Categories:** ${panel.categories.length ? panel.categories.map((c) => c.name).join(' · ') : 'none'}`,
            '',
            `> ${panel.description}`,
          ].join('\n'),
          color: 'success',
        });
        await interaction.editReply({ embeds: [embed] });
      } catch (error) {
        logger.error('AI panel apply failed:', error);
        await interaction.editReply({
          embeds: [
            createEmbed({
              title: 'Panel update failed',
              description: 'Could not update the ticket panel. Check that I can send messages in the ticket channel and try again.',
              color: 'error',
            }),
          ],
        });
      }
      return;
    }

    await interaction.editReply?.({
      embeds: [createEmbed({ title: 'Unknown subcommand', description: 'Use `/aisetup server` or `/aisetup panel`.', color: 'error' })],
    });
  },
};
