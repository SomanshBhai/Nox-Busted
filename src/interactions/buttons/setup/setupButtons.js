import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
} from 'discord.js';
import { logger } from '../../../utils/logger.js';
import { createEmbed } from '../../../utils/embeds.js';
import { runAllrounderSetup, SETUP_THEMES } from '../../../utils/serverSetup.js';
import { getPartnerInviteLink } from '../../../config/bot.js';

const PREFIX = 'setup2_';
const THEMES = ['dark', 'red', 'minimal'];

function partnerText() {
  const link = getPartnerInviteLink();
  return [
    '',
    '**🛡️ Complete the setup — add the 2nd bot (ItzMeekly, security):**',
    link ? `[➕ Add ItzMeekly](${link})` : '',
    'After adding it, run `/setup` with ItzMeekly (or `+setup`) — pick the **same theme** there and **Setup both bots**.',
  ]
    .filter(Boolean)
    .join('\n');
}

async function guard(interaction) {
  const invokerId = interaction.message?.interaction?.user?.id;
  if (invokerId && interaction.user.id !== invokerId) {
    await interaction.reply({
      content: 'Only the person who ran `/setup` can use these buttons.',
      flags: MessageFlags.Ephemeral,
    });
    return false;
  }
  return true;
}

function themeStep(themeKey) {
  return async (interaction) => {
    if (!(await guard(interaction))) return;
    await interaction.deferUpdate().catch(() => {});
    const theme = SETUP_THEMES[themeKey] || SETUP_THEMES.dark;
    const partnerLink = getPartnerInviteLink();
    const embed = createEmbed({
      title: `Server Setup — Step 2: Scope (${theme.label})`,
      description: [
        `Theme set to **${theme.label}**. Existing channels will be reused; missing ones will be created.`,
        '',
        'Do you also want the **2nd bot — ItzMeekly (🛡️ security)** set up?',
        partnerLink ? `Adding it takes one admin click: [Add ItzMeekly](${partnerLink})` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      color: 'primary',
    });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${PREFIX}${themeKey}_both`)
        .setLabel('Setup both bots')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`${PREFIX}${themeKey}_self`)
        .setLabel('Setup Nox Busted only')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`${PREFIX}${themeKey}_partner`)
        .setLabel('Add ItzMeekly only')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`${PREFIX}${themeKey}_cancel`)
        .setLabel('Cancel')
        .setStyle(ButtonStyle.Danger),
    );
    await interaction.editReply({ embeds: [embed], components: [row] }).catch(() => {});
  };
}

function scopeStep(themeKey, choice) {
  return async (interaction, client) => {
    try {
      if (!(await guard(interaction))) return;
      await interaction.deferUpdate().catch(() => {});

      if (choice === 'cancel') {
        await interaction.editReply({
          embeds: [
            createEmbed({
              title: 'Setup cancelled',
              description: 'No changes were made. Run `/setup` again anytime.',
              color: 'error',
            }),
          ],
          components: [],
        });
        return;
      }

      const guild = interaction.guild;
      const lines = [];
      if (choice === 'both' || choice === 'self') {
        lines.push(...(await runAllrounderSetup(client, guild, themeKey)));
      }
      const wantsPartner = choice === 'both' || choice === 'partner';
      if (wantsPartner) lines.push(partnerText());

      const embed = createEmbed({
        title:
          choice === 'partner'
            ? 'Add the 2nd bot — ItzMeekly'
            : choice === 'both'
              ? 'Setup complete — both bots'
              : 'Setup complete — Nox Busted',
        description: lines.join('\n'),
        color: 'success',
      });
      await interaction.editReply({ embeds: [embed], components: [] });

      if (wantsPartner) {
        const link = getPartnerInviteLink();
        if (link) {
          await interaction.followUp({
            content: `🛡️ **Add the 2nd bot — ItzMeekly (security):** ${link}`,
          }).catch(() => {});
        }
      }
    } catch (error) {
      logger.error('Setup button handler failed:', error);
      await interaction
        .editReply({
          embeds: [
            createEmbed({
              title: 'Setup failed',
              description: 'Something went wrong while setting up. Check my permissions (Manage Channels) and try again.',
              color: 'error',
            }),
          ],
          components: [],
        })
        .catch(() => {});
    }
  };
}

const handlers = [
  { name: `${PREFIX}theme_cancel`, execute: scopeStep('dark', 'cancel') },
];
for (const theme of THEMES) {
  handlers.push({ name: `${PREFIX}theme_${theme}`, execute: themeStep(theme) });
  for (const scope of ['both', 'self', 'partner', 'cancel']) {
    handlers.push({ name: `${PREFIX}${theme}_${scope}`, execute: scopeStep(theme, scope) });
  }
}

export default handlers;
