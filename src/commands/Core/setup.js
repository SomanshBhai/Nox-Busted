import {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  MessageFlags,
} from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';

export const SETUP_BUTTON_PREFIX = 'setup2_';

export default {
  data: new SlashCommandBuilder()
    .setName('setup')
    .setDescription('Set up this server automatically (theme first, then channels)')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setDMPermission(false),
  category: 'Core',

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const embed = createEmbed({
      title: 'Server Setup — Step 1: Theme',
      description: [
        '**Choose a theme first.** Then I will check your channels:',
        '• Channels that already exist are **reused** (setup happens in them).',
        '• Missing channels are **created** with the theme\'s naming.',
        '',
        '**Dark Duo** ⭐ Recommended — navy/black + blurple, matches ItzMeekly.',
        '**Shield Red** — dark charcoal + red, security-first look.',
        '**Clean Minimal** — plain names, no emoji prefixes.',
      ].join('\n'),
      color: 'primary',
    });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`${SETUP_BUTTON_PREFIX}theme_dark`)
        .setLabel('⭐ Dark Duo')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`${SETUP_BUTTON_PREFIX}theme_red`)
        .setLabel('Shield Red')
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId(`${SETUP_BUTTON_PREFIX}theme_minimal`)
        .setLabel('Clean Minimal')
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId(`${SETUP_BUTTON_PREFIX}theme_cancel`)
        .setLabel('Cancel')
        .setStyle(ButtonStyle.Secondary),
    );

    await interaction.editReply({ embeds: [embed], components: [row] });
  },
};
