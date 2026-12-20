# 🎮 ItzNox — All-Rounder Discord Bot

**ItzNox** is the all-rounder half of the Dark Duo bot pair by **Somansh**:
economy, leveling (with generated image rank cards), tickets, music,
giveaways, birthdays, welcome/verification with image welcome cards,
reaction roles, server stats, AI chat and 85+ commands.

🛡️ Security (anti-nuke, automod, moderation) is handled by its partner bot
**ItzMeekly**. Adding either bot automatically posts the other's invite in
the server — if you don't want the partner later, remove it anytime.

> 🌑 **Dark Duo theme** — navy/black panels, blurple `#5865F2` accent,
> cyan highlights, matching avatars, banners and status lines on both bots.

---

## 🚀 Features

- **🤖 AI Chat** — `/ai chat` with 5 free chats/day per user on the bot key,
  unlimited with your own key (`/ai setkey`, `/ai guide` explains how to get
  a free Groq/Google/Mistral/NVIDIA/OpenRouter key). Default provider: Groq
  `openai/gpt-oss-20b` (cheap/fast).
- **🎙️ Voice Recording** — `/recordvoice start [channel]` records a voice
  channel for up to **5 minutes** and posts the MP3 (`/recordvoice stop|status`).
- **🛠️ `/setup` Wizard** — asks for a **theme first** (Dark Duo / Shield Red /
  Clean Minimal), then whether to also set up the 2nd bot. Existing channels
  are reused; missing ones are created.
- **💰 Economy** — balance, shop, inventory, work, crime, gamble, rob, fish, mine & more.
- **📊 Leveling** — XP, levels, leaderboards, role rewards and **generated
  image rank/level-up cards** (Lvly-style).
- **🎫 Tickets** — claim/priority system with transcripts.
- **🎵 Music** — Lavalink v4 via Riffy with public nodes in
  `lavalink/nodes.json` (override with `LAVALINK_NODES`), buttons & queue.
- **🎉 Giveaways, 🎂 Birthdays, 👋 Welcome** (with generated image welcome
  cards), **✅ Verification**, **🎭 Reaction Roles**, **📈 Server Stats**,
  **🔍 Search**, **🧰 Tools/Utility**, **🎮 Fun**, **👥 Applications**.

Moderation & logging categories are **disabled by default** in this two-bot
setup (`DISABLED_FEATURES=moderation,logging`) — ItzMeekly owns security.

---

## ⚙️ Setup

### Option A — Docker (recommended)
```bash
git clone https://github.com/SomanshBhai/Nox-Busted.git
cd Nox-Busted
cp .env.example .env   # set DISCORD_TOKEN, CLIENT_ID (and POSTGRES_* for the bundled DB)
docker compose up -d --build
curl http://localhost:3000/health
```

### Option B — Manual / hosting (Node.js)
Prerequisites: **Node.js ≥ 20.10**, optionally PostgreSQL
(without it, set `ALLOW_IN_MEMORY_DB=true` — data then resets on restart).

```bash
git clone https://github.com/SomanshBhai/Nox-Busted.git
cd Nox-Busted
npm install
cp .env.example .env   # fill in your values
npm start              # node src/app.js
```

On bot-hosting panels (e.g. Wispbyte, Node 22 image) upload the project
folder and use startup command:
`npm install --omit=dev && node index.js` (from the project root; if your
files sit in a subfolder, `cd` into it first).

### Environment (minimum)
```env
DISCORD_TOKEN=your_discord_bot_token_here
CLIENT_ID=your_discord_client_id_here
GUILD_ID=your_discord_guild_id_here
OWNER_IDS=your_discord_user_id_here
NODE_ENV=production
# AI (optional but recommended)
AI_PROVIDER=groq
AI_API_KEY=your_groq_key_here
AI_MODEL=openai/gpt-oss-20b
AI_FREE_DAILY_LIMIT=5
# PostgreSQL (optional)
POSTGRES_URL=postgresql://postgres:yourpassword@localhost:5432/itznox
# Without PostgreSQL on free hosting:
ALLOW_IN_MEMORY_DB=true
```

Slash commands register **globally** on startup (via `CLIENT_ID`) and can
take up to ~1 hour to appear in every server on first deploy.

### Required Bot Intents
Guilds · Guild Messages · **Message Content** · **Guild Members** ·
Guild Message Reactions · Guild Voice States · Direct Messages

### Music (Lavalink)
Ships with public Lavalink v4 nodes in `lavalink/nodes.json`. To use your
own node instead, set `LAVALINK_NODES` (JSON array), edit `nodes.json`, or
use the single-node env vars (`LAVALINK_HOST`, `LAVALINK_PORT`,
`LAVALINK_PASSWORD`, `LAVALINK_SECURE`) — env `LAVALINK_NODES` wins over
the file. Join voice, then `/play <song>`.

### Two-bot setup (with ItzMeekly)
1. Invite **ItzNox** (scopes: `bot`, `applications.commands`, Administrator).
2. Run `/setup` → pick a theme → **Setup both bots**. ItzNox creates its
   channels and posts ItzMeekly's invite.
3. Add **ItzMeekly**, run `+setup` there, pick the same theme → **Setup both
   bots**. ItzMeekly creates the 🛡️ security category, Muted role and
   enables automod. From then on, adding either bot to a new server
   automatically posts the other's invite.

---

## 🔒 Security
- Never commit a real `.env` (it is git-ignored; `.env.example` is the template).
- User API keys (BYOK) are stored only on the bot server, never shown in chat.
- Reset any token/key immediately if it is ever shared.

## 📄 License
MIT — see [LICENSE](LICENSE). Originally based on the open-source TitanBot
project (MIT); rebranded, extended and maintained by **Somansh**.
