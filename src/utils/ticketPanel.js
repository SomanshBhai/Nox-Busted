// ticketPanel.js — shared support-ticket panel embed/payload builder.
// Presentation only: the creation flow stays the single `create_ticket`
// button (handlers/ticketButtons.js) + reason modal. Category blocks below
// are descriptive guidance (config.ticketCategories when present, else
// sensible defaults) unless a future config supplies selectable categories.
// Config keys (guild config, flat): panelTitle, panelDescription,
// panelFooter, panelColor (int), panelImage (URL), showCategories (bool),
// ticketCategories (optional [{name,purpose|description}]). Legacy
// ticketPanelMessage/ticketButtonLabel remain honoured.

import path from 'path';
import { fileURLToPath } from 'url';
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, EmbedBuilder } from 'discord.js';
import { logger } from './logger.js';

export const TICKET_PANEL_DEFAULTS = {
  title: '🎫 Support Tickets',
  intro: 'Need help with an order, a server, or an account issue? Open a ticket below and our staff will get back to you as soon as possible.',
  footer: 'Please select a category below and provide all required details correctly for faster support.',
  color: 0x5865f2,
};
export const TICKET_PANEL_BANNER_NAME = 'ticket-panel-banner.png';
const ATTACHMENT_URL = `attachment://${TICKET_PANEL_BANNER_NAME}`;
const DIVIDER = '─────────────────';
const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DEFAULT_TICKET_CATEGORIES = [
  { name: 'General Support', description: 'Questions and help with your account or services.' },
  { name: 'Billing & Orders', description: 'Payments, invoices, renewals and order issues.' },
  { name: 'Technical Issue', description: 'Bugs, outages and something not working as expected.' },
  { name: 'Report a Problem', description: 'Report a user, message or rule-breaking behaviour.' },
];

export function normalizePanelColor(value) {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 0xffffff) return value;
  if (typeof value === 'string') {
    const hex = value.trim().replace(/^#/, '').replace(/^0x/i, '');
    if (/^[0-9a-fA-F]{6}$/.test(hex)) return parseInt(hex, 16);
  }
  return TICKET_PANEL_DEFAULTS.color;
}

export function normalizePanelImageUrl(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    return (url.protocol === 'http:' || url.protocol === 'https:') ? url.href : null;
  } catch { return null; }
}

export function defaultCategoryDescription(name = '') {
  const n = String(name).toLowerCase();
  if (/(bill|order|payment|invoice|renew|price|refund|shop|store)/.test(n)) return 'Payments, invoices, renewals and order issues.';
  if (/(tech|bug|error|outage|server|broken|issue|website|panel)/.test(n)) return 'Bugs, outages and something not working as expected.';
  if (/(report|abuse|appeal|ban|moderat|complaint|rule)/.test(n)) return 'Report a user, message or rule-breaking behaviour.';
  if (/(partner|collab|business|sponsor)/.test(n)) return 'Partnership and collaboration enquiries.';
  return 'Questions and help with your account or services.';
}

function normalizeCategory(entry) {
  if (typeof entry === 'string') {
    const name = entry.trim().slice(0, 80);
    return name ? { name, description: defaultCategoryDescription(name) } : null;
  }
  if (entry && typeof entry === 'object') {
    const name = String(entry.name ?? entry.title ?? entry.label ?? '').trim().slice(0, 80);
    if (!name) return null;
    const description = String(entry.purpose ?? entry.description ?? '').trim().slice(0, 160) || defaultCategoryDescription(name);
    return { name, description };
  }
  return null;
}

export function getPanelCategories(config = {}) {
  const raw = Array.isArray(config.ticketCategories) ? config.ticketCategories : [];
  const categories = raw.map(normalizeCategory).filter(Boolean).slice(0, 8);
  return categories.length ? categories : DEFAULT_TICKET_CATEGORIES;
}

export function buildTicketPanelEmbed(config = {}) {
  const title = String(config.panelTitle ?? config.ticketPanelTitle ?? TICKET_PANEL_DEFAULTS.title).trim().slice(0, 256) || TICKET_PANEL_DEFAULTS.title;
  const intro = String(config.panelDescription ?? config.ticketPanelMessage ?? TICKET_PANEL_DEFAULTS.intro).trim() || TICKET_PANEL_DEFAULTS.intro;
  const footer = String(config.panelFooter ?? config.ticketPanelFooter ?? TICKET_PANEL_DEFAULTS.footer).trim().slice(0, 2048) || TICKET_PANEL_DEFAULTS.footer;
  const sections = [intro];
  if (config.showCategories !== false) {
    const blocks = getPanelCategories(config).map(c => `▸ **${c.name}**\n${c.description}`);
    sections.push(`${DIVIDER}\n${blocks.join(`\n${DIVIDER}\n`)}`);
  }
  sections.push(DIVIDER, 'Click the button below to create a ticket — please include all relevant details.');
  const imageUrl = normalizePanelImageUrl(config.panelImage ?? config.ticketPanelImage);
  const embed = new EmbedBuilder()
    .setTitle(title)
    .setDescription(sections.join('\n\n').slice(0, 4096))
    .setColor(normalizePanelColor(config.panelColor ?? config.ticketPanelColor))
    .setFooter({ text: footer });
  embed.setImage(imageUrl || ATTACHMENT_URL);
  return embed;
}

export function buildTicketPanelButtonRow(config = {}, emoji = '📩') {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('create_ticket')
      .setLabel(String(config.ticketButtonLabel || 'Create Ticket').slice(0, 80))
      .setStyle(ButtonStyle.Primary)
      .setEmoji(emoji),
  );
}

// --- Generated banner (cached buffer; recreated AttachmentBuilder per send) ---
let bannerBuffer = null;
let bannerPromise = null;

async function generateBannerBuffer() {
  const { createCanvas, GlobalFonts } = await import('@napi-rs/canvas');
  try {
    const fontsDir = path.join(__dirname, '../../assets/fonts');
    GlobalFonts.registerFromPath(path.join(fontsDir, 'DejaVuSans.ttf'), 'TicketPanelSans');
    GlobalFonts.registerFromPath(path.join(fontsDir, 'DejaVuSans-Bold.ttf'), 'TicketPanelSans-Bold');
  } catch { /* fall back to canvas default sans */ }
  const W = 1200, H = 420;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  const sky = ctx.createLinearGradient(0, 0, W, H);
  sky.addColorStop(0, '#0b1020'); sky.addColorStop(0.55, '#111827'); sky.addColorStop(1, '#172554');
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  const glow = ctx.createRadialGradient(W * 0.82, H * 0.3, 20, W * 0.82, H * 0.3, 460);
  glow.addColorStop(0, 'rgba(88,101,242,0.55)'); glow.addColorStop(1, 'rgba(88,101,242,0)');
  ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#5865f2'; ctx.fillRect(72, 118, 92, 10);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 84px TicketPanelSans-Bold, sans-serif'; ctx.textBaseline = 'middle';
  ctx.fillText('SUPPORT TICKETS', 72, 200);
  ctx.fillStyle = '#b6c2e8'; ctx.font = '38px TicketPanelSans, sans-serif';
  ctx.fillText('Professional support  •  Fast response', 74, 282);
  ctx.fillStyle = '#5865f2'; ctx.fillRect(0, H - 8, W, 8);
  if (typeof canvas.encode === 'function') return Buffer.from(await canvas.encode('png'));
  return Buffer.from(canvas.toBuffer('image/png'));
}

export async function getTicketPanelBannerAttachment(config = {}) {
  if (normalizePanelImageUrl(config.panelImage ?? config.ticketPanelImage)) return null;
  try {
    if (!bannerBuffer) {
      bannerPromise ??= generateBannerBuffer();
      bannerBuffer = await bannerPromise;
    }
    return bannerBuffer ? new AttachmentBuilder(bannerBuffer, { name: TICKET_PANEL_BANNER_NAME }) : null;
  } catch (error) {
    bannerPromise = null;
    logger.warn('Ticket panel banner generation failed, sending without image:', error.message);
    return null;
  }
}

/** Full send/edit payload. If banner generation fails, drops the attachment image. */
export async function buildTicketPanelPayload(config = {}, { emoji } = {}) {
  const embed = buildTicketPanelEmbed(config);
  const attachment = await getTicketPanelBannerAttachment(config);
  if (!attachment && !normalizePanelImageUrl(config.panelImage ?? config.ticketPanelImage)) {
    embed.setImage(null);
  }
  return {
    embeds: [embed],
    components: [buildTicketPanelButtonRow(config, emoji)],
    ...(attachment ? { files: [attachment] } : {}),
  };
}
