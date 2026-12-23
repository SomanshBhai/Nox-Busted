// aiSetup.js — AI-guided server + ticket panel setup.
// The owner describes how the server should look; the AI returns a strict
// JSON blueprint which we validate/normalise here, preview, then apply with
// normal Discord API calls (categories, channels, roles, welcome, tickets).
import { ChannelType, PermissionFlagsBits } from 'discord.js';
import { logger } from './logger.js';
import { getBotAiConfig, getFallbackConfigs, chatWithAIFallback } from './aiClient.js';
import { getGuildConfig, setGuildConfig } from '../services/config/guildConfig.js';
import { buildTicketPanelPayload } from './ticketPanel.js';
import { updateWelcomeConfig } from './database.js';

const HEX_RE = /^#?[0-9a-fA-F]{6}$/;
const CHANNEL_TYPES = { text: 'text', voice: 'voice', forum: 'forum', announcement: 'announcement', news: 'announcement' };

export function normalizeHex(value, fallback = null) {
    const raw = String(value ?? '').trim();
    if (!HEX_RE.test(raw)) return fallback;
    return raw.startsWith('#') ? raw.toLowerCase() : `#${raw.toLowerCase()}`;
}

function cleanText(value, max) {
    return String(value ?? '')
        .replace(/[\u0000-\u001f\u007f]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, max);
}

export function sanitizeChannelName(name) {
    return String(name ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9\-_\s]/g, '')
        .trim()
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 90) || 'channel';
}

/** Loose key for matching an existing server's names against a blueprint. */
export function matchKey(name) {
    return String(name ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function stemToken(word) {
    const aliases = { info: 'information', infos: 'information', help: 'support', administrator: 'admin' };
    const w = aliases[word] || word;
    return w.length > 3 && w.endsWith('s') ? w.slice(0, -1) : w;
}

function nameTokens(name) {
    return [...new Set(
        String(name ?? '').toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 1).map(stemToken) || [],
    )];
}

/**
 * True when two names very likely refer to the same thing on an existing
 * server: exact after stripping emoji/punctuation, or the smaller word
 * set fully contained in the larger (welcome ≈ 👋welcome,
 * general-chat ≈ general, 📢 Information ≈ info).
 */
export function namesLikelySame(a, b) {
    const ka = matchKey(a);
    const kb = matchKey(b);
    if (ka && ka === kb) return true;
    const ta = nameTokens(a);
    const tb = nameTokens(b);
    if (!ta.length || !tb.length) return false;
    const [small, large] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
    return small.every((w) => large.includes(w));
}

function asArray(value) {
    return Array.isArray(value) ? value : [];
}

/** Pull the first JSON object out of an AI reply (handles ```json fences). */
export function extractJsonObject(text = '') {
    const raw = String(text || '');
    const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const candidate = (fenced ? fenced[1] : raw).trim();
    const first = candidate.indexOf('{');
    if (first === -1) return null;
    const last = candidate.lastIndexOf('}');
    const base = (last > first ? candidate.slice(first, last + 1) : candidate.slice(first));
    const variants = [base, sanitizeJsonish(base), closeTruncatedJson(sanitizeJsonish(base))];
    for (const attempt of variants) {
        if (!attempt) continue;
        try {
            const parsed = JSON.parse(attempt);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        } catch { /* try next repair */ }
    }
    return null;
}

/** Escape raw newlines/tabs inside strings and drop trailing commas before } or ]. */
function sanitizeJsonish(input) {
    let out = '';
    let inString = false;
    let escaped = false;
    for (const ch of input) {
        if (inString) {
            if (escaped) { out += ch; escaped = false; }
            else if (ch === '\\') { out += ch; escaped = true; }
            else if (ch === '"') { inString = false; out += ch; }
            else if (ch === '\n') out += '\\n';
            else if (ch === '\r') out += '\\r';
            else if (ch === '\t') out += '\\t';
            else out += ch;
        } else {
            if (ch === '"') inString = true;
            out += ch;
        }
    }
    return out.replace(/,\s*([}\]])/g, '$1');
}

function scanJsonState(prefix) {
    let inString = false;
    let escaped = false;
    const stack = [];
    for (const ch of prefix) {
        if (inString) {
            if (escaped) escaped = false;
            else if (ch === '\\') escaped = true;
            else if (ch === '"') inString = false;
            continue;
        }
        if (ch === '"') inString = true;
        else if (ch === '{') stack.push('}');
        else if (ch === '[') stack.push(']');
        else if (ch === '}' || ch === ']') stack.pop();
    }
    return { inString, escaped, stack };
}

/** Repair a reply cut off by the token limit: close strings/brackets at the last complete value. */
function closeTruncatedJson(input) {
    const floor = Math.max(0, input.length - 6000);
    for (let cut = input.length; cut > floor; cut--) {
        const prev = input[cut - 1];
        if (prev !== '}' && prev !== ']' && prev !== '"' && !/[0-9a-z]/i.test(prev)) continue;
        const prefix = input.slice(0, cut).replace(/,\s*$/, '');
        const state = scanJsonState(prefix);
        const closed = `${prefix}${state.inString ? '"' : ''}${[...state.stack].reverse().join('')}`;
        try {
            const parsed = JSON.parse(closed);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return closed;
        } catch { /* keep shrinking */ }
    }
    return null;
}

function aiCandidates() {
    const bot = getBotAiConfig();
    const list = [bot, ...getFallbackConfigs()].filter((c) => c?.apiKey);
    return list.filter(
        (c, i, arr) => arr.findIndex((x) => x.provider === c.provider && x.apiKey === c.apiKey) === i,
    );
}

// ---------------------------------------------------------------------------
// Server blueprint
// ---------------------------------------------------------------------------

const PLAN_SYSTEM_PROMPT = [
    'You are a senior Discord server architect. Turn the owner\'s description into a complete, professional server blueprint.',
    'Reply with ONLY a valid JSON object (no markdown, no commentary) with this exact shape:',
    '{"summary":"one sentence design summary","theme":{"label":"theme name","primaryColor":"#RRGGBB","accentColor":"#RRGGBB"},',
    '"roles":[{"name":"Member","color":"#RRGGBB","hoist":false,"mentionable":false}],',
    '"categories":[{"name":"📢 Information","channels":[{"name":"welcome","type":"text","topic":"short channel topic","readOnly":false}]}],',
    '"welcome":{"channel":"welcome","title":"Welcome!","message":"Welcome {user} to {server}!","footer":"Enjoy your stay!"},',
    '"ticketPanel":{"channel":"tickets","title":"Support Tickets","description":"intro line","footer":"Support Team · We reply fast","color":"#5865F2","categories":[{"name":"General Support","description":"one line description"}]}}',
    'Rules:',
    '- 3 to 5 categories, each with 2 to 4 channels (at most 18 channels total). Channel types: text, voice, forum, announcement.',
    '- Put emoji prefixes on category names only; channel names must be lowercase words joined by hyphens (e.g. "general-chat"), no emoji.',
    '- 2 to 5 roles (skip @everyone and bot roles); keep colors matching the theme.',
    '- Include one read-only "rules" text channel and a "welcome" text channel, a voice lounge, and a "tickets" text channel.',
    '- ticketPanel.categories: 3 to 5 relevant support categories with short one-line descriptions.',
    '- welcome.message may use {user} and {server} placeholders.',
    '- Keep every topic/description under 12 words so the JSON stays compact; always close the JSON object completely.',
    '- Match the owner\'s language, vibe and requested features precisely; be creative but realistic for a real Discord community.',
].join('\n');

export function normalizeServerPlan(raw = {}) {
    const themeRaw = raw.theme && typeof raw.theme === 'object' ? raw.theme : {};
    const plan = {
        summary: cleanText(raw.summary, 300),
        theme: {
            label: cleanText(themeRaw.label, 40) || 'Custom',
            primaryColor: normalizeHex(themeRaw.primaryColor) || '#5865F2',
            accentColor: normalizeHex(themeRaw.accentColor) || '#EB459E',
        },
        roles: [],
        categories: [],
        welcome: null,
        ticketPanel: null,
    };

    for (const role of asArray(raw.roles).slice(0, 6)) {
        const name = cleanText(typeof role === 'string' ? role : role?.name, 80);
        if (!name || name === '@everyone') continue;
        plan.roles.push({
            name,
            color: normalizeHex(role?.color),
            hoist: Boolean(role?.hoist),
            mentionable: Boolean(role?.mentionable),
        });
    }

    let channelCount = 0;
    for (const cat of asArray(raw.categories).slice(0, 8)) {
        const catName = cleanText(cat?.name, 80);
        if (!catName) continue;
        const channels = [];
        for (const ch of asArray(cat?.channels).slice(0, 14)) {
            if (channelCount >= 60) break;
            const name = sanitizeChannelName(typeof ch === 'string' ? ch : ch?.name);
            const type = CHANNEL_TYPES[String(ch?.type || 'text').toLowerCase()] || 'text';
            const topic = cleanText(ch?.topic ?? ch?.description, 1024);
            channels.push({
                name,
                type,
                ...(topic && type !== 'voice' ? { topic } : {}),
                ...(ch?.readOnly && type === 'text' ? { readOnly: true } : {}),
            });
            channelCount += 1;
        }
        if (channels.length) plan.categories.push({ name: catName, channels });
    }

    if (raw.welcome && typeof raw.welcome === 'object') {
        plan.welcome = {
            channel: sanitizeChannelName(raw.welcome.channel || 'welcome'),
            title: cleanText(raw.welcome.title, 100) || 'Welcome!',
            message: cleanText(raw.welcome.message, 800) || 'Welcome {user} to {server}!',
            footer: cleanText(raw.welcome.footer, 120) || 'Enjoy your stay in {server}!',
        };
    }

    if (raw.ticketPanel && typeof raw.ticketPanel === 'object') {
        const tp = raw.ticketPanel;
        const cats = [];
        for (const c of asArray(tp.categories).slice(0, 8)) {
            const name = cleanText(c?.name, 80);
            if (!name) continue;
            cats.push({
                name,
                description: cleanText(c?.description ?? c?.purpose, 160) || `Open a ticket for ${name.toLowerCase()} assistance.`,
            });
        }
        plan.ticketPanel = {
            channel: sanitizeChannelName(tp.channel || 'tickets'),
            title: cleanText(tp.title, 256) || 'Support Tickets',
            description: cleanText(tp.description, 1000) || 'Need help? Open a ticket below and our team will assist you shortly.',
            footer: cleanText(tp.footer, 200) || 'Support Team · We reply as fast as we can',
            color: normalizeHex(tp.color) || plan.theme.primaryColor,
            categories: cats,
        };
    }
    return plan;
}

function jsonLooksComplete(text) {
    const raw = String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
    return raw.startsWith('{') && raw.endsWith('}');
}

export async function generateServerPlan(description) {
    const candidates = aiCandidates();
    if (!candidates.length) {
        throw new Error('No AI provider is configured. Add a free API key with `/ai setkey` or ask an admin to set one in .env.');
    }
    const ask = (extra = '') => chatWithAIFallback(
        candidates,
        `Owner's description of the server they want:\n"""${String(description).slice(0, 1500)}"""\n\nDesign the complete server blueprint now.${extra}`,
        PLAN_SYSTEM_PROMPT,
        { maxTokens: 3200 },
    );

    let reply = await ask();
    let parsed = extractJsonObject(reply);
    if (!parsed || !jsonLooksComplete(reply)) {
        const partial = parsed;
        logger.warn(
            `AI setup: blueprint reply was ${parsed ? 'cut short' : 'unreadable'} (${String(reply || '').length} chars); retrying with a compact request`,
        );
        try {
            const retryReply = await ask(
                '\n\nIMPORTANT: Keep it compact — at most 4 categories with 2-3 short channels each, short topics/descriptions — and return ONE complete valid JSON object.',
            );
            const retryParsed = extractJsonObject(retryReply);
            if (retryParsed) {
                const partialPlan = partial ? normalizeServerPlan(partial) : null;
                const retryPlan = normalizeServerPlan(retryParsed);
                const better = !partialPlan || retryPlan.categories.length >= partialPlan.categories.length;
                if (better) {
                    parsed = retryParsed;
                    reply = retryReply;
                }
            }
        } catch (error) {
            logger.warn(`AI setup: compact retry failed: ${error?.message || error}`);
        }
    }

    if (!parsed) {
        const text = String(reply || '');
        logger.warn(
            `AI setup: blueprint was not valid JSON (${text.length} chars) start=${JSON.stringify(text.slice(0, 120))} end=${JSON.stringify(text.slice(-80))}`,
        );
        throw new Error('The AI returned an unreadable blueprint. Try again with a clearer description.');
    }
    const plan = normalizeServerPlan(parsed);
    if (!plan.categories.length) throw new Error('The AI blueprint had no usable channels. Try describing the server in a bit more detail.');
    return plan;
}

/** Markdown preview of a server blueprint (used in the preview embed + final report). */
export function summarizeServerPlan(plan) {
    const lines = [];
    if (plan.summary) lines.push(`*${plan.summary}*`);
    lines.push(`🎨 **Theme:** ${plan.theme.label} · \`${plan.theme.primaryColor}\` / \`${plan.theme.accentColor}\``);
    if (plan.roles.length) lines.push(`👑 **Roles:** ${plan.roles.map((r) => r.name).join(' · ')}`);
    for (const cat of plan.categories) {
        const chans = cat.channels
            .map((c) => {
                if (c.type === 'voice') return `🔊 ${c.name}`;
                if (c.type === 'forum') return `💬 ${c.name}`;
                if (c.type === 'announcement') return `📣 ${c.name}`;
                return `#${c.name}`;
            })
            .join('  ');
        lines.push(`▸ **${cat.name}**\n${chans}`);
    }
    if (plan.welcome) lines.push(`👋 **Welcome:** in #${plan.welcome.channel} — "${plan.welcome.title}"`);
    if (plan.ticketPanel) {
        const names = plan.ticketPanel.categories.map((c) => c.name).join(' · ');
        lines.push(`🎫 **Ticket panel:** "${plan.ticketPanel.title}" in #${plan.ticketPanel.channel}${names ? ` — ${names}` : ''}`);
    }
    return lines.join('\n').slice(0, 4000);
}

function findTextChannel(guild, name, fallbackIncludes) {
    const wanted = sanitizeChannelName(name);
    const all = [...guild.channels.cache.values()];
    const isTexty = (c) => c.isTextBased?.() || c.type === ChannelType.GuildText;
    const byExact = all.find((c) => c.name.toLowerCase() === wanted && isTexty(c));
    if (byExact) return byExact;
    const byLikely = all.find((c) => isTexty(c) && namesLikelySame(wanted, c.name));
    if (byLikely) return byLikely;
    if (fallbackIncludes) {
        return all.find(
            (c) => c.type === ChannelType.GuildText && c.name.toLowerCase().includes(fallbackIncludes),
        );
    }
    return null;
}

function findExistingCategory(guild, name) {
    const cats = [...guild.channels.cache.values()].filter((c) => c.type === ChannelType.GuildCategory);
    return (
        cats.find((c) => c.name.toLowerCase() === String(name).toLowerCase())
        || cats.find((c) => namesLikelySame(name, c.name))
        || null
    );
}

function channelTypeCompatible(plannedType, channel) {
    if (plannedType === 'voice') return channel.type === ChannelType.GuildVoice;
    if (plannedType === 'forum') return channel.type === ChannelType.GuildForum || channel.type === ChannelType.GuildText;
    if (plannedType === 'announcement') return channel.type === ChannelType.GuildNews || channel.type === ChannelType.GuildText;
    return channel.type === ChannelType.GuildText || channel.type === ChannelType.GuildNews;
}

function findExistingChannel(guild, planned, claimedIds) {
    const all = [...guild.channels.cache.values()].filter(
        (c) => c.type !== ChannelType.GuildCategory && !claimedIds.has(c.id),
    );
    return (
        all.find((c) => namesLikelySame(planned.name, c.name) && channelTypeCompatible(planned.type, c))
        || null
    );
}

/**
 * Apply a server blueprint to a guild. Reuses existing categories/channels
 * with matching names; creates what is missing. Returns human-readable lines.
 */
export async function applyServerPlan(client, guild, plan) {
    const lines = [];
    const me = guild.members.me;
    if (!me?.permissions.has(PermissionFlagsBits.ManageChannels)) {
        return { lines: ['⚠️ I need the **Manage Channels** permission to build the server.'] };
    }

    // Roles first (optional if bot lacks Manage Roles)
    if (plan.roles?.length) {
        if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
            lines.push('⚠️ Roles skipped — I need the **Manage Roles** permission.');
        } else {
            const createdRoles = [];
            for (const role of plan.roles) {
                const exists = guild.roles.cache.some((r) => r.id !== guild.roles.everyone?.id && namesLikelySame(role.name, r.name));
                if (exists) continue;
                try {
                    const created = await guild.roles.create({
                        name: role.name,
                        ...(role.color ? { color: role.color } : {}),
                        hoist: role.hoist,
                        mentionable: role.mentionable,
                        reason: 'AI server setup',
                    });
                    if (created?.id) guild.roles.cache.set(created.id, created);
                    createdRoles.push(role.name);
                } catch (error) {
                    logger.warn(`AI setup: role "${role.name}" failed:`, error.message);
                }
            }
            lines.push(
                createdRoles.length
                    ? `✅ Created ${createdRoles.length} role${createdRoles.length === 1 ? '' : 's'}: ${createdRoles.join(', ')}`
                    : '✔️ Roles already exist',
            );
        }
    }

    let createdCats = 0;
    let createdChannels = 0;
    let reused = 0;
    let moved = 0;
    const claimedIds = new Set();
    for (const cat of plan.categories) {
        let category = findExistingCategory(guild, cat.name);
        if (!category) {
            try {
                category = await guild.channels.create({
                    name: cat.name,
                    type: ChannelType.GuildCategory,
                    reason: 'AI server setup',
                });
                createdCats += 1;
            } catch (error) {
                logger.warn(`AI setup: category "${cat.name}" failed:`, error.message);
                continue;
            }
        }
        for (const ch of cat.channels) {
            // Existing-server friendly: reuse a likely-matching channel
            // anywhere in the guild and move it under this category
            // instead of creating a duplicate. Nothing is ever deleted.
            const existing = findExistingChannel(guild, ch, claimedIds);
            if (existing) {
                claimedIds.add(existing.id);
                reused += 1;
                if (existing.parentId !== category.id) {
                    try {
                        await existing.setParent(category.id, { lockPermissions: false });
                        moved += 1;
                    } catch (error) {
                        logger.warn(`AI setup: moving channel "${existing.name}" failed: ${error?.message || error}`);
                    }
                }
                continue;
            }
            const type =
                ch.type === 'voice'
                    ? ChannelType.GuildVoice
                    : ch.type === 'forum'
                      ? ChannelType.GuildForum
                      : ch.type === 'announcement'
                        ? ChannelType.GuildNews
                        : ChannelType.GuildText;
            try {
                const payload = { name: ch.name, type, parent: category.id, reason: 'AI server setup' };
                if (ch.topic && type !== ChannelType.GuildVoice) payload.topic = ch.topic;
                if (ch.readOnly && type === ChannelType.GuildText) {
                    payload.permissionOverwrites = [
                        { id: guild.roles.everyone.id, deny: [PermissionFlagsBits.SendMessages] },
                    ];
                }
                let createdChannel = null;
                try {
                    createdChannel = await guild.channels.create(payload);
                } catch (error) {
                    // Announcement (news) channels only exist in Community
                    // servers — fall back to a normal text channel there.
                    if (type === ChannelType.GuildNews) {
                        createdChannel = await guild.channels.create({ ...payload, type: ChannelType.GuildText });
                    } else {
                        throw error;
                    }
                }
                if (createdChannel?.id) claimedIds.add(createdChannel.id);
                createdChannels += 1;
            } catch (error) {
                logger.warn(`AI setup: channel "${ch.name}" failed: ${error?.code || ''} ${error?.message || error}`);
            }
        }
    }
    lines.push(`✅ Built **${plan.categories.length}** categories · **${createdChannels}** new channels · ${reused} reused${moved ? ` · ${moved} moved into place` : ''} · nothing deleted`);

    // Welcome system
    if (plan.welcome) {
        const channel = findTextChannel(guild, plan.welcome.channel, 'welcome');
        if (channel) {
            try {
                await updateWelcomeConfig(client, guild.id, {
                    enabled: true,
                    channelId: channel.id,
                    welcomeMessage: plan.welcome.message,
                    welcomeEmbed: {
                        title: plan.welcome.title,
                        description: plan.welcome.message,
                        color: plan.theme.primaryColor,
                        thumbnail: true,
                        footer: plan.welcome.footer,
                    },
                });
                lines.push(`✅ Welcome system enabled in ${channel.toString()}`);
            } catch (error) {
                logger.warn('AI setup: welcome config failed:', error.message);
                lines.push('⚠️ Could not enable the welcome system automatically.');
            }
        } else {
            lines.push('⚠️ No welcome channel found — skipped welcome setup.');
        }
    }

    // Ticket panel
    if (plan.ticketPanel) {
        try {
            const tp = plan.ticketPanel;
            const cfg = (await getGuildConfig(client, guild.id)) || {};
            const channel =
                findTextChannel(guild, tp.channel, 'ticket') ||
                (cfg.ticketPanelChannelId ? guild.channels.cache.get(cfg.ticketPanelChannelId) : null);
            if (!channel) {
                lines.push('⚠️ Ticket panel skipped — no ticket channel found in the blueprint.');
            } else {
                const panelConfig = {
                    ticketPanelMessage: tp.description,
                    panelDescription: tp.description,
                    panelTitle: tp.title,
                    panelFooter: tp.footer,
                    panelColor: tp.color,
                    ticketCategories: tp.categories,
                    ticketButtonLabel: 'Open a Ticket',
                    showCategories: true,
                };
                const payload = await buildTicketPanelPayload(panelConfig);
                let panelMessage = null;
                if (cfg.ticketPanelChannelId === channel.id && cfg.ticketPanelMessageId) {
                    const old = await channel.messages.fetch(cfg.ticketPanelMessageId).catch(() => null);
                    if (old && old.editable) {
                        await old.edit(payload).catch(() => null);
                        panelMessage = old;
                    }
                }
                if (!panelMessage) panelMessage = await channel.send(payload);

                // Ticket storage categories (existing config is preserved)
                let ticketCategoryId = cfg.ticketCategoryId || null;
                let ticketClosedCategoryId = cfg.ticketClosedCategoryId || null;
                const ensureCat = async (name) => {
                    const found = guild.channels.cache.find(
                        (c) => c.type === ChannelType.GuildCategory && c.name.toLowerCase() === name.toLowerCase(),
                    );
                    if (found) return found;
                    return guild.channels.create({ name, type: ChannelType.GuildCategory, reason: 'AI server setup' });
                };
                if (!ticketCategoryId || !guild.channels.cache.has(ticketCategoryId)) {
                    ticketCategoryId = (await ensureCat('🎫｜Tickets')).id;
                }
                if (!ticketClosedCategoryId || !guild.channels.cache.has(ticketClosedCategoryId)) {
                    ticketClosedCategoryId = (await ensureCat('🔒｜Closed Tickets')).id;
                }

                cfg.ticketPanelChannelId = channel.id;
                cfg.ticketPanelMessageId = panelMessage.id;
                cfg.ticketPanelMessage = tp.description;
                cfg.panelDescription = tp.description;
                cfg.panelTitle = tp.title;
                cfg.panelFooter = tp.footer;
                cfg.panelColor = tp.color;
                cfg.ticketCategories = tp.categories;
                cfg.ticketButtonLabel = 'Open a Ticket';
                cfg.showCategories = true;
                cfg.ticketCategoryId = ticketCategoryId;
                cfg.ticketClosedCategoryId = ticketClosedCategoryId;
                cfg.ticketStaffRoleId = cfg.ticketStaffRoleId || null;
                cfg.maxTicketsPerUser = cfg.maxTicketsPerUser || 3;
                if (typeof cfg.dmOnClose !== 'boolean') cfg.dmOnClose = true;
                cfg.aiSetup = {
                    summary: plan.summary || '',
                    theme: plan.theme,
                    appliedAt: Date.now(),
                };
                await setGuildConfig(client, guild.id, cfg);
                lines.push(`✅ Ticket panel saved and posted in ${channel.toString()}`);
            }
        } catch (error) {
            logger.warn('AI setup: ticket panel failed:', error.message);
            lines.push('⚠️ Ticket panel could not be configured — run `/ticket dashboard` to set it up.');
        }
    }

    if (!plan.welcome && !plan.ticketPanel) {
        try {
            const cfg = (await getGuildConfig(client, guild.id)) || {};
            cfg.aiSetup = { summary: plan.summary || '', theme: plan.theme, appliedAt: Date.now() };
            await setGuildConfig(client, guild.id, cfg);
        } catch { /* non-fatal */ }
    }

    const uniq = [...new Set(lines)];
    return { lines: uniq };
}

// ---------------------------------------------------------------------------
// AI ticket panel customization
// ---------------------------------------------------------------------------

const PANEL_SYSTEM_PROMPT = [
    'You are a senior Discord community designer. Restyle a premium support ticket panel from the owner\'s description.',
    'Reply with ONLY valid JSON (no markdown, no commentary):',
    '{"title":"Support Tickets","description":"short premium intro line","footer":"Support Team · avg reply under 1 hour","color":"#5865F2","buttonLabel":"Open a Ticket","categories":[{"name":"General Support","description":"one line description"}]}',
    'Rules: title <= 256 chars; description <= 1000 chars (one short paragraph); footer <= 200 chars; color is #RRGGBB; buttonLabel <= 80 chars; 2 to 8 categories with short one-line descriptions. Match the owner\'s language and desired vibe.',
].join('\n');

export function normalizePanelPlan(raw = {}) {
    const cats = [];
    for (const c of asArray(raw.categories).slice(0, 8)) {
        const name = cleanText(c?.name, 80);
        if (!name) continue;
        cats.push({
            name,
            description: cleanText(c?.description ?? c?.purpose, 160) || `Open a ticket for ${name.toLowerCase()} assistance.`,
        });
    }
    return {
        title: cleanText(raw.title, 256) || 'Support Tickets',
        description: cleanText(raw.description, 1000) || 'Need help? Open a ticket below and our team will assist you shortly.',
        footer: cleanText(raw.footer, 200) || 'Support Team · We reply as fast as we can',
        color: normalizeHex(raw.color) || '#5865F2',
        buttonLabel: cleanText(raw.buttonLabel, 80) || 'Open a Ticket',
        categories: cats,
    };
}

export async function generatePanelCustomization(description) {
    const candidates = aiCandidates();
    if (!candidates.length) {
        throw new Error('No AI provider is configured. Add a free API key with `/ai setkey` or ask an admin to set one in .env.');
    }
    const reply = await chatWithAIFallback(
        candidates,
        `Owner's description of how they want the ticket panel to look:\n"""${String(description).slice(0, 1000)}"""\n\nReturn the restyled panel JSON now.`,
        PANEL_SYSTEM_PROMPT,
        { maxTokens: 1400 },
    );
    const parsed = extractJsonObject(reply);
    if (!parsed) throw new Error('The AI returned an unreadable panel design. Try again with a clearer description.');
    return normalizePanelPlan(parsed);
}

export async function applyPanelCustomization(client, guild, panel) {
    const cfg = (await getGuildConfig(client, guild.id)) || {};
    const panelConfig = {
        ticketPanelMessage: panel.description,
        panelDescription: panel.description,
        panelTitle: panel.title,
        panelFooter: panel.footer,
        panelColor: panel.color,
        ticketCategories: panel.categories,
        ticketButtonLabel: panel.buttonLabel,
        showCategories: true,
    };
    let edited = false;
    let posted = false;

    let channel = cfg.ticketPanelChannelId ? guild.channels.cache.get(cfg.ticketPanelChannelId) : null;
    const payload = await buildTicketPanelPayload(panelConfig);

    if (channel && cfg.ticketPanelMessageId) {
        const old = await channel.messages.fetch(cfg.ticketPanelMessageId).catch(() => null);
        if (old && old.editable) {
            await old.edit(payload).catch(() => null);
            edited = true;
        }
    }
    if (!edited && !channel) {
        // No panel yet — try the first tickets-like text channel so the AI
        // restyle can be previewed immediately.
        channel = findTextChannel(guild, 'tickets', 'ticket');
        if (channel) {
            const msg = await channel.send(payload).catch(() => null);
            if (msg) {
                cfg.ticketPanelChannelId = channel.id;
                cfg.ticketPanelMessageId = msg.id;
                posted = true;
            }
        }
    }

    cfg.panelTitle = panel.title;
    cfg.panelDescription = panel.description;
    cfg.ticketPanelMessage = panel.description;
    cfg.panelFooter = panel.footer;
    cfg.panelColor = panel.color;
    cfg.ticketCategories = panel.categories;
    cfg.showCategories = true;
    cfg.ticketButtonLabel = panel.buttonLabel;
    cfg.maxTicketsPerUser = cfg.maxTicketsPerUser || 3;
    if (typeof cfg.dmOnClose !== 'boolean') cfg.dmOnClose = true;
    await setGuildConfig(client, guild.id, cfg);
    return { edited, posted, panel };
}

// ---------------------------------------------------------------------------
// Pending blueprints for the "which bot?" buttons (15-minute TTL)
// ---------------------------------------------------------------------------

const pendingPlans = new Map();
const PLAN_TTL_MS = 15 * 60 * 1000;

export function storePendingPlan(userId, guildId, plan) {
    const now = Date.now();
    for (const [key, entry] of pendingPlans) {
        if (entry.expiresAt < now) pendingPlans.delete(key);
    }
    const id = Math.random().toString(36).slice(2, 10);
    pendingPlans.set(id, { userId, guildId, plan, expiresAt: now + PLAN_TTL_MS });
    return id;
}

export function getPendingPlan(id) {
    const entry = pendingPlans.get(String(id || ''));
    if (!entry) return null;
    if (entry.expiresAt < Date.now()) {
        pendingPlans.delete(String(id));
        return null;
    }
    return entry;
}

export function deletePendingPlan(id) {
    pendingPlans.delete(String(id || ''));
}
