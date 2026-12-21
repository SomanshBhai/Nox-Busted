// fileStorage.js — persistent fallback store (same interface as MemoryStorage).
// Used when PostgreSQL is unavailable: data is kept in a JSON file on disk
// (default ./data/itznox-store.json, override with DATA_STORE_FILE) so
// economy / leveling / guild configs survive bot restarts on free hosting
// that has no Postgres. Writes are debounced and atomic (tmp file + rename).

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { MemoryStorage } from './memoryStorage.js';
import { logger } from './logger.js';

export class FileStorage extends MemoryStorage {
    constructor(filePath) {
        super();
        this.filePath = filePath || process.env.DATA_STORE_FILE || join(process.cwd(), 'data', 'itznox-store.json');
        this._flushTimer = null;
        this._flushFailed = false;
        this._load();
        this._installExitFlush();
    }

    _load() {
        try {
            if (!existsSync(this.filePath)) return;
            const raw = readFileSync(this.filePath, 'utf8');
            if (!raw.trim()) return;
            const parsed = JSON.parse(raw);
            const now = Date.now();
            for (const [key, value] of Object.entries(parsed.data || {})) {
                this.data.set(key, value);
            }
            for (const [key, expiresAt] of Object.entries(parsed.expirations || {})) {
                if (typeof expiresAt === 'number' && expiresAt > now && this.data.has(key)) {
                    this.expirationTimes.set(key, expiresAt);
                }
            }
            logger.info(`File storage loaded: ${this.data.size} key(s) from ${this.filePath}`);
        } catch (error) {
            // Corrupt/unreadable store: start empty (same behaviour as memory
            // mode) instead of crashing the bot at boot.
            logger.warn(`File storage could not be loaded (${error.message}); starting empty`);
            this.data.clear();
            this.expirationTimes.clear();
        }
    }

    _scheduleFlush() {
        if (this._flushTimer) return;
        this._flushTimer = setTimeout(() => {
            this._flushTimer = null;
            this.flushNow();
        }, 250);
        this._flushTimer.unref?.();
    }

    flushNow() {
        try {
            mkdirSync(dirname(this.filePath), { recursive: true });
            const payload = JSON.stringify({
                savedAt: new Date().toISOString(),
                data: Object.fromEntries(this.data),
                expirations: Object.fromEntries(this.expirationTimes),
            });
            const tmp = `${this.filePath}.tmp`;
            writeFileSync(tmp, payload, 'utf8');
            renameSync(tmp, this.filePath);
        } catch (error) {
            if (!this._flushFailed) {
                this._flushFailed = true;
                logger.warn(`File storage flush failed (${error.message}); data will be memory-only until fixed`);
            }
        }
    }

    _installExitFlush() {
        const flush = () => this.flushNow();
        process.once('SIGINT', flush);
        process.once('SIGTERM', flush);
        process.once('beforeExit', flush);
    }

    async set(key, value, ttl = null) {
        const result = await super.set(key, value, ttl);
        this._scheduleFlush();
        return result;
    }

    async delete(key) {
        const result = await super.delete(key);
        this._scheduleFlush();
        return result;
    }

    async clear() {
        const result = await super.clear();
        this._scheduleFlush();
        return result;
    }
}
