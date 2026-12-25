# 🎅 Santa's Sleigh Emergency!

A Christmas Eve video call with Santa, built for a 5-year-old and a 2-year-old. It runs full-screen on a laptop or TV.
Santa sees the kids through the camera. They help him find the sleigh's **5 Magic Stars**, her real paper drawing flies onto
the sleigh as a glowing ornament, and the call ends with a sleigh flight and presents dropped down chimneys.
A grown-up can steer everything quietly from a phone at `/parent`.

## Run it (1 command)

```bash
npm install          # first time only
npm run dev
```

The terminal prints two addresses and a QR code:

| Screen | Open on | URL |
|---|---|---|
| 📺 **TV screen** | the laptop plugged into the TV | `http://localhost:5173` |
| 📱 **Parent remote** | your phone, on the same Wi-Fi | `http://<laptop-ip>:5173/parent` (scan the QR) |

> **Open the TV screen as `localhost` on the laptop itself.** Browsers only allow camera access on `localhost` or https.
> The phone remote doesn't need the camera, so the LAN address is fine for it. Use Chrome or Edge.

## Deploy to Cloudflare (phone works from anywhere)

The same app also runs as a Cloudflare Worker: static pages + a Durable Object per room for the
WebSockets + a Durable Object Gemini proxy. Handy when the laptop's firewall blocks the phone.

```bash
npx wrangler login            # once
npm run deploy                # vite build + wrangler deploy
npx wrangler secret put SANTA_ACCESS_KEY   # the magic-link secret (any long random string)
npx wrangler secret put TAVUS_API_KEY      # optional, also TAVUS_REPLICA_ID, GEMINI_API_KEY
npx wrangler secret put OPENAI_API_KEY     # optional: enables the OpenAI GPT-Live Santa
```

### OpenAI GPT-Live Santa (compare with Gemini Live)

Pick **OpenAI GPT-Live** in setup. It uses `gpt-live-1.2` (full-duplex voice + live camera video) over
WebRTC: the Worker does the handshake with the key (`/api/openai/session`), then mic, camera and Santa's voice
flow straight between the browser and OpenAI. GPT-Live's voice can't press buttons itself, so it delegates to a
backend model (`gpt-6-luna` by default) that sees camera frames and calls the same magic functions as Gemini
(stars still go through the app's own camera check). Change models without code via Worker vars
`OPENAI_LIVE_MODEL`, `OPENAI_VOICE`, `OPENAI_DELEGATE_MODEL`. After adding the key, open
`/api/openai/models` (with the magic-link cookie) to see which live models the key can use.
If OpenAI fails, the call falls back to Gemini, then Rehearsal.

Open `https://<worker>.workers.dev/?key=<SANTA_ACCESS_KEY>` once on the TV laptop and
`…/parent?key=…` on the phone (or scan the QR in setup). The key becomes a 60-day cookie; without
it every page, API call and socket is locked, so nobody else can spend your Tavus minutes.
`npm run cf:dev` runs the Worker locally; `E2E_CF=1 npm run test:e2e` runs the browser tests against it.

## Christmas Eve checklist

1. `npm run dev`, then open `http://localhost:5173` on the laptop and plug in the TV.
2. Fill in the setup card: kids' names and ages (use **Sounds like** if a name is spelled differently from how it's said, e.g. Niamh → Neeve), plus fun facts (favorite toy, pet's name…). Pick Santa's provider. Press **📷 Test camera** and allow access.
3. Scan the QR with your phone so it opens `/parent`. You should see **linked** and **TV on**.
4. Press **Ready ✨** (the TV shows a cozy idle workshop) and get the kids in front of the TV. Then tap **Ring 📞** on your phone.
5. The golden phone rings. She taps the **big green bell** and Santa answers.
6. From the phone, use **⭐ 1–5**, **📸 Snap drawing NOW**, **🚀 Launch** and **🎁 Left/Middle/Right** if Santa misses a moment. Use **Goodbye 👋** to end.

The **TV keyboard** works as a remote too: `R` ring · `Enter` answer · `1–5` stars · `D` drawing · `L` launch · `←/↓/→` presents ·
`S` snow · `J` bells · `G` Rudolph · `H` ho-ho · `E` goodbye · `F` fullscreen · `Esc` back to setup.

## Santa providers

| Provider | Cost | What you get | Needs |
|---|---|---|---|
| **Tavus CVI** (best) | Free plan includes ~20–25 conversation minutes | Photoreal video Santa with real voice and lip-sync. Raven perception sees the kids. Calls the 6 magic tools itself | `TAVUS_API_KEY` + a Santa `TAVUS_REPLICA_ID` |
| **Gemini Live** (backup) | Free tier | Real-time AI voice that sees camera frames and calls the 6 tools. The storybook Santa's mouth follows the real audio | `GEMINI_API_KEY` |
| **Rehearsal / Puppet** | $0, no keys | Storybook Santa speaking with the browser's voice. You tap his lines on `/parent` and each line fires its magic | nothing |

If Tavus or Gemini fails to connect for any reason (bad key, quota, network), the call **switches to Rehearsal Santa by itself**,
so the kids still get the full show and you keep driving from the phone.

### Tavus setup (≈5 minutes)

1. Sign up at [platform.tavus.io](https://platform.tavus.io) and create an **API key**.
2. Open the **replica / face library** and pick a Santa face (Tavus ran a Santa in past Decembers; availability varies by plan).
   Copy its ID, which starts with `r…`. With no Santa available, any friendly stock face still works (Santa's voice and personality come from the persona).
3. `cp .env.example .env`, then fill in `TAVUS_API_KEY` and `TAVUS_REPLICA_ID`. Restart `npm run dev`.
4. Do a **2-minute rehearsal call** tonight to check the face and voice. It uses a little of the free minutes.

What the app does for you:
- It creates a **Santa persona** once and caches its ID in `.santa-cache.json`. The persona has the story prompt, the 6 tools (OpenAI-style function definitions) and Raven vision.
  If Tavus rejects an optional field, it retries with a simpler persona automatically.
- Each call creates a **conversation** with the kids' names, ages and fun facts as `conversational_context` and a personalized `custom_greeting`.
- The TV joins the Daily WebRTC room with Daily's **call object**, so Santa's video sits inside the golden frame. The kids' camera and mic stream to Santa.
- Santa's tool calls arrive as `conversation.tool_call` app-messages. The TV runs the magic and answers with `conversation.tool_result`.
- Phone **Santa lines** use `conversation.echo` (Santa says the exact line). **Whispers** use `conversation.append_llm_context` ("Director notes" the kids never hear).
  When you trigger magic from the phone, Santa gets a quiet note so he can react to it.
- The API key **never reaches the browser**: the server makes the Tavus API calls.

### Gemini Live setup

Get a key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) and put it in `.env` as `GEMINI_API_KEY`.
The server proxies the Live API WebSocket, so the key stays server-side. Mic audio streams at 16 kHz PCM and the camera sends one JPEG per second.
Santa's 24 kHz audio drives the face's mouth. The mic pauses while Santa talks, so he doesn't hear himself through the TV speakers.

## The 6 magic actions

Santa's tool calls, phone buttons and the TV keyboard all go through the same WebSocket room. The server validates each action, updates state and broadcasts it, so the TV and phone always agree.

| Action | What happens on the TV |
|---|---|
| `santa_react({ mood })` | Mood burst near Santa (`happy, laughing, surprised, proud, thinking, love`); the storybook face changes expression |
| `trigger_effect({ kind })` | `snow_storm`, `jingle_bells`, `magic_sparkles`, `rudolph_glow` (sparkles fly from the camera bubble into Rudolph's nose), `reindeer_jump` |
| `award_star({ starNumber, itemSeen, accentColor })` | Sparkles stream out of the camera bubble into the star, with a fanfare. Each star also brings its own magic: 1 Rudolph's nose, 2 golden wrap, 3 reindeer jump, 4 drawing capture (if Santa forgot), 5 fireworks and cheering |
| `capture_drawing_to_sleigh({ title })` | Magic wand and flash, snapshot of the camera, the photo flies onto the sleigh as a swinging golden ornament. A thumbnail appears on your phone |
| `launch_sleigh()` | 3‑2‑1 countdown, then the workshop fades into a starry night flight over snowy rooftops |
| `drop_present({ side, color })` | A parachute gift drops down the left/center/right chimney, then fireworks and bells |

## Tests

```bash
npm test            # unit: actions, reducer, room sync, Tavus API flow + fallbacks, Tavus events, Gemini setup/proxy
npm run test:e2e    # Playwright + fake camera: full call, phone remote sync, drawing capture, finale, provider fallbacks
```

## Troubleshooting

- **No camera on the TV**: open it as `http://localhost:5173` on the laptop itself, not the LAN IP.
- **Phone says offline**: phone and laptop must be on the same Wi-Fi. Check the macOS firewall allows Node.
- **Managed (work) Mac whose firewall only allows an older Node**: run `npm run lan`. It builds with your normal Node, then serves the game with the firewall-allowed Node (default `~/.nvm/versions/node/v20.11.1/bin/node`; override with `SANTA_NODE=/path/to/node npm run lan`). Rebuild by rerunning it after code changes. E2E tests against that Node: `SANTA_TEST_NODE=/path/to/node npm run test:e2e`.
- **No sound**: tap the screen once (browser autoplay rules). The green answer button already counts as a tap.
- **Rehearsal voice sounds robotic**: Chrome and Edge have better voices. On a Mac, the "Daniel" voice is used when available.
- **Hacking on the code**: `npm run dev:hot` serves from Vite's dev middleware instead of the built bundle.
