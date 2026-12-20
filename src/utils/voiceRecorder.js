// voiceRecorder.js — record a voice channel for up to 5 minutes and
// send the result back as an MP3. Uses @discordjs/voice receiver +
// opus-decoder (wasm) + lamejs (pure JS encoder): no native builds,
// so it installs cleanly on free hosting images.

import { joinVoiceChannel, EndBehaviorType, getVoiceConnection } from '@discordjs/voice';
import { OpusDecoder } from 'opus-decoder';
import lamejs from 'lamejs';
import { logger } from './logger.js';

export const MAX_RECORD_SECONDS = 300;
const SAMPLE_RATE = 48000;
const FRAME_SAMPLES = 960; // 20ms at 48kHz

const sessions = new Map(); // guildId -> session

export function getRecordingState(guildId) {
  const s = sessions.get(guildId);
  if (!s) return null;
  const elapsed = Math.floor((Date.now() - s.startedAt) / 1000);
  return {
    startedAt: s.startedAt,
    elapsedSeconds: elapsed,
    remainingSeconds: Math.max(0, MAX_RECORD_SECONDS - elapsed),
    participantIds: [...s.participants],
    voiceChannelName: s.voiceChannelName,
  };
}

function ensureMixCapacity(session, endSample) {
  const needed = Math.ceil(endSample / (SAMPLE_RATE * 10)) * SAMPLE_RATE * 10;
  if (session.mix && session.mix.length >= needed) return;
  const next = new Float32Array(Math.min(needed, SAMPLE_RATE * MAX_RECORD_SECONDS));
  if (session.mix) next.set(session.mix);
  session.mix = next;
}

async function mixPacket(session, userId, opusPacket) {
  const decoded = session.decoder.decodeFrame(new Uint8Array(opusPacket));
  const channels = decoded.channelData;
  if (!channels?.length) return;
  const frame = channels[0];
  const samples = decoded.samplesDecoded || frame.length;
  const elapsedMs = Date.now() - session.startedAt;
  let offset = Math.floor(elapsedMs / 20) * FRAME_SAMPLES;
  ensureMixCapacity(session, offset + samples);
  session.participants.add(userId);
  for (let i = 0; i < samples; i++) {
    let v = frame[i] || 0;
    if (channels.length > 1 && channels[1]) v = (v + (channels[1][i] || 0)) / 2;
    const idx = offset + i;
    if (idx >= session.mix.length) break;
    session.mix[idx] = Math.max(-1, Math.min(1, session.mix[idx] + v));
  }
}

function encodeMp3(session) {
  const encoder = new lamejs.Mp3Encoder(1, SAMPLE_RATE, 64);
  const chunks = [];
  const total = session.mix ? session.mix.length : 0;
  const CHUNK = 1152;
  for (let off = 0; off < total; off += CHUNK) {
    const slice = session.mix.subarray(off, Math.min(off + CHUNK, total));
    const int16 = new Int16Array(slice.length);
    for (let i = 0; i < slice.length; i++) {
      int16[i] = Math.max(-32768, Math.min(32767, Math.round(slice[i] * 32767)));
    }
    const data = encoder.encodeBuffer(int16);
    if (data.length) chunks.push(Buffer.from(data));
  }
  const end = encoder.flush();
  if (end.length) chunks.push(Buffer.from(end));
  return Buffer.concat(chunks);
}

async function finishSession(guildId, { announceChannel = null } = {}) {
  const session = sessions.get(guildId);
  if (!session) return null;
  sessions.delete(guildId);
  clearTimeout(session.timer);

  const durationSec = Math.floor((Date.now() - session.startedAt) / 1000);
  const participantNames = [...session.participants]
    .map((id) => session.guildMembers.get(id) || id)
    .join(', ');

  try { session.connection.destroy(); } catch { /* already gone */ }
  try { session.decoder.free?.(); } catch { /* ignore */ }

  const mp3 = encodeMp3(session);
  session.mix = null;

  const result = {
    buffer: mp3,
    durationSeconds: durationSec,
    participantNames,
    filename: `recording-${new Date().toISOString().replace(/[:.]/g, '-')}.mp3`,
  };

  if (announceChannel) {
    await announceChannel
      .send({
        content:
          `⏹️ **Recording finished** (${durationSec}s${participantNames ? ` · ${participantNames}` : ''})`,
        files: [{ attachment: mp3, name: result.filename }],
      })
      .catch((e) => logger.warn('Auto-stop recording upload failed:', e.message));
  }
  return result;
}

export async function startRecording(client, guild, voiceChannel, textChannel) {
  const guildId = guild.id;
  if (sessions.has(guildId)) {
    throw new Error('A recording is already running in this server. Use `/record stop` first.');
  }
  if (getVoiceConnection(guildId)) {
    throw new Error('I am already connected to a voice channel (music/recording). Stop that first with `/record stop` or `/stop`.');
  }
  if (client.riffy?.players?.get(guildId)) {
    throw new Error('Music is currently playing. Stop it with `/stop` before recording.');
  }

  const connection = joinVoiceChannel({
    channelId: voiceChannel.id,
    guildId,
    adapterCreator: guild.voiceAdapterCreator,
    selfDeaf: true,
  });

  const decoder = new OpusDecoder();
  await decoder.ready;

  const session = {
    connection,
    decoder,
    startedAt: Date.now(),
    participants: new Set(),
    guildMembers: new Map(),
    mix: new Float32Array(SAMPLE_RATE * 30),
    subscriptions: new Map(),
    voiceChannelName: voiceChannel.name,
    timer: null,
  };
  sessions.set(guildId, session);

  const receiver = connection.receiver;
  receiver.speaking.on('start', (userId) => {
    if (userId === client.user.id || session.subscriptions.has(userId)) return;
    const member = guild.members.cache.get(userId);
    if (member) session.guildMembers.set(userId, member.displayName);
    const stream = receiver.subscribe(userId, {
      mode: EndBehaviorType.AfterSilence,
      silenceDurationTime: 1000,
    });
    session.subscriptions.set(userId, stream);
    stream.on('data', (packet) => {
      mixPacket(session, userId, packet).catch(() => {});
    });
    stream.on('end', () => session.subscriptions.delete(userId));
  });
  receiver.speaking.on('end', (userId) => {
    const stream = session.subscriptions.get(userId);
    if (stream) stream.destroy();
    session.subscriptions.delete(userId);
  });

  session.timer = setTimeout(() => {
    finishSession(guildId, { announceChannel: textChannel }).catch((e) =>
      logger.error('Auto-stop recording failed:', e),
    );
  }, MAX_RECORD_SECONDS * 1000);
  if (typeof session.timer.unref === 'function') session.timer.unref();

  logger.info(`Recording started in guild ${guildId} channel ${voiceChannel.name}`);
  return session;
}

export async function stopRecording(client, guild) {
  const session = sessions.get(guild.id);
  if (!session) throw new Error('No recording is running in this server.');
  return finishSession(guild.id);
}
