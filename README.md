# Pika Pika Binder

A trading-card collection tracker that grew into a small app: track which cards you own in each set, see what's left to finish, open virtual packs, and learn the card game in a battle mode with a coach.

It's a personal project, built for one collector. This repository is the code with a **demo mode**: the app runs entirely in your browser with a made-up sample collection.

![The collection page](docs/screenshots/collection.png)

## Try the demo

**Online:** <https://pika-pika-binder-demo.thomasmcheesman.workers.dev> (static files on Cloudflare, no server code, no data).

**On your own computer:** you need Python 3 (for a tiny local web server) and a recent browser.

```sh
git clone https://github.com/DriftingSplash9/pika-pika-binder-demo.git
cd pika-pika-binder-demo
npm run demo        # or: python -m http.server 8803 --bind 127.0.0.1 --directory public
```

Then open <http://127.0.0.1:8803>. Nothing is sent anywhere: the sample collection lives in your browser, and **Reset sample data** on the start page wipes it. Card pictures in the demo are drawn stand-ins, not scans.

## What it does

| | |
|---|---|
| **Collection and set dashboards.** Every set with progress toward the main set, the full set with secret rares, and the "master set" (every finish). Cost to finish, chase cards, cheapest missing cards, rarity breakdown. Prices in US$ or CA$. | ![Set dashboard](docs/screenshots/set-dashboard.png) |
| **Pack game.** Virtual packs at five price tiers with a daily-streak prize. Pulls follow per-tier odds tables, reveal one card at a time with special reveals for rare hits, and land in a separate "virtual binder". | ![Pack opening](docs/screenshots/pack-opening.png) |
| **Pika Mart.** A shop of real sealed products (304 of them, with researched prices) to buy with play money and open, with pulls drawn by each set's rarity tiers. | ![Shop](docs/screenshots/shop.png) |
| **Battle.** A simplified card-game match against the computer, built from the cards you own. Learner mode (20 cards, first to 3 points) teaches the rules with a coach that suggests the next move and says why; Full rules mode plays 60-card decks with 6 Prize cards, Trainers, Abilities and special conditions. Easy, Normal and Hard opponents. | ![Battle](docs/screenshots/battle.png) |
| **Multiverse.** A canvas-drawn 3D map of every era of the card game as a spiral of galaxies; fly into one to browse its sets and cards. | ![Multiverse](docs/screenshots/multiverse.png) |
| **Phone first, light and night.** A bottom tab bar on phones, large card images, and an animated background (a field, a pond and a hill with grass moving in the wind) that turns into a night scene in dark mode. | ![Phone, night](docs/screenshots/phone-night.png) |

Also: a buy list, sealed-product tracking with live prices, links to graded sold listings, search across every card, and reading cards from a photo with an AI vision model (the deployed version only).

## How it's built

- **No framework, no build step.** The front end is hand-written HTML, CSS and JavaScript (`public/app.html`, with the battle and shop in their own files). Animation is CSS and SVG; the multiverse and particle effects are drawn on `<canvas>`.
- **Back end: one Cloudflare Worker** (`src/worker.js`) with a **D1** (SQLite) database used as a small document store: each collection (owned cards, buy list, game state, sealed products) is a set of JSON documents, read and written through a tiny REST API.
- **Locked down by default.** One passphrase, checked with PBKDF2; sessions are HMAC-signed cookies; failed logins are rate-limited per IP; strict Content-Security-Policy and no indexing. The page only ever talks to its own origin.
- **Card data and pictures** come from public APIs (TCGdex, the Pokémon TCG API) through the Worker, which caches them at Cloudflare's edge and falls back to other image sources when one is down.
- **Demo mode** (`public/demo-sw.js`) is a service worker that answers the same API inside the browser, so the identical front end runs on any static host with no server, no account and no real data.

## A few problems worth describing

**Pack odds you can trust.** The odds tables live in one marked block in `app.html` (`PACK-CONFIG`). `tools/test/pack-sim.js` reads that exact block, checks every slot's odds add up to 1, and simulates hundreds of thousands of packs to print the expected value of each tier, so the game's economy is checked against the code that actually runs.

**A rules engine from card text.** Battle reads each card's attacks and abilities from TCGdex and turns the printed text into game effects with a table of regular-expression rules (drawing and searching, healing, switching, spread and snipe damage, energy removal, protection and more). `tools/test/battle-rules-check.mjs` checks every rule only reads capture groups its pattern has, a mistake that otherwise fails silently.

**Phones that reload the tab.** Opening packs on an iPhone sometimes reloaded the page mid-reveal (the browser reclaiming memory). Pulls are now saved before the reveal starts and recovered on the next load, phone reveals use small card images, and the page underneath an overlay stops drawing. The animated background pauses under full-screen views for the same reason.

**A moving background that stays cheap.** The scene is built from separate SVG layers (sky, hills, pond, five grass rows, clouds) that the browser can move without repainting; each layer covers only its own strip of the screen, and everything stops for people who ask their system for reduced motion.

## Running your own copy

1. `npm install`
2. Copy `wrangler.example.jsonc` to `wrangler.jsonc`, create a D1 database and put its id there.
3. `npx wrangler d1 execute <your-db-name> --remote --file schema.sql`
4. Set the secrets `PASS_HASH` and `SESSION_KEY` with `npx wrangler secret put` (the format is in the example file).
5. `npx wrangler deploy`

`public/sets.json` lists the sets and cards the app knows about, with market prices from when it was built; `public/setinfo.json` holds release dates and rarities (rebuilt with `tools/build-setinfo.py`).

## Tests

```sh
npm test
```

runs the battle rules check and a short pack simulation.

## Author

Built by Thomas Cheesman: [tc-ventures.ca](https://tc-ventures.ca) · [thomascheesman.ca](https://thomascheesman.ca)

## License

The code is under the [MIT License](LICENSE). Card names, card data and prices belong to their sources (below), and the Pokémon names and marks to their owners.

## Credits

- Card data: [TCGdex](https://tcgdex.dev) and the [Pokémon TCG API](https://pokemontcg.io).
- Prices: PriceCharting (sealed and ungraded market prices), Bank of Canada (US$/CA$ rate).
- Fonts: Google Fonts.

## Not affiliated

A non-commercial fan project. Pokémon and all related names are trademarks of Nintendo, Creatures Inc., GAME FREAK inc. and The Pokémon Company. This project is not affiliated with, sponsored or endorsed by them. No card scans, official artwork or logos are included in this repository.
