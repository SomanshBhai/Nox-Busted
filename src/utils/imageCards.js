// imageCards.js — generated PNG cards for leveling + welcome (Lvly-style).
// Dark Duo theme: deep navy night-forest background, blurple->cyan accents.
// Falls back are handled by callers (plain text/embed) if generation fails.

import path from 'path';
import { fileURLToPath } from 'url';
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { logger } from './logger.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const FONTS_DIR = path.join(__dirname, '../../assets/fonts');
const FONT_REGULAR = 'CardSans';
const FONT_BOLD = 'CardSans-Bold';

let fontsReady = false;
function ensureFonts() {
  if (fontsReady) return;
  fontsReady = true;
  try {
    GlobalFonts.registerFromPath(path.join(FONTS_DIR, 'DejaVuSans.ttf'), FONT_REGULAR);
    GlobalFonts.registerFromPath(path.join(FONTS_DIR, 'DejaVuSans-Bold.ttf'), FONT_BOLD);
  } catch (error) {
    logger.warn('Could not register card fonts, falling back to default sans:', error.message);
  }
}

function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || 'user');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function drawPines(ctx, W, baseY, minH, maxH, color, rng, step = 34) {
  ctx.fillStyle = color;
  for (let x = -20; x < W + 20; x += step) {
    const h = minH + rng() * (maxH - minH);
    const w = h * 0.42;
    const cx = x + rng() * 10;
    // three stacked triangles
    for (let i = 0; i < 3; i++) {
      const ty = baseY - h * (0.35 * i);
      const tw = w * (1 - i * 0.22);
      ctx.beginPath();
      ctx.moveTo(cx - tw / 2, ty);
      ctx.lineTo(cx + tw / 2, ty);
      ctx.lineTo(cx, ty - h * 0.42);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillRect(cx - 2, baseY - h * 0.25, 4, h * 0.25);
  }
}

function drawBackground(ctx, W, H, seedStr) {
  const rng = mulberry32(hashSeed(seedStr));
  const sky = ctx.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#070b1d');
  sky.addColorStop(0.55, '#12233f');
  sky.addColorStop(1, '#0a1626');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);

  // stars
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 90; i++) {
    ctx.globalAlpha = 0.15 + rng() * 0.75;
    const r = 0.7 + rng() * 1.8;
    ctx.beginPath();
    ctx.arc(rng() * W, rng() * H * 0.65, r, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // moon + glow
  const mx = W * 0.6 + rng() * 40;
  const my = 56 + rng() * 18;
  const glow = ctx.createRadialGradient(mx, my, 8, mx, my, 90);
  glow.addColorStop(0, 'rgba(191,219,254,0.35)');
  glow.addColorStop(1, 'rgba(191,219,254,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(mx - 90, my - 90, 180, 180);
  ctx.beginPath();
  ctx.arc(mx, my, 30, 0, Math.PI * 2);
  ctx.fillStyle = '#dbeafe';
  ctx.fill();

  // pine layers (far -> near)
  drawPines(ctx, W, H * 0.78, 60, 120, '#10233c', rng, 44);
  drawPines(ctx, W, H * 0.9, 80, 160, '#0a1828', rng, 38);
  drawPines(ctx, W, H + 6, 100, 190, '#050c16', rng, 46);

  // fog at the bottom
  const fog = ctx.createLinearGradient(0, H * 0.72, 0, H);
  fog.addColorStop(0, 'rgba(148,197,255,0)');
  fog.addColorStop(1, 'rgba(148,197,255,0.14)');
  ctx.fillStyle = fog;
  ctx.fillRect(0, H * 0.72, W, H * 0.28);

  // vignette
  const vig = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, W * 0.62);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);
}

async function loadAvatarImage(user) {
  const url = typeof user?.displayAvatarURL === 'function'
    ? user.displayAvatarURL({ extension: 'png', size: 256 })
    : user?.avatarURL;
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    return await loadImage(buf);
  } catch {
    return null;
  }
}

function isHex(v) { return typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v); }
function mixWithWhite(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.round(((n >> 16) & 255) * (1 - amt) + 255 * amt);
  const g = Math.round(((n >> 8) & 255) * (1 - amt) + 255 * amt);
  const b = Math.round((n & 255) * (1 - amt) + 255 * amt);
  return `rgb(${r},${g},${b})`;
}

// Custom card backgrounds: fetched+decoded once per URL (10 min TTL), 5s timeout, any failure -> generated art.
const bgCache = new Map();
async function loadCustomBackground(url) {
  if (!url) return null;
  const hit = bgCache.get(url);
  if (hit && hit.expires > Date.now()) return hit.img;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    if (!buf.length || buf.length > 8 * 1024 * 1024) throw new Error('background too large/empty');
    const img = await loadImage(buf);
    bgCache.set(url, { img, expires: Date.now() + 10 * 60 * 1000 });
    return img;
  } catch (e) {
    logger.warn('Custom card background failed, using generated art:', e.message);
    bgCache.set(url, { img: null, expires: Date.now() + 60 * 1000 });
    return null;
  }
}

function drawCover(ctx, img, W, H, regionH = H) {
  const scale = Math.max(W / img.width, regionH / img.height);
  const w = img.width * scale;
  const h = img.height * scale;
  ctx.drawImage(img, (W - w) / 2, (regionH - h) / 2, w, h);
}

async function drawAvatar(ctx, user, cx, cy, r, accent = '#5865F2', accentLight = '#22d3ee') {
  const img = await loadAvatarImage(user);
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  if (img) {
    const scale = Math.max((r * 2) / img.width, (r * 2) / img.height);
    const w = img.width * scale;
    const h = img.height * scale;
    ctx.drawImage(img, cx - w / 2, cy - h / 2, w, h);
  } else {
    const grad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
    grad.addColorStop(0, accent);
    grad.addColorStop(1, accentLight);
    ctx.fillStyle = grad;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    const initial = String(user?.username || '?').trim().charAt(0).toUpperCase() || '?';
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(r * 0.95)}px '${FONT_BOLD}', sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initial, cx, cy + 2);
  }
  ctx.restore();
  // accent ring
  const ring = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
  ring.addColorStop(0, accent);
  ring.addColorStop(1, accentLight);
  ctx.beginPath();
  ctx.arc(cx, cy, r + 3, 0, Math.PI * 2);
  ctx.strokeStyle = ring;
  ctx.lineWidth = 6;
  ctx.stroke();
}

function fitFont(ctx, text, maxWidth, startSize, family) {
  let size = startSize;
  ctx.font = `700 ${size}px '${family}', sans-serif`;
  while (ctx.measureText(text).width > maxWidth && size > 18) {
    size -= 4;
    ctx.font = `700 ${size}px '${family}', sans-serif`;
  }
  return size;
}

function truncate(text, max = 28) {
  const s = String(text || '');
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}

async function encodePng(canvas) {
  if (typeof canvas.encode === 'function') return canvas.encode('png');
  return canvas.toBuffer('image/png');
}

/**
 * Rank / level-up card. theme: { backgroundUrl, accentColor, style: default|minimal|banner, opacity }
 * default = generated night-forest (or custom bg full-bleed); minimal = clean dark, no art/bg;
 * banner = 1200x360 wide art header (custom bg or generated) over a dark panel.
 * Any custom-bg failure falls back to generated art; callers keep text/embed fallback.
 */
export async function createRankCard({ user, displayName, level, xp, xpNeeded, mode = 'rank', theme = null }) {
  ensureFonts();
  const style = ['default', 'minimal', 'banner'].includes(theme?.style) ? theme.style : 'default';
  const accent = isHex(theme?.accentColor) ? theme.accentColor : '#5865F2';
  const accentLight = isHex(theme?.accentColor) ? mixWithWhite(theme.accentColor, 0.45) : '#22d3ee';
  const overlay = Number.isFinite(Number(theme?.opacity)) ? Math.min(0.95, Math.max(0, Number(theme.opacity))) : 0.55;
  const W = style === 'banner' ? 1200 : 900;
  const H = style === 'banner' ? 360 : 300;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');

  if (style === 'minimal') {
    ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = accent; ctx.lineWidth = 4; roundRectPath(ctx, 6, 6, W - 12, H - 12, 18); ctx.stroke();
  } else {
    const custom = await loadCustomBackground(theme?.backgroundUrl);
    if (custom && style === 'default') {
      drawCover(ctx, custom, W, H);
      ctx.fillStyle = `rgba(4,8,20,${overlay})`; ctx.fillRect(0, 0, W, H);
    } else if (style === 'banner') {
      if (custom) { drawCover(ctx, custom, W, H, 200); }
      else { ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, 200); ctx.clip(); drawBackground(ctx, W, 320, user?.id || displayName); ctx.restore(); }
      const fade = ctx.createLinearGradient(0, 120, 0, 360);
      fade.addColorStop(0, 'rgba(4,8,20,0)'); fade.addColorStop(0.55, `rgba(4,8,20,${Math.max(overlay, 0.75)})`); fade.addColorStop(1, 'rgba(4,8,20,0.96)');
      ctx.fillStyle = fade; ctx.fillRect(0, 0, W, H);
    } else {
      drawBackground(ctx, W, H, user?.id || displayName);
    }
  }

  const rightX = W - 118;
  const avatarCy = style === 'banner' ? H / 2 + 40 : H / 2;
  await drawAvatar(ctx, user, 152, avatarCy, 82, accent, accentLight);

  const name = truncate(displayName || user?.username || 'User');
  const header = mode === 'levelup' ? 'LEVEL UP' : 'LEVEL';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  try { ctx.letterSpacing = '6px'; } catch { /* older canvas */ }
  ctx.fillStyle = accentLight;
  ctx.font = `700 26px '${FONT_BOLD}', sans-serif`;
  ctx.fillText(header, 272, style === 'banner' ? 128 : 82);
  try { ctx.letterSpacing = '0px'; } catch { /* ignore */ }

  fitFont(ctx, name, style === 'banner' ? 620 : 420, 56, FONT_BOLD);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(name, 270, style === 'banner' ? 188 : 142);

  ctx.font = `400 26px '${FONT_REGULAR}', sans-serif`;
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(`${xp} / ${xpNeeded} XP`, 272, style === 'banner' ? 230 : 184);

  const progress = xpNeeded > 0 ? Math.max(0, Math.min(1, xp / xpNeeded)) : 0;
  const barX = 272;
  const barY = style === 'banner' ? 250 : 204;
  const barW = style === 'banner' ? 640 : 400;
  const barH = 16;
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  roundRectPath(ctx, barX, barY, barW, barH, 8);
  ctx.fill();
  if (progress > 0) {
    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, accent);
    grad.addColorStop(1, accentLight);
    ctx.fillStyle = grad;
    ctx.shadowColor = accent;
    ctx.shadowBlur = 12;
    roundRectPath(ctx, barX, barY, Math.max(barH, barW * progress), barH, 8);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.font = `400 21px '${FONT_REGULAR}', sans-serif`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(`Next: Level ${level + 1}`, 272, style === 'banner' ? 300 : 252);

  ctx.textAlign = 'center';
  try { ctx.letterSpacing = '8px'; } catch { /* ignore */ }
  ctx.fillStyle = accentLight;
  ctx.font = `700 24px '${FONT_BOLD}', sans-serif`;
  ctx.fillText('LEVEL', rightX, style === 'banner' ? 142 : 96);
  try { ctx.letterSpacing = '0px'; } catch { /* ignore */ }
  const lvlGrad = ctx.createLinearGradient(0, 110, 0, 230);
  lvlGrad.addColorStop(0, '#ffffff');
  lvlGrad.addColorStop(1, accentLight);
  ctx.fillStyle = lvlGrad;
  ctx.font = `700 118px '${FONT_BOLD}', sans-serif`;
  ctx.fillText(String(level), rightX, style === 'banner' ? 268 : 222);

  return encodePng(canvas);
}

/**
 * Welcome card (900x360).
 */
export async function createWelcomeCard({ user, guild, memberCount }) {
  ensureFonts();
  const W = 900;
  const H = 360;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  drawBackground(ctx, W, H, user?.id || guild?.name);

  await drawAvatar(ctx, user, W / 2, 112, 70);

  ctx.textAlign = 'center';
  try { ctx.letterSpacing = '10px'; } catch { /* ignore */ }
  ctx.fillStyle = '#67e8f9';
  ctx.font = `700 28px '${FONT_BOLD}', sans-serif`;
  ctx.fillText('WELCOME', W / 2, 232);
  try { ctx.letterSpacing = '0px'; } catch { /* ignore */ }

  const name = truncate(user?.username || 'User', 30);
  fitFont(ctx, name, 760, 56, FONT_BOLD);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(name, W / 2, 288);

  ctx.font = `400 24px '${FONT_REGULAR}', sans-serif`;
  ctx.fillStyle = '#cbd5e1';
  const serverName = truncate(guild?.name || 'Server', 34);
  ctx.fillText(`${serverName}  ·  Member #${memberCount}`, W / 2, 326);

  return encodePng(canvas);
}
