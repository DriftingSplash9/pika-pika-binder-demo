// Private binder site: everything sits behind a passphrase, nothing is indexed,
// card art is fetched server-side and cached so the page only talks to its own origin.

const COLLS = new Set(['owned', 'buylist', 'vbinder', 'vgame', 'photos', 'xsets', 'sealed']);
const SESSION_DAYS = 30;
const MAX_FAILS = 5, FAIL_WINDOW = 15 * 60 * 1000;
const BASE_HEADERS = {
  'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet, noimageindex',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Permissions-Policy': 'geolocation=(), microphone=(), camera=(self)',
  'Strict-Transport-Security': 'max-age=31536000',
};
const CSP = "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; script-src 'self' 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

export default {
  async fetch(req, env, ctx) {
    try {
      const res = await route(req, env, ctx);
      return withHeaders(res);
    } catch (e) {
      console.error(e && e.stack || e);
      return withHeaders(new Response('Something went wrong.', { status: 500 }));
    }
  },
};

function withHeaders(res) {
  const r = new Response(res.body, res);
  for (const [k, v] of Object.entries(BASE_HEADERS)) r.headers.set(k, v);
  const ct = r.headers.get('Content-Type') || '';
  if (ct.includes('text/html')) { r.headers.set('Content-Security-Policy', CSP); r.headers.set('Cache-Control', 'no-store'); }
  return r;
}

async function route(req, env, ctx) {
  const url = new URL(req.url);
  const p = url.pathname;

  if (p === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'Content-Type': 'text/plain' } });
  if (p === '/login' && req.method === 'POST') return login(req, env);
  if (p === '/logout') return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': cookie('', 0) } });

  const ok = await signedIn(req, env);
  if (!ok) {
    if (p.startsWith('/api/') || p.startsWith('/art/') || p.startsWith('/_blob/') || p.startsWith('/tcg/') || p.startsWith('/timg/') || p.startsWith('/limg/')) return json({ error: 'signed_out' }, 401);
    if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Not found', { status: 404 });
    return loginPage();
  }

  if (p.startsWith('/api/')) return api(req, env, url);
  if (p.startsWith('/art/')) return art(req, env, ctx, url);
  if (p.startsWith('/_blob/')) return blob(env, p.slice(7));
  if (p.startsWith('/tcg/')) return tcg(req, ctx, url);
  if (p.startsWith('/timg/')) return timg(ctx, url);
  if (p.startsWith('/limg/')) return limg(ctx, url);

  if (p === '/' || p === '/index.html') return env.ASSETS.fetch(new Request(new URL('/app.html', url), req));
  if (p === '/app.html') return Response.redirect(new URL('/', url), 302);
  const res = await env.ASSETS.fetch(req);
  const r = new Response(res.body, res);
  r.headers.set('Cache-Control', 'private, max-age=3600');
  return r;
}

/* ---------------- auth ---------------- */
const enc = new TextEncoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

async function hmac(key, msg) {
  const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', k, enc.encode(msg))).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function eq(a, b) {
  if (a.length !== b.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function cookie(val, maxAge) {
  return `s=${val}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}
async function signedIn(req, env) {
  if (!env.SESSION_KEY) return false;
  const m = (req.headers.get('Cookie') || '').match(/(?:^|;\s*)s=([0-9]+)\.([A-Za-z0-9_-]+)/);
  if (!m) return false;
  const exp = +m[1];
  if (!(exp > Date.now())) return false;
  return eq(m[2], await hmac(env.SESSION_KEY, 'v1.' + exp));
}
// PASS_HASH format: pbkdf2$<iterations>$<salt b64>$<hash b64>
async function checkPass(pass, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
  const iter = +parts[1], salt = unb64(parts[2]);
  const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iter }, key, 256);
  return eq(b64(bits), parts[3]);
}
async function login(req, env) {
  const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
  const now = Date.now();
  const row = await env.DB.prepare('SELECT fails, first FROM logins WHERE ip = ?').bind(ip).first();
  const fresh = !row || now - row.first > FAIL_WINDOW;
  if (!fresh && row.fails >= MAX_FAILS) return loginPage('Too many tries. Wait 15 minutes and try again.', 429);
  let pass = '';
  try { pass = String((await req.formData()).get('p') || ''); } catch {}
  await new Promise(r => setTimeout(r, 300));
  if (pass && await checkPass(pass, env.PASS_HASH)) {
    await env.DB.prepare('DELETE FROM logins WHERE ip = ?').bind(ip).run();
    const exp = now + SESSION_DAYS * 864e5;
    const sig = await hmac(env.SESSION_KEY, 'v1.' + exp);
    return new Response(null, { status: 303, headers: { Location: '/', 'Set-Cookie': cookie(exp + '.' + sig, SESSION_DAYS * 86400) } });
  }
  if (fresh) await env.DB.prepare('INSERT OR REPLACE INTO logins (ip, fails, first) VALUES (?, 1, ?)').bind(ip, now).run();
  else await env.DB.prepare('UPDATE logins SET fails = fails + 1 WHERE ip = ?').bind(ip).run();
  return loginPage('That didn’t work.', 401);
}
function loginPage(msg = '', status = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><title>Sign in</title>
<style>
:root{color-scheme:light dark;--bg:#f4f5f7;--card:#fff;--ink:#1c2030;--muted:#6a7185;--line:#d9dce4;--accent:#2f6bff}
@media (prefers-color-scheme:dark){:root{--bg:#0b0f19;--card:#151a27;--ink:#e6e9f2;--muted:#8e96ab;--line:#2a3142;--accent:#4ea1ff}}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:15px system-ui,-apple-system,"Segoe UI",sans-serif;padding:16px}
form{width:min(340px,100%);background:var(--card);border:1px solid var(--line);border-radius:12px;padding:24px;display:flex;flex-direction:column;gap:12px}
h1{font-size:18px;margin:0 0 4px}input{font:inherit;padding:10px 12px;border:1px solid var(--line);border-radius:8px;background:var(--bg);color:inherit}
button{font:inherit;font-weight:600;padding:10px;border:0;border-radius:8px;background:var(--accent);color:#fff;cursor:pointer}
p{margin:0;color:var(--muted);font-size:13px}
</style></head><body>
<form method="post" action="/login"><h1>Sign in</h1>
<input type="password" name="p" autocomplete="current-password" aria-label="Password" placeholder="Password" required autofocus>
<button>Continue</button>${msg ? `<p role="alert">${msg}</p>` : ''}</form></body></html>`;
  return new Response(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}

/* ---------------- data api ---------------- */
function json(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}
async function api(req, env, url) {
  const parts = url.pathname.split('/').filter(Boolean); // api, c|d|blob, ...
  const m = req.method;
  if (m !== 'GET' && req.headers.get('X-Req') !== '1') return json({ error: 'bad_request' }, 400);

  if (parts[1] === 'c' && parts.length === 3 && m === 'GET') {
    const coll = parts[2]; if (!COLLS.has(coll)) return json({ error: 'not_found' }, 404);
    const { results } = await env.DB.prepare('SELECT id, data FROM docs WHERE coll = ?').bind(coll).all();
    return json({ docs: results.map(r => ({ id: r.id, data: JSON.parse(r.data) })) });
  }
  if (parts[1] === 'd' && parts.length === 4) {
    const coll = parts[2], id = decodeURIComponent(parts[3]);
    if (!COLLS.has(coll) || !/^[A-Za-z0-9_\-.~:@+]{1,200}$/.test(id)) return json({ error: 'not_found' }, 404);
    if (m === 'DELETE') { await env.DB.prepare('DELETE FROM docs WHERE coll = ? AND id = ?').bind(coll, id).run(); return json({ ok: true }); }
    if (m === 'PUT' || m === 'PATCH') {
      const text = await req.text();
      if (text.length > 900_000) return json({ error: 'too_big' }, 413);
      let body; try { body = JSON.parse(text); } catch { return json({ error: 'bad_json' }, 400); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'bad_json' }, 400);
      if (m === 'PATCH') {
        const row = await env.DB.prepare('SELECT data FROM docs WHERE coll = ? AND id = ?').bind(coll, id).first();
        body = Object.assign(row ? JSON.parse(row.data) : {}, body);
      }
      await env.DB.prepare('INSERT INTO docs (coll, id, data, updated) VALUES (?, ?, ?, ?) ON CONFLICT(coll, id) DO UPDATE SET data = excluded.data, updated = excluded.updated')
        .bind(coll, id, JSON.stringify(body), Date.now()).run();
      return json({ ok: true });
    }
  }
  if (parts[1] === 'blob' && parts.length === 2 && m === 'POST') {
    const type = (req.headers.get('Content-Type') || '').split(';')[0];
    if (!/^image\/(jpeg|png|webp)$/.test(type)) return json({ error: 'bad_type' }, 415);
    const buf = await req.arrayBuffer();
    if (buf.byteLength > 1_800_000) return json({ error: 'too_big' }, 413);
    const id = crypto.randomUUID().replace(/-/g, '');
    await env.DB.prepare('INSERT INTO blobs (id, type, data, created) VALUES (?, ?, ?, ?)').bind(id, type, buf, Date.now()).run();
    return json({ id });
  }
  if (parts[1] === 'read' && parts.length === 2 && m === 'POST') return readCards(req, env);
  if (parts[1] === 'fx' && parts.length === 2 && m === 'GET') return fxRate();
  if (parts[1] === 'pc' && parts.length === 2 && m === 'GET') return pcPrice(url);
  if (parts[1] === 'setinfo' && parts.length === 2 && m === 'GET') return setDetails(env, url);
  if (parts[1] === 'battle' && parts.length === 2 && m === 'GET') return battleStats(env, url);
  return json({ error: 'not_found' }, 404);
}

/* ---------------- v18: game data for the Battle page ----------------
   GET /api/battle?code=SVI&nums=1,2,3 gives each card's HP, type, stage, attacks, weakness, resistance and retreat cost,
   trimmed from TCGdex's English card data. At most 30 cards a call, so one call stays under the Worker's subrequest limit.
   Japanese sets return nothing (their text is in Japanese), and the page leaves those cards out of the decks. */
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
async function battleStats(env, url) {
  const code = url.searchParams.get('code') || '';
  if (!/^[A-Za-z0-9.]{1,16}$/.test(code)) return json({ error: 'bad_code' }, 400);
  const nums = [...new Set((url.searchParams.get('nums') || '').split(',').map(n => parseInt(n, 10)).filter(n => n > 0 && n < 2000))].slice(0, 30);
  const info = await setInfo(env, code, url.origin).catch(() => null);
  if (!info) return json({ error: 'no_set' }, 404);
  const cards = {};
  if (info.lang === 'en') {
    await Promise.all(nums.map(async n => {
      const img = info.cards[n]; if (!img) return;
      const lid = img.split('/').pop();
      try { cards[n] = trimBattle(await getJSON(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(info.id + '-' + lid)}`, 604800)); } catch {}
    }));
  }
  return json({ code, lang: info.lang, cards });
}

/* ---------------- reading cards from a photo (Cloudflare Workers AI; the photo stays inside Cloudflare) ---------------- */
const READ_MODEL = '@cf/meta/llama-4-scout-17b-16e-instruct';
const READ_PROMPT = `You are identifying Pokemon trading cards in a photo (one card, or a binder page of up to 9).
For EACH card you can see, left to right then top to bottom, return:
- name: the card name exactly as printed (e.g. "Galarian Slowpoke", "Garganacl ex")
- number: the collector number as printed bottom-left or bottom-right, e.g. "095/196" ("" if unreadable)
- setName: your best guess of the English set name ("" if unsure)
- finish: one of "regular", "holo" (shiny art only), "reverse" (shiny everywhere except the art), "fullart"
- box: [x, y, w, h] the card's position as fractions 0-1 of the image width/height
- sure: true if you could read the name and number clearly, otherwise false
Reply with only JSON, no other text: {"cards":[...]}`;
function b64Bytes(buf) {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
function firstJson(text) {
  if (text && typeof text === 'object') return text;
  const t = String(text || '').replace(/```(?:json)?/g, '');
  const i = t.indexOf('{'), j = t.lastIndexOf('}');
  if (i < 0 || j <= i) return null;
  try { return JSON.parse(t.slice(i, j + 1)); } catch { return null; }
}
async function readCards(req, env) {
  if (!env.AI) return json({ error: 'ai_not_bound' }, 503);
  const type = (req.headers.get('Content-Type') || '').split(';')[0];
  if (!/^image\/(jpeg|png|webp)$/.test(type)) return json({ error: 'bad_type' }, 415);
  const buf = await req.arrayBuffer();
  if (buf.byteLength > 1_800_000) return json({ error: 'too_big' }, 413);
  let out;
  try {
    out = await env.AI.run(READ_MODEL, {
      messages: [{ role: 'user', content: [
        { type: 'text', text: READ_PROMPT },
        { type: 'image_url', image_url: { url: `data:${type};base64,${b64Bytes(buf)}` } },
      ] }],
      max_tokens: 1800, temperature: 0.1,
    });
  } catch (e) {
    const msg = String(e && e.message || e);
    return json({ error: /limit|quota|neuron|429/i.test(msg) ? 'rate_limited' : 'ai_failed', detail: msg.slice(0, 300) }, /limit|quota|neuron|429/i.test(msg) ? 429 : 502);
  }
  const parsed = firstJson(out && (out.response ?? out.result ?? out));
  if (!parsed || !Array.isArray(parsed.cards)) return json({ error: 'unreadable', detail: String(out && out.response || '').slice(0, 300) }, 502);
  const cards = parsed.cards.slice(0, 12).map(c => ({
    name: String(c.name || '').slice(0, 80), number: String(c.number || '').slice(0, 20), setName: String(c.setName || '').slice(0, 80),
    finish: String(c.finish || 'regular').slice(0, 20), box: Array.isArray(c.box) ? c.box.slice(0, 4).map(Number) : [0, 0, 1, 1], sure: !!c.sure,
  }));
  return json({ cards });
}

async function blob(env, id) {
  if (!/^[a-f0-9]{32}$/.test(id)) return new Response('Not found', { status: 404 });
  const row = await env.DB.prepare('SELECT type, data FROM blobs WHERE id = ?').bind(id).first();
  if (!row) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(row.data), { headers: { 'Content-Type': row.type, 'Cache-Control': 'private, max-age=31536000, immutable' } });
}

/* ---------------- card art ---------------- */
// Our set code -> TCGdex set id (checked first). Anything not listed is matched by name.
const TCGDEX_EN = {
  SVI: 'sv01', PAL: 'sv02', OBF: 'sv03', MEW: 'sv03.5', PAR: 'sv04', PAF: 'sv04.5', TEF: 'sv05', TWM: 'sv06', SCR: 'sv07',
  SSP: 'sv08', PRE: 'sv08.5', JTG: 'sv09', DRI: 'sv10', WHT: 'sv10.5w', MEG: 'me01', PFL: 'me02',
  SSH: 'swsh1', RCL: 'swsh2', DAA: 'swsh3', VIV: 'swsh4', BST: 'swsh5', CRE: 'swsh6', EVS: 'swsh7', FST: 'swsh8',
  ASR: 'swsh10', PGO: 'swsh10.5', LOR: 'swsh11', SIT: 'swsh12', CEL: 'cel25',
  BUS: 'sm3', SLG: 'sm3.5', CIN: 'sm4', UPR: 'sm5', CES: 'sm7', DRM: 'sm7.5', LOT: 'sm8', TEU: 'sm9', UNB: 'sm10', UNM: 'sm11', HIF: 'sm115',
  XY: 'xy1', FLF: 'xy2', FFI: 'xy3', PHF: 'xy4', PRC: 'xy5', FCO: 'xy10', EVO: 'xy12', LTR: 'bw11', TR: 'base5',
};
// v15.1: set ids on images.pokemontcg.io, each checked to answer 200 for card 2 (small and _hires) on 3 Dec 2026
const PTCG_IMG = {
  SVI: 'sv1', PAL: 'sv2', OBF: 'sv3', MEW: 'sv3pt5', PAR: 'sv4', PAF: 'sv4pt5', TEF: 'sv5', TWM: 'sv6', SFA: 'sv6pt5', SCR: 'sv7', SSP: 'sv8', PRE: 'sv8pt5',
  JTG: 'sv9', DRI: 'sv10', WHT: 'rsv10pt5', BLK: 'zsv10pt5', MEG: 'me1', PFL: 'me2',
  SSH: 'swsh1', RCL: 'swsh2', DAA: 'swsh3', VIV: 'swsh4', SHF: 'swsh45', BST: 'swsh5', CRE: 'swsh6', EVS: 'swsh7', CEL: 'cel25', FST: 'swsh8', BRS: 'swsh9',
  ASR: 'swsh10', PGO: 'pgo', LOR: 'swsh11', SIT: 'swsh12', CRZ: 'swsh12pt5',
  SUM: 'sm1', GRI: 'sm2', BUS: 'sm3', SLG: 'sm35', CIN: 'sm4', UPR: 'sm5', FLI: 'sm6', CES: 'sm7', DRM: 'sm75', LOT: 'sm8', TEU: 'sm9', UNB: 'sm10', UNM: 'sm11', HIF: 'sm115', CEC: 'sm12',
  XY: 'xy1', FLF: 'xy2', FFI: 'xy3', PHF: 'xy4', PRC: 'xy5', ROS: 'xy6', AOR: 'xy7', BKT: 'xy8', BKP: 'xy9', GEN: 'g1', FCO: 'xy10', STS: 'xy11', EVO: 'xy12',
  LTR: 'bw11', TR: 'base5', BS: 'base1', JU: 'base2', FO: 'base3',
};
// v22.4: Japanese sets on Limitless TCG's image server, whose card numbers aren't zero-padded (M2a_81_R_JP_SM.png).
// TCGdex lists these sets with no pictures at all (checked 8 Dec 2026: M2a and M3 answer 0 cards with images), which left them blank.
const LIMITLESS_JP = { m1L: 'M1L', m1S: 'M1S', m2a: 'M2a', m3: 'M3', sv8: 'SV8', m7: 'M7', JNS: 'M4', JAE: 'M5' };
const JA_IDS = { m1L: ['M1L'], m1S: ['M1S'], m2a: ['M2a', 'M2A'], m3: ['M3'], sv8: ['SV8'], m7: ['M7'] };
const memo = new Map();
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, ' ').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();

async function getJSON(u, ttl = 86400) {
  const r = await fetch(u, { cf: { cacheTtl: ttl, cacheEverything: true }, headers: { 'User-Agent': 'binder-viewer/1.0' } });
  if (!r.ok) throw new Error('fetch ' + r.status + ' ' + u);
  return r.json();
}
async function setsList(lang) {
  const k = 'list:' + lang;
  if (!memo.has(k)) memo.set(k, getJSON(`https://api.tcgdex.net/v2/${lang}/sets`).catch(e => { memo.delete(k); throw e; }));
  return memo.get(k);
}
async function setsJson(env, origin) {
  if (!memo.has('ours')) memo.set('ours', env.ASSETS.fetch(new Request(origin + '/sets.json')).then(r => r.json()).catch(e => { memo.delete('ours'); throw e; }));
  return memo.get('ours');
}
function pickByName(name, list) {
  const n = norm(name).replace(/^japanese /, '');
  const toks = n.split(' ');
  const exact = list.find(s => norm(s.name) === n);
  if (exact) return exact.id;
  // all our words appear in theirs (e.g. "McDonald's 2018" -> "McDonald's Collection 2018"); shortest wins
  const sup = list.filter(s => { const t = norm(s.name).split(' '); return toks.every(w => t.includes(w)); })
    .sort((a, b) => a.name.length - b.name.length);
  if (sup.length) return sup[0].id;
  return null;
}
// Returns {lang, cards: {num: imageBase}} or null
async function setInfo(env, code, origin) {
  const k = 'set:' + code;
  if (memo.has(k)) return memo.get(k);
  const p = (async () => {
    const ours = (await setsJson(env, origin)).sets[code];
    if (!ours) return null;
    const tries = [];
    if (JA_IDS[code]) for (const id of JA_IDS[code]) tries.push(['ja', id]);
    if (TCGDEX_EN[code]) tries.push(['en', TCGDEX_EN[code]]);
    try { const id = pickByName(ours.name, await setsList('en')); if (id) tries.push(['en', id]); } catch {}
    for (const [lang, id] of tries) {
      try {
        const s = await getJSON(`https://api.tcgdex.net/v2/${lang}/sets/${encodeURIComponent(id)}`);
        const cards = {};
        for (const c of s.cards || []) { const n = parseInt(c.localId, 10); if (c.image && n && !(n in cards)) cards[n] = c.image; }
        if (Object.keys(cards).length) return { lang, id, cards };
      } catch {}
    }
    return { lang: null, id: null, cards: {} };
  })();
  memo.set(k, p);
  p.catch(() => memo.delete(k));
  return p;
}
async function pokemontcgImage(code, num, small) {
  try {
    const q = encodeURIComponent(`set.ptcgoCode:${code} number:${num}`);
    const j = await getJSON(`https://api.pokemontcg.io/v2/cards?q=${q}&select=images&pageSize=1`, 604800);
    const im = j.data && j.data[0] && j.data[0].images;
    return im ? (small ? im.small : im.large) : null;
  } catch { return null; }
}
async function art(req, env, ctx, url) {
  const m = url.pathname.match(/^\/art\/([A-Za-z0-9]{1,8})\/(\d{1,4})$/);
  if (!m) return new Response('Not found', { status: 404 });
  const [, code, numS] = m, num = +numS, small = url.searchParams.get('s') === 'small';
  const cache = caches.default;
  const key = new Request(`${url.origin}/__art3/${code}/${num}/${small ? 's' : 'l'}`); // v15.1: new key, so day-long misses saved while TCGdex was down are skipped
  const hit = await cache.match(key);
  if (hit) { const r = new Response(hit.body, hit); r.headers.set('Cache-Control', r.status === 200 ? 'private, max-age=2592000' : 'private, max-age=86400'); return r; }

  let src = null;
  const info = await setInfo(env, code, url.origin).catch(() => null);
  if (info && info.cards[num]) src = `${info.cards[num]}/${small ? 'low' : 'high'}.webp`;
  let img = src ? await fetch(src, { cf: { cacheTtl: 2592000, cacheEverything: true } }).catch(() => null) : null;
  // v15.1: more picture sources, tried in order, so one site being down (TCGdex answered 503 on 3 Dec 2026) doesn't blank a set:
  // the Pokémon TCG API's image server by fixed address (no API call), then Limitless TCG's image server, then the Pokémon TCG API search.
  const get = u => fetch(u, { cf: { cacheTtl: 2592000, cacheEverything: true } }).catch(() => null);
  if ((!img || !img.ok) && PTCG_IMG[code]) img = await get(`https://images.pokemontcg.io/${PTCG_IMG[code]}/${num}${small ? '' : '_hires'}.png`);
  if ((!img || !img.ok) && LIMITLESS_JP[code]) { const L = LIMITLESS_JP[code]; img = await get(`https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpc/${L}/${L}_${num}_R_JP${small ? '_SM' : '_LG'}.png`); }
  if ((!img || !img.ok) && !LIMITLESS_JP[code] && /^[A-Z0-9]{2,4}$/.test(code)) img = await get(`https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/${code}/${code}_${String(num).padStart(3, '0')}_R_EN${small ? '_SM' : '_LG'}.png`);
  if (!img || !img.ok) {
    const alt = await pokemontcgImage(code, num, small);
    img = alt ? await get(alt) : null;
  }
  if (!img || !img.ok) {
    // a miss is remembered for an hour only, since it is often a source that is briefly down
    const miss = new Response('No art', { status: 404, headers: { 'Cache-Control': 'private, max-age=600' } });
    ctx.waitUntil(cache.put(key, new Response('No art', { status: 404, headers: { 'Cache-Control': 'public, max-age=3600' } })));
    return miss;
  }
  const body = await img.arrayBuffer();
  const type = img.headers.get('Content-Type') || 'image/webp';
  ctx.waitUntil(cache.put(key, new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=2592000' } })));
  return new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=2592000' } });
}

// Read-only pass-through to TCGdex for the multiverse tab (series, sets, cards, name search), cached a day.
const TCG_PATH = /^\/tcg\/(en|ja)\/(series|series\/[A-Za-z0-9.\-]{1,24}|sets\/[A-Za-z0-9.\-]{1,24}|cards\/[A-Za-z0-9.\-]{1,40}|cards)$/;
async function tcg(req, ctx, url) {
  const m = url.pathname.match(TCG_PATH);
  if (!m || req.method !== 'GET') return json({ error: 'not_found' }, 404);
  let q = '';
  if (m[2] === 'cards') {
    const name = (url.searchParams.get('name') || '').trim().slice(0, 40);
    if (name.length < 2) return json({ error: 'name_needed' }, 400);
    q = '?name=' + encodeURIComponent(name);
  }
  const cache = caches.default;
  const key = new Request(`${url.origin}/__tcg/${m[1]}/${m[2]}${q}`);
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, { status: hit.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=3600' } });
  const r = await fetch(`https://api.tcgdex.net/v2/${m[1]}/${m[2]}${q}`, { headers: { 'User-Agent': 'binder-viewer/1.0' }, cf: { cacheTtl: 86400, cacheEverything: true } }).catch(() => null);
  if (!r) return json({ error: 'upstream' }, 502);
  const body = await r.text();
  const status = r.ok ? 200 : (r.status === 404 ? 404 : 502);
  if (status !== 502) ctx.waitUntil(cache.put(key, new Response(body, { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=86400' } })));
  return new Response(body, { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=3600' } });
}
// Images from TCGdex's asset host only (card scans, set logos and symbols), cached a month.
async function timg(ctx, url) {
  const m = url.pathname.match(/^\/timg\/((?:en|ja|univ)\/[A-Za-z0-9._\/\-]{1,120}\.(?:webp|png|jpg))$/);
  if (!m || m[1].includes('..')) return new Response('Not found', { status: 404 });
  const cache = caches.default;
  const key = new Request(`${url.origin}/__timg/${m[1]}`);
  const hit = await cache.match(key);
  if (hit) { const h = new Response(hit.body, hit); h.headers.set('Cache-Control', 'private, max-age=2592000'); return h; }
  const r = await fetch(`https://assets.tcgdex.net/${m[1]}`, { cf: { cacheTtl: 2592000, cacheEverything: true } }).catch(() => null);
  if (!r || !r.ok) return new Response('No image', { status: 404, headers: { 'Cache-Control': 'private, max-age=86400' } });
  const body = await r.arrayBuffer();
  const type = r.headers.get('Content-Type') || 'image/webp';
  ctx.waitUntil(cache.put(key, new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': 'public, max-age=2592000' } })));
  return new Response(body, { headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=2592000' } });
}
// Basic energy scans TCGdex doesn't have (Scarlet & Violet Energy, Mega Evolution Energy), from Limitless TCG's image host only, cached a month.
async function limg(ctx, url) {
  const m = url.pathname.match(/^\/limg\/((SVE|MEE)\/\2_0\d\d_R_EN(?:_SM)?\.png)$/); // v20.9: _SM is the small scan, for phone rip boards
  if (!m) return new Response('Not found', { status: 404 });
  const cache = caches.default;
  const key = new Request(`${url.origin}/__limg/${m[1]}`);
  const hit = await cache.match(key);
  if (hit) { const h = new Response(hit.body, hit); h.headers.set('Cache-Control', 'private, max-age=2592000'); return h; }
  const r = await fetch(`https://limitlesstcg.nyc3.cdn.digitaloceanspaces.com/tpci/${m[1]}`, { cf: { cacheTtl: 2592000, cacheEverything: true } }).catch(() => null);
  if (!r || !r.ok) return new Response('No image', { status: 404, headers: { 'Cache-Control': 'private, max-age=86400' } });
  const body = await r.arrayBuffer();
  ctx.waitUntil(cache.put(key, new Response(body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=2592000' } })));
  return new Response(body, { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=2592000' } });
}

/* ---------------- v17: set details for the set dashboard ---------------- */
// Release date, series and each card's rarity, from the Pokémon TCG API (api.pokemontcg.io). That API often answers 500,
// so each call is tried up to 4 times, and a complete answer is kept at the edge for 7 days. If it fails, the release
// date and series come from TCGdex instead and the rarities are left out (the page then groups cards by price).
async function ptcgJSON(u) {
  let last;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': 'binder-viewer/1.0' } });
      if (r.ok) return await r.json();
      last = r.status;
    } catch (e) { last = 'net'; }
    await new Promise(res => setTimeout(res, 300 * (i + 1)));
  }
  throw new Error('ptcg ' + last);
}
async function setDetails(env, url) {
  const code = url.searchParams.get('code') || '';
  if (!/^[A-Za-z0-9.]{1,16}$/.test(code)) return json({ error: 'bad_code' }, 400);
  const cache = caches.default, key = new Request(`${url.origin}/__setinfo/v1/${code}`);
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=3600' } });
  let ours;
  try { ours = (await setsJson(env, url.origin)).sets[code]; } catch {}
  if (!ours) return json({ error: 'no_set' }, 404);
  const out = { code, released: '', series: '', rar: null, src: '' };
  try {
    if (!memo.has('ptcg:sets')) memo.set('ptcg:sets', ptcgJSON('https://api.pokemontcg.io/v2/sets?select=id,name,ptcgoCode,series,releaseDate&pageSize=250').catch(e => { memo.delete('ptcg:sets'); throw e; }));
    const sets = (await memo.get('ptcg:sets')).data || [];
    const n = norm(ours.name);
    const s = sets.find(x => x.id === PTCG_IMG[code]) || sets.find(x => x.ptcgoCode === code && norm(x.name) === n) || sets.find(x => norm(x.name) === n) || sets.find(x => x.ptcgoCode === code);
    if (s) {
      out.released = String(s.releaseDate || '').replace(/\//g, '-'); out.series = s.series || ''; out.src = 'pokemontcg.io';
      const rar = {};
      for (let page = 1; page <= 4; page++) {
        const j = await ptcgJSON(`https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent('set.id:' + s.id)}&select=number,rarity&pageSize=250&page=${page}`);
        for (const c of j.data || []) { const num = /^\d+$/.test(c.number) ? +c.number : null; if (num && c.rarity && !(num in rar)) rar[num] = c.rarity; }
        if (page * 250 >= (j.totalCount || 0)) break;
      }
      if (Object.keys(rar).length) out.rar = rar;
    }
  } catch {}
  if (!out.released) {
    try {
      const info = await setInfo(env, code, url.origin);
      if (info && info.id) {
        const s = await getJSON(`https://api.tcgdex.net/v2/${info.lang}/sets/${encodeURIComponent(info.id)}`);
        out.released = s.releaseDate || ''; out.series = (s.serie && s.serie.name) || ''; out.src = 'TCGdex';
      }
    } catch {}
  }
  const body = JSON.stringify(out);
  if (out.rar) await cache.put(key, new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=604800' } }));
  return new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=600' } });
}

/* ---------------- v13: US$ -> CA$ rate and sealed-product prices ---------------- */
// Bank of Canada's daily USD/CAD rate (Valet API, series FXUSDCAD), cached at the edge for 6 hours.
async function fxRate() {
  try {
    const r = await fetch('https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=1', { cf: { cacheTtl: 21600, cacheEverything: true }, headers: { 'User-Agent': 'binder-viewer/1.0' } });
    if (!r.ok) return json({ error: 'fx_' + r.status }, 502);
    const j = await r.json(), o = j.observations && j.observations[0], v = o && o.FXUSDCAD && +o.FXUSDCAD.v;
    if (!v || !(v > 0.5 && v < 3)) return json({ error: 'fx_bad' }, 502);
    return json({ rate: v, date: o.d, source: 'Bank of Canada daily rate (FXUSDCAD)' });
  } catch (e) { return json({ error: 'fx_fail' }, 502); }
}
// PriceCharting's "Ungraded" (sealed) price for one product page, e.g. ?p=pokemon-perfect-order/booster-bundle. Cached 12 hours.
async function pcPrice(url) {
  const path = url.searchParams.get('p') || '';
  if (!/^pokemon-[a-z0-9-]{1,60}\/[a-z0-9&;%-]{1,80}$/.test(path)) return json({ error: 'bad_path' }, 400);
  try {
    const r = await fetch('https://www.pricecharting.com/game/' + path, { cf: { cacheTtl: 43200, cacheEverything: true }, headers: { 'User-Agent': 'Mozilla/5.0 (binder-viewer)' } });
    if (!r.ok) return json({ error: 'pc_' + r.status }, 502);
    const html = await r.text();
    const m = html.match(/id="used_price">\s*<span class="price js-price">\s*\$([0-9,]+\.[0-9]{2})/);
    if (!m) return json({ error: 'pc_noprice' }, 502);
    const n = html.match(/id="product_name"[^>]*>\s*([^<]+?)\s*</);
    return json({ usd: +m[1].replace(/,/g, ''), name: n ? n[1] : '', path });
  } catch (e) { return json({ error: 'pc_fail' }, 502); }
}
