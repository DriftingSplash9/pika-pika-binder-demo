/* Pika Pika Binder: demo mode.
   In production the page talks to a Cloudflare Worker (src/worker.js) that keeps the collection in D1 behind a login.
   In demo mode this service worker answers the same API inside the visitor's own browser instead, so the app runs on any
   static host with no account, no server and no real data:
     /api/c/<coll>, /api/d/<coll>/<id>  -> a sample collection kept in this browser's Cache Storage (per visitor)
     /api/battle, /tcg/...              -> TCGdex's public API, called straight from the browser
     /api/setinfo                       -> setinfo.json (release dates and rarities, built ahead of time)
     /api/fx, /api/pc                   -> fixed demo numbers (no scraping, no live prices)
     /art/, /timg/, /limg/, photos      -> drawn stand-in pictures: no card scans or product photos ship with the repo
   "Reset demo" (the launcher page, ?reset) throws the sample collection away and starts again. */

const VERSION = 'ppb-demo-1';
const BASE = new URL(self.registration.scope).pathname;          // "/" or "/repo-name/" on a project page
const DB_URL = new URL('__demo_db__.json', self.registration.scope).href;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));

/* ---------------- the sample collection ---------------- */
let DB = null, dbLoading = null;
function rnd(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
async function sets() {
  if (!sets.memo) sets.memo = fetch(BASE + 'sets.json').then(r => r.json()).then(j => j.sets);
  return sets.memo;
}
async function seed() {
  const S = await sets(), r = rnd(1999);
  const codes = Object.keys(S).filter(c => !/^Japanese /.test(S[c].name) && S[c].cards.length > 40);
  const pick = codes.slice(0, 9);
  const owned = {}, vbinder = {};
  pick.forEach((code, i) => {
    // a small, cheap starter collection: only commons-priced cards, a few sets well along
    const share = [0.85, 0.6, 0.45, 0.3, 0.2, 0.12, 0.08, 0.05, 0.03][i] || 0.05;
    const c = {};
    for (const card of S[code].cards) if ((card.reg ?? 9) <= 0.6 && r() < share) { c[card.num] = r() < 0.25 ? { R: 1, RH: 1 } : { R: 1 + (r() < 0.15 ? 1 : 0) }; }
    owned[code] = { c };
  });
  for (const code of pick.slice(0, 2)) {
    const c = {}; S[code].cards.slice(0, 12).forEach((card, i) => { c[card.num] = { R: i % 4 === 0 ? 2 : 1 }; });
    vbinder[code] = { c };
  }
  const bl = S[pick[1]].cards.filter(c => !owned[pick[1]].c[c.num]).slice(0, 4);
  const buylist = {};
  bl.forEach((c, i) => { buylist['demo' + i] = { set: pick[1], num: c.num, name: c.name, phase: 'Phase ' + (1 + (i >> 1)), market: c.reg ?? 1.5, shopPrice: +(((c.reg ?? 1.5) * 1.5) + 0.49).toFixed(2), shop: 'Shop', stock: i === 3 ? 'No' : 'Yes', rarity: '', got: false, finish: 'R' }; });
  const today = new Date().toISOString().slice(0, 10);
  const sealed = {
    _meta: { seeded: new Date().toISOString() },
    'sample-bundle': { order: 1, name: 'Sample Booster Bundle', kind: 'Booster bundle', set: 'Demo · Sample set', what: '6 booster packs', qty: 1, parts: [], usd: 32.5, priced: today, cost: 30, costCur: 'USD', added: new Date().toISOString() },
    'sample-etb': { order: 2, name: 'Sample Elite Trainer Box', kind: 'Elite Trainer Box', set: 'Demo · Sample set', what: '9 booster packs, sleeves, dice and a storage box', qty: 1, parts: [], usd: 54.99, priced: today, cost: null, costCur: 'USD', added: new Date().toISOString() },
  };
  return {
    owned, vbinder, buylist, sealed, xsets: {}, photos: {},
    vgame: { state: { wallet: 5000, day: '', opened: 0, spent: 0, won: 0, sold: 0, streakDay: 0, lastClaim: '' } },
  };
}
async function db() {
  if (DB) return DB;
  if (!dbLoading) dbLoading = (async () => {
    const c = await caches.open(VERSION);
    const hit = await c.match(DB_URL);
    DB = hit ? await hit.json() : await seed();
    if (!hit) await save();
    return DB;
  })();
  return dbLoading;
}
async function save() { const c = await caches.open(VERSION); await c.put(DB_URL, new Response(JSON.stringify(DB), { headers: { 'Content-Type': 'application/json' } })); }
async function reset() { const c = await caches.open(VERSION); await c.delete(DB_URL); DB = null; dbLoading = null; }

/* ---------------- helpers ---------------- */
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const svg = (body, w, h) => new Response(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>`, { headers: { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=86400' } });
const escx = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
function hash(s) { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; }

// A stand-in card: soft gradient from the card's set and number, its name and number in the middle. Never a scan.
async function standInCard(code, num, fallback = '') {
  let name = fallback;
  try { const S = await sets(); const c = S[code] && S[code].cards.find(x => x.num === +num); if (c) name = c.name; } catch {}
  const h = hash(code + '/' + num) % 360, h2 = (h + 50) % 360;
  const lines = [];
  for (const w of (name || 'Sample card').split(' ')) { const last = lines[lines.length - 1]; if (last && (last + ' ' + w).length <= 13) lines[lines.length - 1] = last + ' ' + w; else lines.push(w); }
  const txt = lines.slice(0, 3).map((l, i) => `<text x="31.5" y="${56 + i * 6.5}" font-size="5.6" font-weight="700" text-anchor="middle" font-family="system-ui,sans-serif" fill="#23304a">${escx(l)}</text>`).join('');
  return svg(`<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h} 85% 82%)"/><stop offset="1" stop-color="hsl(${h2} 75% 68%)"/></linearGradient></defs>
<rect width="63" height="88" rx="3.2" fill="#f3d23c"/><rect x="2.6" y="2.6" width="57.8" height="82.8" rx="2.4" fill="url(#g)"/>
<rect x="6.5" y="9" width="50" height="35" rx="1.5" fill="#fff" opacity=".5"/>
<circle cx="31.5" cy="26.5" r="10" fill="none" stroke="#fff" stroke-width="2" opacity=".9"/><path d="M21.5 26.5h20" stroke="#fff" stroke-width="2" opacity=".9"/>
${txt}<text x="31.5" y="80" font-size="4.6" text-anchor="middle" font-family="system-ui,sans-serif" fill="#23304a" opacity=".75">${escx(code)} · ${escx(num)} · DEMO</text>`, 63, 88);
}
function standInPhoto(label) {
  const h = hash(label) % 360;
  return svg(`<rect width="200" height="200" rx="18" fill="hsl(${h} 70% 88%)"/><rect x="40" y="30" width="120" height="140" rx="10" fill="hsl(${h} 60% 70%)"/><text x="100" y="108" font-size="16" text-anchor="middle" font-family="system-ui,sans-serif" fill="#23304a">Sample</text>`, 200, 200);
}
function backdrop(dark) {
  return svg(dark
    ? '<defs><radialGradient id="b" cx=".5" cy=".4" r=".8"><stop offset="0" stop-color="#1a2b3a"/><stop offset="1" stop-color="#05080c"/></radialGradient></defs><rect width="1600" height="900" fill="url(#b)"/><g fill="none" stroke="#3fd9a0" stroke-opacity=".25" stroke-width="3"><circle cx="800" cy="450" r="220"/><circle cx="800" cy="450" r="360"/></g>'
    : '<defs><linearGradient id="b" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#bfe8ff"/><stop offset=".5" stop-color="#e9f8d8"/><stop offset="1" stop-color="#ffe3f1"/></linearGradient></defs><rect width="1600" height="900" fill="url(#b)"/><g fill="#fff" opacity=".35"><circle cx="300" cy="200" r="160"/><circle cx="1300" cy="650" r="220"/></g>', 1600, 900);
}

/* ---------------- Battle card data, straight from TCGdex ---------------- */
const TCGDEX_EN = { SVI: 'sv01', PAL: 'sv02', OBF: 'sv03', MEW: 'sv03.5', PAR: 'sv04', PAF: 'sv04.5', TEF: 'sv05', TWM: 'sv06', SCR: 'sv07', SSP: 'sv08', PRE: 'sv08.5', JTG: 'sv09', DRI: 'sv10', WHT: 'sv10.5w', MEG: 'me01', PFL: 'me02',
  SSH: 'swsh1', RCL: 'swsh2', DAA: 'swsh3', VIV: 'swsh4', BST: 'swsh5', CRE: 'swsh6', EVS: 'swsh7', FST: 'swsh8', ASR: 'swsh10', PGO: 'swsh10.5', LOR: 'swsh11', SIT: 'swsh12', CEL: 'cel25',
  BUS: 'sm3', SLG: 'sm3.5', CIN: 'sm4', UPR: 'sm5', CES: 'sm7', DRM: 'sm7.5', LOT: 'sm8', TEU: 'sm9', UNB: 'sm10', UNM: 'sm11', HIF: 'sm115', XY: 'xy1', FLF: 'xy2', FFI: 'xy3', PHF: 'xy4', PRC: 'xy5', FCO: 'xy10', EVO: 'xy12', LTR: 'bw11', TR: 'base5' };
const memo = new Map();
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
async function tget(path) {
  if (!memo.has(path)) memo.set(path, fetch('https://api.tcgdex.net/v2/' + path).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).catch(e => { memo.delete(path); throw e; }));
  return memo.get(path);
}
async function enSet(code) {
  const S = await sets(), ours = S[code];
  if (!ours || /^Japanese /.test(ours.name)) return null;
  const ids = TCGDEX_EN[code] ? [TCGDEX_EN[code]] : [];
  try { const list = await tget('en/sets'); const x = list.find(s => norm(s.name) === norm(ours.name)); if (x) ids.push(x.id); } catch {}
  for (const id of ids) {
    try {
      const s = await tget('en/sets/' + encodeURIComponent(id)), cards = {};
      for (const c of s.cards || []) { const n = parseInt(c.localId, 10); if (n && !(n in cards)) cards[n] = c.localId; }
      if (Object.keys(cards).length) return { id, cards };
    } catch {}
  }
  return null;
}
function trimBattle(c) {
  const ty = a => (a || []).map(x => ({ type: x.type, value: String(x.value || '') }));
  return {
    cat: c.category || '', name: c.name || '', hp: +c.hp || 0, types: c.types || [], stage: c.stage || '', from: c.evolveFrom || '', suffix: c.suffix || '',
    trainer: c.trainerType || '', energy: c.energyType || '', text: String(c.effect || '').slice(0, 400),
    attacks: (c.attacks || []).slice(0, 4).map(a => ({ name: a.name || '', cost: a.cost || [], damage: a.damage ?? '', effect: String(a.effect || '').slice(0, 400) })),
    abilities: (c.abilities || []).slice(0, 2).map(a => ({ name: a.name || '', effect: String(a.effect || '').slice(0, 400) })),
    weak: ty(c.weaknesses), resist: ty(c.resistances), retreat: +c.retreat || 0,
  };
}
async function battle(url) {
  const code = url.searchParams.get('code') || '';
  const nums = [...new Set((url.searchParams.get('nums') || '').split(',').map(n => parseInt(n, 10)).filter(n => n > 0 && n < 2000))].slice(0, 30);
  const S = await sets(); if (!S[code]) return json({ error: 'no_set' }, 404);
  const info = await enSet(code);
  if (!info) return json({ code, lang: null, cards: {} });
  const cards = {};
  await Promise.all(nums.map(async n => { const lid = info.cards[n]; if (!lid) return; try { cards[n] = trimBattle(await tget('en/cards/' + encodeURIComponent(info.id + '-' + lid))); } catch {} }));
  return json({ code, lang: 'en', cards });
}

/* ---------------- the API ---------------- */
const COLLS = new Set(['owned', 'buylist', 'vbinder', 'vgame', 'photos', 'xsets', 'sealed']);
async function api(req, url, parts) {
  const m = req.method;
  if (parts[1] === 'c' && parts.length === 3 && m === 'GET') {
    const D = await db(); if (!COLLS.has(parts[2])) return json({ error: 'not_found' }, 404);
    return json({ docs: Object.entries(D[parts[2]] || {}).map(([id, data]) => ({ id, data })) });
  }
  if (parts[1] === 'd' && parts.length === 4) {
    const D = await db(), coll = parts[2], id = decodeURIComponent(parts[3]);
    if (!COLLS.has(coll)) return json({ error: 'not_found' }, 404);
    const C = D[coll] || (D[coll] = {});
    if (m === 'DELETE') delete C[id];
    else if (m === 'PUT') C[id] = await req.json();
    else if (m === 'PATCH') C[id] = Object.assign(C[id] || {}, await req.json());
    else return json({ error: 'not_found' }, 404);
    await save(); return json({ ok: true });
  }
  if (parts[1] === 'blob' && m === 'POST') {
    const id = crypto.randomUUID().replace(/-/g, '');
    const c = await caches.open(VERSION);
    await c.put(new URL('_blob/' + id, self.registration.scope).href, new Response(await req.arrayBuffer(), { headers: { 'Content-Type': req.headers.get('Content-Type') || 'image/jpeg' } }));
    return json({ id });
  }
  if (parts[1] === 'read') return json({ error: 'demo', detail: 'Reading cards from a photo uses Cloudflare Workers AI, so it only works on a deployed copy.' }, 503);
  if (parts[1] === 'fx') return json({ rate: 1.38, date: new Date().toISOString().slice(0, 10), source: 'Demo: a fixed rate (the live site reads the Bank of Canada daily rate)' });
  if (parts[1] === 'pc') { const p = url.searchParams.get('p') || ''; return json({ usd: +(20 + (hash(p) % 8000) / 100).toFixed(2), name: 'Demo price', path: p }); }
  if (parts[1] === 'setinfo') {
    const code = url.searchParams.get('code') || '';
    if (!memo.has('si')) memo.set('si', fetch(BASE + 'setinfo.json').then(r => r.json()));
    const s = (await memo.get('si')).sets[code];
    return s ? json({ code, released: s.released || '', series: s.series || '', rar: s.rar || null, src: 'setinfo.json' }) : json({ code, released: '', series: '', rar: null, src: '' });
  }
  if (parts[1] === 'battle') return battle(url);
  return json({ error: 'not_found' }, 404);
}

async function route(req) {
  const url = new URL(req.url);
  // Page paths are written from the site root ("/sets.json"); on a project page that root is BASE.
  let rel = url.pathname.startsWith(BASE) ? url.pathname.slice(BASE.length) : url.pathname.slice(1);
  const parts = rel.split('/').filter(Boolean);

  if (parts[0] === 'api') return api(req, url, parts);
  if (parts[0] === 'tcg') {
    const r = await fetch('https://api.tcgdex.net/v2/' + parts.slice(1).join('/') + url.search).catch(() => null);
    return r ? new Response(r.body, { status: r.ok ? 200 : r.status, headers: { 'Content-Type': 'application/json' } }) : json({ error: 'upstream' }, 502);
  }
  if (parts[0] === 'art' && parts.length === 3) return standInCard(parts[1], parts[2]);
  if (parts[0] === 'timg' || parts[0] === 'limg') {
    const f = decodeURIComponent(parts[parts.length - 1] || '');
    if (/^(logo|symbol)\./.test(f)) return svg('<rect width="120" height="40" rx="8" fill="#ffffff" opacity=".0"/>', 120, 40);
    return standInCard(parts[parts.length - 2] || 'DEMO', f.replace(/\..*$/, '').replace(/^.*_0*(\d+)_.*$/, '$1'), parts[0] === 'limg' ? 'Basic Energy' : '');
  }
  if (parts[0] === '_blob') { const c = await caches.open(VERSION); return (await c.match(new URL('_blob/' + parts[1], self.registration.scope).href)) || new Response('Not found', { status: 404 }); }
  if (rel === 'shop-img/sources.json') return json({});
  if (parts[0] === 'shop-img') return standInPhoto(rel);
  if (rel === 'sprites.json') return json({});
  if (parts[0] === 'dex') return json({ error: 'not_in_demo' }, 404);
  if (rel === 'bg.jpg') return backdrop(false);
  if (parts[0] === 'battle' && /\.webp$/.test(rel)) return backdrop(/dark/.test(rel));
  if (rel === 'logout' || rel === 'login') return Response.redirect(new URL('./', self.registration.scope).href, 303);
  if (url.pathname.startsWith(BASE)) return fetch(req);
  return fetch(new Request(new URL(rel, self.registration.scope).href, req));
}

self.addEventListener('message', e => { if (e.data === 'reset') e.waitUntil(reset().then(() => e.source && e.source.postMessage('reset-done'))); });
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (url.origin !== self.location.origin) return;                  // fonts and TCGdex go straight to the network
  if (e.request.mode === 'navigate' && (url.pathname === BASE || url.pathname === BASE + 'index.html')) return; // the launcher itself
  e.respondWith(route(e.request).catch(err => json({ error: 'demo_error', detail: String(err && err.message || err) }, 500)));
});
