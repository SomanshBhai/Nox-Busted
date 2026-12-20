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

async function drawAvatar(ctx, user, cx, cy, r) {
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
    grad.addColorStop(0, '#5865F2');
    grad.addColorStop(1, '#22d3ee');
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
  ring.addColorStop(0, '#5865F2');
  ring.addColorStop(1, '#22d3ee');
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
 * Rank / level-up card (900x300).
 * mode: 'rank' | 'levelup'
 */
export async function createRankCard({ user, displayName, level, xp, xpNeeded, mode = 'rank' }) {
  ensureFonts();
  const W = 900;
  const H = 300;
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  drawBackground(ctx, W, H, user?.id || displayName);

  await drawAvatar(ctx, user, 152, H / 2, 82);

  const name = truncate(displayName || user?.username || 'User');
  const header = mode === 'levelup' ? 'LEVEL UP' : 'LEVEL';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  try { ctx.letterSpacing = '6px'; } catch { /* older canvas */ }
  ctx.fillStyle = '#67e8f9';
  ctx.font = `700 26px '${FONT_BOLD}', sans-serif`;
  ctx.fillText(header, 272, 82);
  try { ctx.letterSpacing = '0px'; } catch { /* ignore */ }

  fitFont(ctx, name, 420, 56, FONT_BOLD);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(name, 270, 142);

  ctx.font = `400 26px '${FONT_REGULAR}', sans-serif`;
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(`${xp} / ${xpNeeded} XP`, 272, 184);

  const progress = xpNeeded > 0 ? Math.max(0, Math.min(1, xp / xpNeeded)) : 0;
  const barX = 272;
  const barY = 204;
  const barW = 400;
  const barH = 16;
  ctx.fillStyle = 'rgba(255,255,255,0.14)';
  roundRectPath(ctx, barX, barY, barW, barH, 8);
  ctx.fill();
  if (progress > 0) {
    const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, '#5865F2');
    grad.addColorStop(1, '#22d3ee');
    ctx.fillStyle = grad;
    ctx.shadowColor = 'rgba(88,101,242,0.65)';
    ctx.shadowBlur = 12;
    roundRectPath(ctx, barX, barY, Math.max(barH, barW * progress), barH, 8);
    ctx.fill();
    ctx.shadowBlur = 0;
  }
  ctx.font = `400 21px '${FONT_REGULAR}', sans-serif`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(`Next: Level ${level + 1}`, 272, 252);

  ctx.textAlign = 'center';
  try { ctx.letterSpacing = '8px'; } catch { /* ignore */ }
  ctx.fillStyle = '#67e8f9';
  ctx.font = `700 24px '${FONT_BOLD}', sans-serif`;
  ctx.fillText('LEVEL', 782, 96);
  try { ctx.letterSpacing = '0px'; } catch { /* ignore */ }
  const lvlGrad = ctx.createLinearGradient(0, 110, 0, 230);
  lvlGrad.addColorStop(0, '#ffffff');
  lvlGrad.addColorStop(1, '#a5b4fc');
  ctx.fillStyle = lvlGrad;
  ctx.font = `700 118px '${FONT_BOLD}', sans-serif`;
  ctx.fillText(String(level), 782, 222);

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
