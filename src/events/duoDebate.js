// duoDebate.js (event) — ItzNox listens for ItzMeekly's debate turns and
// answers back; after Meekly's closing turn (5) Nox posts the verdict and
// tallies the 🔵/🔴 audience vote into the persisted scoreboard.

import { Events, EmbedBuilder } from 'discord.js';
import {
    MAX_TURN,
    activeSessions,
    stoppedSessions,
    parseDuoFooter,
    buildTurnEmbed,
    generateArgument,
    generateVerdict,
    replyWithTyping,
} from '../services/duoDebate.js';
import { logger } from '../utils/logger.js';

const VOTE_MS = 45000;

async function postVerdict(message, client, parsed) {
    const sid = parsed.id;
    const session = activeSessions.get(sid);
    const topic = session?.topic || parsed.topic || 'the topic';
    await replyWithTyping(message.channel, async () => {
        const text = await generateVerdict({ topic });
        const embed = new EmbedBuilder()
            .setColor(0x5865f2)
            .setTitle('⚖️ Duo Debate · Verdict')
            .setDescription(
                `DUO-DEBATE · id=${sid} · VERDICT\n${text}\n\n**Vote:** 🔵 ItzNox (FOR) · 🔴 ItzMeekly (AGAINST)\n`
                + 'React within 45 seconds — the audience decides!',
            )
            .setFooter({ text: `DUO-DEBATE · id=${sid} · VERDICT` });
        const verdictMsg = await message.channel.send({ embeds: [embed] });
        await verdictMsg.react('🔵').catch(() => null);
        await verdictMsg.react('🔴').catch(() => null);

        setTimeout(async () => {
            try {
                const fresh = await verdictMsg.fetch().catch(() => verdictMsg);
                const blue = (fresh.reactions.cache.get('🔵')?.count || 1) - 1; // minus bot's own
                const red = (fresh.reactions.cache.get('🔴')?.count || 1) - 1;
                const winner = blue === red ? 'Draw' : blue > red ? 'ItzNox 🔵' : 'ItzMeekly 🔴';
                const key = `duo:scores:${message.guildId}`;
                const scores = (await client.db.get(key)) || { nox: 0, meekly: 0, debates: 0 };
                scores.debates += 1;
                if (blue > red) scores.nox += 1;
                else if (red > blue) scores.meekly += 1;
                await client.db.set(key, scores);

                const resultEmbed = new EmbedBuilder()
                    .setColor(0x5865f2)
                    .setTitle('🏆 Duo Debate · Result')
                    .setDescription(
                        `DUO-DEBATE · id=${sid} · RESULT\n**Winner: ${winner}**\n🔵 ItzNox: ${Math.max(0, blue)} votes · 🔴 ItzMeekly: ${Math.max(0, red)} votes\n`
                        + `Scoreboard — 🔵 ItzNox ${scores.nox} · 🔴 ItzMeekly ${scores.meekly} · Debates ${scores.debates}\n`
                        + 'Run `/duo debate <topic>` to go again!',
                    )
                    .setFooter({ text: `DUO-DEBATE · id=${sid} · RESULT` });
                await message.channel.send({ embeds: [resultEmbed] }).catch(() => null);
            } catch (error) {
                logger.error('DuoDebate tally failed:', error);
            } finally {
                activeSessions.delete(sid);
                stoppedSessions.add(sid);
            }
        }, VOTE_MS);
    });
}

export default {
    name: Events.MessageCreate,
    once: false,

    async execute(message, client) {
        try {
            if (!message.guild || !message.author?.bot) return;

            const emb = message.embeds?.[0];
            const descFirstLine = emb?.description?.split('\n')[0];
            const footerText = emb?.footer?.text;
            const markerText = descFirstLine?.startsWith('DUO-DEBATE') ? descFirstLine : footerText;
            // Protocol-driven (not ID-driven): valid DUO-DEBATE footers from
            // any bot may take a turn; by=/turn parity checks below gate it.
            // Avoids stale PARTNER_CLIENT_ID env values breaking the pair.
            const parsed = parseDuoFooter(markerText);
            if (!parsed?.id) return;
            const sid = parsed.id;

            if (parsed.ended || parsed.result) {
                activeSessions.delete(sid);
                stoppedSessions.add(sid);
                return;
            }
            if (parsed.verdict) return; // only Nox posts verdicts
            if (stoppedSessions.has(sid)) return;

            const turn = Number.parseInt(parsed.turn, 10);
            if (Number.isNaN(turn) || parsed.by !== 'Meekly') return;

            const session = activeSessions.get(sid);
            const topic = session?.topic || parsed.topic;
            if (!topic) return;

            if (turn >= MAX_TURN) {
                await postVerdict(message, client, parsed);
                return;
            }
            if (turn % 2 === 0) return; // Meekly turns are odd; ignore noise

            const opponentText = (message.embeds[0].description || '')
                .split('\n')
                .slice(2)
                .join('\n')
                .slice(0, 600);
            await replyWithTyping(message.channel, async () => {
                const argument = await generateArgument({ side: 'Nox', topic, opponentText });
                const embed = buildTurnEmbed({ sid, turn: turn + 1, by: 'Nox', topic, argument });
                await message.channel.send({ embeds: [embed] });
            });
        } catch (error) {
            logger.error('DuoDebate listener error:', error);
        }
    },
};
