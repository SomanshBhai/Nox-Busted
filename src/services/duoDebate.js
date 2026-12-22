// duoDebate.js — ItzNox side of the Duo Debate pair feature.
// ItzNox and ItzMeekly debate a topic live in a channel, turn by turn,
// coordinated purely by footer markers on their embeds:
//   DUO-DEBATE · id=<sid> · turn=<n> · by=<Nox|Meekly> · topic=<topic>
//   DUO-DEBATE · id=<sid> · VERDICT | RESULT | ENDED
// Turns 0..5: Nox(FOR) even turns, Meekly(AGAINST) odd turns. After turn 5
// Nox posts the VERDICT embed and the audience votes 🔵/🔴.

import { EmbedBuilder } from 'discord.js';
import {
    chatWithAIFallback,
    getBotAiConfig,
    getFallbackConfigs,
} from '../utils/aiClient.js';
import { logger } from '../utils/logger.js';

export const PARTNER_ID = (process.env.PARTNER_CLIENT_ID || '1555141717789909012').trim(); // ItzMeekly
export const MAX_TURN = 5; // turns 0..5, then verdict

export const activeSessions = new Map(); // sid -> { guildId, channelId, topic }
export const stoppedSessions = new Set();

export function makeSessionId(guildId) {
    return `${guildId}-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

export function sanitizeTopic(topic) {
    return String(topic || '')
        .replace(/\s+/g, ' ')
        .replaceAll('·', '-')
        .trim()
        .slice(0, 80);
}

export function duoFooter(sid, turn, by, topic) {
    return `DUO-DEBATE · id=${sid} · turn=${turn} · by=${by} · topic=${sanitizeTopic(topic)}`;
}

export function parseDuoFooter(text) {
    if (!text || !text.startsWith('DUO-DEBATE')) return null;
    const parts = text.split(' · ');
    const out = { raw: text };
    for (const part of parts.slice(1)) {
        const eq = part.indexOf('=');
        if (eq > 0) out[part.slice(0, eq)] = part.slice(eq + 1);
    }
    if (parts.some((p) => p === 'ENDED')) out.ended = true;
    if (parts.some((p) => p === 'VERDICT')) out.verdict = true;
    if (parts.some((p) => p === 'RESULT')) out.result = true;
    return out;
}

export function buildTurnEmbed({ sid, turn, by, topic, argument }) {
    const isNox = by === 'Nox';
    const marker = duoFooter(sid, turn, by, topic);
    return new EmbedBuilder()
        .setColor(isNox ? 0x5865f2 : 0x8b1e2d)
        .setTitle(`⚔️ Duo Debate · Round ${Math.floor(turn / 2) + 1}`)
        // Marker is the description's first line (always rendered) AND the
        // footer — partners parse either, so a missing footer can't stall us.
        .setDescription(
            `${marker}\n**${isNox ? '🔵 ItzNox' : '🔴 ItzMeekly'} ${isNox ? '(FOR)' : '(AGAINST)'}**\n${argument}`,
        )
        .setFooter({ text: marker });
}

export async function generateArgument({ side, topic, opponentText }) {
    const isNox = side === 'Nox';
    const systemPrompt = isNox
        ? 'You are ItzNox, the fun, chaotic defender in a friendly live debate against ItzMeekly (a strict security bot). '
            + 'Argue FOR the topic. Witty but respectful, 2-4 short sentences, plain Discord-friendly text, no headers, no markdown lists.'
        : 'You are ItzMeekly, the strict security-minded opponent in a friendly live debate against ItzNox. '
            + 'Argue AGAINST the topic: attack its flaws, risks and weak points. Sharp but respectful, 2-4 short sentences, plain Discord-friendly text, no headers, no markdown lists.';
    const userMessage = opponentText
        ? `Debate topic: "${topic}"\nYour opponent just said: "${opponentText}"\nMake your next argument.`
        : `Debate topic: "${topic}"\nYou are opening the debate. Make your first argument.`;
    const candidates = [getBotAiConfig(), ...getFallbackConfigs()];
    const answer = await chatWithAIFallback(candidates, userMessage, systemPrompt);
    return answer.slice(0, 1200);
}

export async function generateVerdict({ topic }) {
    const systemPrompt =
        'You are ItzNox, the friendly judge of a live debate between you (FOR the topic) and ItzMeekly (AGAINST). '
        + 'Give a short, balanced verdict in 2-3 sentences summarizing both sides. Do NOT declare a final winner — the audience votes next.';
    const candidates = [getBotAiConfig(), ...getFallbackConfigs()];
    const answer = await chatWithAIFallback(candidates, `Debate topic: "${topic}"`, systemPrompt);
    return answer.slice(0, 1000);
}

export function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function replyWithTyping(channel, build) {
    try {
        await channel.sendTyping();
    } catch { /* typing is best-effort */ }
    await sleep(3500);
    return build();
}

export function logDuo(...args) {
    if (process.env.DUO_DEBUG === '1') logger.info('[DuoDebate]', ...args);
}
