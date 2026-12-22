// duo.js — /duo debate|stop|score. Starts a live AI debate between ItzNox
// (FOR) and ItzMeekly (AGAINST); Meekly answers via its own listener. Only a
// bot PAIR can do this. See src/services/duoDebate.js + src/events/duoDebate.js.

import { SlashCommandBuilder, EmbedBuilder } from 'discord.js';
import {
    activeSessions,
    stoppedSessions,
    makeSessionId,
    buildTurnEmbed,
    generateArgument,
    logDuo,
} from '../../services/duoDebate.js';
import { logger } from '../../utils/logger.js';
import { ItzNoxError, ErrorTypes } from '../../utils/errorHandler.js';

export default {
    data: new SlashCommandBuilder()
        .setName('duo')
        .setDescription('Duo Debate: ItzNox vs ItzMeekly live AI debate (pair-only feature).')
        .addSubcommand((sub) =>
            sub
                .setName('debate')
                .setDescription('Start a live debate on a topic (you vote at the end!)')
                .addStringOption((opt) =>
                    opt
                        .setName('topic')
                        .setDescription('Debate topic, e.g. pineapple belongs on pizza')
                        .setRequired(true)
                        .setMaxLength(200),
                ),
        )
        .addSubcommand((sub) =>
            sub.setName('stop').setDescription('Stop the current Duo Debate in this server'),
        )
        .addSubcommand((sub) =>
            sub.setName('score').setDescription('Show the Duo Debate scoreboard for this server'),
        ),
    category: 'Fun',

    async execute(interaction, config, client) {
        const sub = interaction.options.getSubcommand();
        const guildId = interaction.guildId;

        if (sub === 'debate') {
            const topic = interaction.options.getString('topic', true);
            for (const session of activeSessions.values()) {
                if (session.guildId === guildId) {
                    throw new ItzNoxError(
                        'Debate running',
                        ErrorTypes.USER_INPUT,
                        'A Duo Debate is already running in this server. Run `/duo stop` first.',
                    );
                }
            }
            await interaction.deferReply();
            const sid = makeSessionId(guildId);
            activeSessions.set(sid, { guildId, channelId: interaction.channelId, topic });
            try {
                const argument = await generateArgument({ side: 'Nox', topic, opponentText: null });
                const embed = buildTurnEmbed({ sid, turn: 0, by: 'Nox', topic, argument });
                embed.setTitle(`⚔️ Duo Debate · ${topic}`.slice(0, 256));
                await interaction.channel.send({ embeds: [embed] });
                await interaction.editReply(
                    '⚔️ **Duo Debate started!** ItzNox argued FOR — now waiting for ItzMeekly to fire back 🔴',
                );
                logDuo(`debate started ${sid} topic="${topic}"`);
                setTimeout(() => {
                    if (activeSessions.delete(sid)) {
                        stoppedSessions.add(sid);
                    }
                }, 10 * 60 * 1000); // safety cleanup if partner never replies
            } catch (error) {
                activeSessions.delete(sid);
                stoppedSessions.add(sid);
                throw error;
            }
            return;
        }

        if (sub === 'stop') {
            let stopped = 0;
            for (const [sid, session] of activeSessions) {
                if (session.guildId === guildId) {
                    activeSessions.delete(sid);
                    stoppedSessions.add(sid);
                    stopped += 1;
                    const embed = new EmbedBuilder()
                        .setColor(0x5865f2)
                        .setTitle('🛑 Duo Debate stopped')
                        .setDescription(`DUO-DEBATE · id=${sid} · ENDED`)
                        .setFooter({ text: `DUO-DEBATE · id=${sid} · ENDED` });
                    await interaction.channel.send({ embeds: [embed] }).catch(() => null);
                }
            }
            await interaction.reply({
                content: stopped > 0 ? '🛑 Duo Debate stopped.' : 'No Duo Debate is running in this server.',
                ephemeral: true,
            });
            return;
        }

        if (sub === 'score') {
            const scores = (await client.db.get(`duo:scores:${guildId}`)) || { nox: 0, meekly: 0, debates: 0 };
            const embed = new EmbedBuilder()
                .setColor(0x5865f2)
                .setTitle('🏆 Duo Debate Scoreboard')
                .setDescription(
                    `🔵 **ItzNox:** ${scores.nox} wins\n🔴 **ItzMeekly:** ${scores.meekly} wins\n`
                    + `⚔️ Debates held: ${scores.debates}\n\nStart one with \`/duo debate <topic>\``,
                );
            await interaction.reply({ embeds: [embed] });
            return;
        }

        logger.debug(`duo subcommand ${sub} in guild ${guildId}`);
    },
};
