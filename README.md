# Bonk Meadow 🔨🌼

A small cel-shaded 3D game where three LLM-powered villagers (**Biscuit** the overly kind baker,
**Mags** the deadpan retired adventurer, and **Quill** the nervous inventor) react to what you
**say and do**. Be kind or be a menace: they remember either way. Each villager hosts three
**minigames** (three of them judged by the LLM itself), and there's a **good ending** and a **bad ending**,
both written live by the LLM from what the villagers remember about you.

Built to showcase LLM calls in a game, hosted free on **Cloudflare Workers + Workers AI**.
The design pitch is in **[DESIGN.md](DESIGN.md)**. How everything works, especially the prompting logic, is in **[HOW_IT_WORKS.md](HOW_IT_WORKS.md)**.

## Quick start

```bash
npm install            # also copies three.js into public/vendor
npx wrangler login     # once; opens the browser
npm run dev            # http://localhost:8787  (uses the Workers AI binding remotely)
```

Play: WASD to move, Space to jump, Enter to talk, E to interact, F to bonk or throw, H to wave, Q to eat,
E to pick up and give things (four lost things sparkle around the meadow: return them to their owners), G to play
a minigame with the villager next to you, C for the wardrobe (the villagers notice your look), and the
backtick key (or the 🧠 button) for the LLM dev panel. Music plays at all times; 🔊 silences everything.

### Local dev without `wrangler login` (REST mode)

The Worker can also call Workers AI over REST with an API token (the same call as the curl in `.env`):

```bash
cp .dev.vars.example .dev.vars   # fill in CF_API_TOKEN and CF_ACCOUNT_ID
npm run dev:rest
```

Your Account ID is in the dashboard URL (`dash.cloudflare.com/<account-id>/...`) and on the Workers & Pages overview.

### Read and test the prompts directly (no browser)

```bash
npm run show:prompts                 # print the exact prompts for a sample moment (no API calls)
```

```bash
# needs CF_LLM (token) and CF_ACCOUNT_ID in .env
npm run test:prompts                 # all scenarios
npm run test:prompts -- jailbreak    # one scenario
npm run test:prompts -- contest_tale mg_weeds_sabotage ending   # minigames, contests, both endings
npm run calibrate                    # how fairly each villager judges contest entries
MODEL=@cf/meta/llama-3.3-70b-instruct-fp8-fast npm run test:prompts   # compare models
```

## Deploy (free)

```bash
npx wrangler login
npm run deploy        # prints https://bonk-meadow.<your-subdomain>.workers.dev
```

The deployed Worker uses the **AI binding**, so no API token is stored in the Worker. The token in
`.env` is only for local REST testing. `.env` and `.dev.vars` are git-ignored.

## Configuration (`wrangler.jsonc` → `vars`)

| Var | Default | Notes |
|---|---|---|
| `MODEL` | `@cf/meta/llama-3.1-8b-instruct-fp8-fast` | Villager reactions |
| `BANTER_MODEL` | same | Villager-to-villager chat |
| `FALLBACK_MODELS` | 8B fp8, 3.2-3B instruct | Tried only if a model is retired from the catalog (cheap ones on purpose) |
| `GUARD_MODEL` | `@cf/meta/llama-guard-3-8b` | Speech moderation |
| `LLAMA_GUARD` | `off` | **Dev switch.** `on` = Llama Guard checks every player's speech (~11 neurons per line). Locally you can set it in `.dev.vars` instead. Local filters are always on |
| `MAX_RESPONDERS` | `3` | Max villagers who answer one moment (usually 1–2) |
| `LLM_TIMEOUT_MS` | `9000` | Per call; on timeout you get a canned in-character line |

The rate limiter (`ratelimits` in `wrangler.jsonc`) allows 40 requests per minute per IP.

## Project layout

```
src/                      Cloudflare Worker (server)
  worker.js               routes: /api/react (NDJSON stream), /api/banter, /api/ending, /api/health; static assets
  engine.js               orchestration: validation, responder choice, guard, retries, game-rule checks
  prompts.js              system and user prompt builders (reactions, contests, banter, endings), JSON schemas
  characters.js           the character bible + canned fallback lines
  guardrails.js           input screening, output filtering, JSON extraction
  llm.js                  Workers AI binding / REST wrapper, JSON mode, model fallback chain, Llama Guard
public/                   the game (static, no build step)
  js/main.js              setup, input, player verbs, game loop
  js/dialogue.js          LLM client: events, batching, streaming, banter, fallbacks
  js/minigames.js         the G menu, 6 action minigames, 3 LLM-judged contests
  js/minigame-data.js     minigame text and rules, shared with the Worker (src/ imports it)
  js/endings.js           good/bad ending triggers, the ending film (camera shots, sky, rain, lanterns, fireworks), card
  js/look-data.js         player colors, hats, accessories and their descriptions, shared with the Worker
  js/wardrobe.js          the look picker (start screen and the C wardrobe)
  js/world.js             gameplay places: bakery, garden, tower, pond, collisions
  js/env.js               the look: sky, water shader, ground, wind-blown grass, trees, cottages
  js/music.js / audio.js  generative soundtrack that follows mood and scene / sound effects (no audio files)
  js/rig.js               procedural cel-shaded characters, faces, emotes
  js/npc.js / player.js   villager behavior and actions / player controller
  js/items.js / fx.js     muffins, flowers, watering can, lost things / particles
  js/lost-data.js         the lost things and their owners, shared with the Worker
  js/ferry.js             the dock and the little ferry (bad ending)
  js/ui.js / state.js     bubbles, HUD, dev panel / save data (localStorage)
scripts/test-prompts.mjs  run the real pipeline against Workers AI from Node
scripts/show-prompts.mjs  print the exact prompts for a sample moment (no API calls)
scripts/calibrate-contests.mjs  score known-quality contest entries with each judge
```
