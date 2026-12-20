import { SlashCommandBuilder, AttachmentBuilder, MessageFlags } from 'discord.js';
import { logger } from '../../utils/logger.js';
import {
  MAX_RECORD_SECONDS,
  getRecordingState,
  startRecording,
  stopRecording,
} from '../../utils/voiceRecorder.js';

export default {
  data: new SlashCommandBuilder()
    .setName('record')
    .setDescription('Record the voice channel (max 5 minutes)')
    .setDMPermission(false)
    .addSubcommand((sub) =>
      sub.setName('start').setDescription('Start recording your voice channel (max 5 min)'),
    )
    .addSubcommand((sub) =>
      sub.setName('stop').setDescription('Stop recording and get the audio file'),
    )
    .addSubcommand((sub) =>
      sub.setName('status').setDescription('See if a recording is running'),
    ),
  category: 'Music',

  async execute(interaction, config, client) {
    const sub = interaction.options.getSubcommand();
    const guild = interaction.guild;

    if (sub === 'status') {
      const state = getRecordingState(guild.id);
      await interaction.reply({
        content: state
          ? `🔴 Recording in **${state.voiceChannelName}** — ${state.elapsedSeconds}s elapsed, ${state.remainingSeconds}s left (max ${MAX_RECORD_SECONDS}s).`
          : 'No recording is running. Use `/record start` while you are in a voice channel.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    if (sub === 'start') {
      const voiceChannel = interaction.member?.voice?.channel;
      if (!voiceChannel) {
        await interaction.reply({
          content: 'Join a voice channel first, then run `/record start`.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.deferReply();
      try {
        await startRecording(client, guild, voiceChannel, interaction.channel);
        await interaction.editReply(
          `🔴 **Recording started** in **${voiceChannel.name}** — recording for up to ${MAX_RECORD_SECONDS / 60} minutes.\n` +
            `⚠️ Everyone in voice is being recorded. Please make sure they know.\n` +
            `Run \`/record stop\` to finish and get the audio file.`,
        );
      } catch (error) {
        logger.warn('Record start failed:', error.message);
        await interaction.editReply(`❌ ${error.message}`);
      }
      return;
    }

    if (sub === 'stop') {
      const state = getRecordingState(guild.id);
      if (!state) {
        await interaction.reply({
          content: 'No recording is running in this server.',
          flags: MessageFlags.Ephemeral,
        });
        return;
      }
      await interaction.deferReply();
      try {
        const result = await stopRecording(client, guild);
        await interaction.editReply({
          content:
            `⏹️ **Recording stopped** (${result.durationSeconds}s` +
            `${result.participantNames ? ` · voices: ${result.participantNames}` : ''})`,
          files: [new AttachmentBuilder(result.buffer, { name: result.filename })],
        });
      } catch (error) {
        logger.warn('Record stop failed:', error.message);
        await interaction.editReply(`❌ ${error.message}`);
      }
    }
  },
};
