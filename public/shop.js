/* Pika Pika Binder: the Pack game shop (v20, 6 Dec 2026).
   the owner asked for "a virtual store" that sells sealed product for play money: buying spends the game wallet, a bought product
   sits on the "My sealed" shelf until it's opened, opening turns it into its real number of packs, and each pack is torn on the
   usual rip screen (one, or three boards at once) with the pulls going to the virtual binder.
   Products and prices: public/store.json, built by tools/store/build-store.mjs from the price research of 4-5 Dec 2026.
   Pack contents come from the product's own set when the site has that set (store.json `code`), else from every set.
   Saved in vgame/state (vstate.shop) with the wallet, so it's on every device. Loaded after app.html's script and uses its
   globals (vstate, saveVState, showOpening, drawSlots, fpPool, addToVB, money, esc, sfx, sparks, toast...). Everything else stays
   inside this function so no name here can clash with app.html's. */
(() => {
'use strict';
// app.html's script runs inside its own function, so it hands the shop what it needs as window.PPB (see the end of app.html):
// getters for what changes (vstate, vstateLoaded, view, op, SETS, db) and the functions and tables that don't.
const P = window.PPB;
const {money, esc, sfx, sparks, toast, today, saveVState, showOpening, closeOpening, addMorePacks, addToVB, vbIsNew, drawSlots, fpPool, fpItem, fpKind,
  finsOf, cardOf, realArtUrl, renderGame, fp, RM, PK_BALL, FP_BANDS, slotSpec} = P;
let STORE = null, storeErr = false;
const sh = {tab:'shop', era:'', kind:'', q:'', sort:'feat', show:48, arm:'', msg:'', mode:'sets', set:'', price:''};

/* ---------- product shapes and groups ---------- */
const SHAPE = t => /case|display/i.test(t) ? 'case'
  : /booster box/i.test(t) ? 'box'
  : /ETB/.test(t) ? 'etb'
  : /blister/i.test(t) ? 'blister'
  : /pack/i.test(t) && !/bundle/i.test(t) ? 'pack'
  : /bundle|surprise|tin/i.test(t) ? 'bundle' : 'coll';
const KINDS = [['', 'Everything'], ['pack', 'Packs & blisters'], ['bundle', 'Bundles & tins'], ['etb', 'Elite Trainer Boxes'], ['box', 'Booster boxes'], ['coll', 'Collections'], ['case', 'Cases']];
const kindOf = p => { const s = SHAPE(p.type); return s === 'blister' ? 'pack' : s; };
const ERAS = [['', 'All eras'], ['Mega Evolution', 'Mega Evolution'], ['Scarlet & Violet', 'Scarlet & Violet'], ['Older', 'Older'], ['Japanese', 'Japanese'], ['Chinese', 'Chinese']];
const short = p => String(p.type).replace(/^PC ETB$/, 'Pokémon Center ETB').replace(/^ETB$/, 'Elite Trainer Box').replace(/^UPC$/, 'Ultra-Premium Collection');
const hueSet = s => { let h = 7; for (const ch of String(s)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
const perPack = p => p.packs ? p.price / p.packs : null;
const byId = id => STORE && STORE.find(p => p.id === id);
const m0 = v => money(v).replace(/\.00$/, '');

/* ---------- what's in a pack (v20.3: real-world pull rates by rarity) ---------- */
// the owner, 6 Dec 2026: "I want the odds of pulling the different cards (ir, sir, mur, etc) to roughly be happening the same as
// reality. Just generalize it for all sets". Each card gets a rarity tier from public/setinfo.json (the rarity names the Pokémon
// TCG API gives); a set with no rarity list there (the Japanese sets) gets tiers worked out from card number and price (guessTiers).
// A pack is laid out like a real one: commons, uncommons, two reverse-holo slots that a hit can replace, and a rare slot.
// Odds are per pack, one table per era. Nobody publishes official rates, so these are rounded from estimates read 6 Dec 2026:
//  Mega Evolution: TCGplayer's sample of 5,000+ packs, as reported by pokemonpricetracker.com and comicbook.com:
//    Illustration Rare 1 in 9, Special Illustration Rare 1 in 101, Mega Hyper Rare 1 in 1,260.
//  Scarlet & Violet: TCGplayer data for Temporal Forces via pokebeach.com and a Temporal Forces breakdown: Double Rare 1 in 6,
//    Ultra Rare 1 in 15, ACE SPEC 1 in 20, Hyper Rare 1 in 129 (other sets 1 in 54 to 1 in 180).
//  Sword & Shield: cardcodex.com's Rebel Clash rates: VMAX 1 in 29, Rainbow 1 in 67, gold Secret 1 in 105.
//  Sun & Moon: elitefourum.com pack samples: Rainbow and gold Secret about 1 in 90 to 1 in 130.
//  Japanese: samuraiswordtokyo.com's per-box estimates (30 packs): about 2 AR a box, one SR-or-better a box, SAR about half a box
//    (its pages disagree), UR 1 in 5 to 8 boxes, MUR 1 in 10 to 25 boxes.
// Marked "est." below: no figure was read for it, so it's the game's own guess in line with the rest (holo rares 1 in 3 is the
// long-standing rule of thumb for older sets). High-class Japanese packs (10 cards) are a guess too: every pack an RR and an AR or better.
const TIER_OF = {'Common':'C', 'Uncommon':'U', 'Rare':'R', 'Rare Holo':'RH', 'Promo':'R',
  'Double Rare':'DR', 'Rare Holo EX':'DR', 'Rare Holo GX':'DR', 'Rare Holo V':'DR', 'Rare Prime':'DR', 'LEGEND':'DR', 'Rare Holo LV.X':'DR', 'Rare BREAK':'BRK',
  'Rare Prism Star':'SP', 'Radiant Rare':'SP', 'Amazing Rare':'SP', 'Rare Shining':'SP',
  'Rare Holo VMAX':'BIG', 'Rare Holo VSTAR':'BIG', 'ACE SPEC Rare':'ACE', 'Rare ACE':'ACE',
  'Ultra Rare':'UR', 'Rare Ultra':'UR', 'MEGA_ATTACK_RARE':'UR', 'Shiny Ultra Rare':'UR',
  'Illustration Rare':'IR', 'Trainer Gallery Rare Holo':'IR', 'Pikachu Rare':'IR', 'Shiny Rare':'SHR', 'Rare Shiny':'SHR',
  'Special Illustration Rare':'SIR', 'Futuristic Rare':'SIR',
  'Rare Rainbow':'RAIN', 'Rare Secret':'HR', 'Hyper Rare':'HR', 'Rare Shiny GX':'HR', 'Black White Rare':'MHR', 'Mega Hyper Rare':'MHR'};
const TIER_NAME = {C:'Common', U:'Uncommon', R:'Rare', RH:'Holo rare', DR:'Double rare (ex, V, GX, EX)', BRK:'BREAK', SP:'Radiant, Prism Star, Amazing', BIG:'VMAX / VSTAR',
  ACE:'ACE SPEC', UR:'Ultra rare (full art)', IR:'Illustration rare (AR)', SHR:'Shiny rare', SIR:'Special illustration rare (SAR)', RAIN:'Rainbow rare', HR:'Hyper rare (gold)', MHR:'Mega hyper rare (MUR)'};
// slot A: the first reverse-holo slot; slot B: the second (illustration rares and gold land here in modern sets); R: the rare slot
const ODDS = {
  me:   {A:[['ACE', 1/20]], B:[['IR', 1/9], ['SIR', 1/101], ['HR', 1/130], ['MHR', 1/1260]], R:[['DR', 1/6], ['UR', 1/15]]},
  sv:   {A:[['ACE', 1/20], ['SHR', 1/4]], B:[['IR', 1/12], ['SIR', 1/60], ['HR', 1/110], ['MHR', 1/400]], R:[['DR', 1/6], ['UR', 1/15]]},
  swsh: {A:[['SP', 1/14], ['IR', 1/8]], B:[], R:[['RH', 1/4], ['DR', 1/7], ['BIG', 1/29], ['UR', 1/25], ['RAIN', 1/67], ['HR', 1/105]]},
  sm:   {A:[['SP', 1/12]], B:[], R:[['RH', 1/3], ['DR', 1/8], ['UR', 1/24], ['RAIN', 1/90], ['HR', 1/110]]},
  xy:   {A:[], B:[], R:[['RH', 1/3], ['DR', 1/8], ['BRK', 1/12], ['UR', 1/30], ['HR', 1/100]]},
  old:  {A:[], B:[], R:[['RH', 1/3], ['DR', 1/8], ['UR', 1/30], ['HR', 1/100]]},
  jp:   {A:[], B:[['IR', 1/15], ['UR', 1/45], ['SIR', 1/60], ['HR', 1/200], ['MHR', 1/500]], R:[['DR', 1/7]]},
  jpbig:{A:[], B:[['IR', 1/3], ['UR', 1/8], ['SIR', 1/12], ['HR', 1/40], ['MHR', 1/100]], R:[['DR', 1]], X:[['IR', .8], ['UR', .1], ['SIR', .07], ['HR', .02], ['MHR', .01]]}};
const LAYOUT = {en:['C','C','C','U','U','U','A','B','R'], jp:['C','C','U','B','R'], jpbig:['C','C','C','U','U','U','A','B','R','X']};
let RAR = null;                       // setinfo.json's sets: {code: {rar: {num: name}}}
const tierCache = {}, eraCache = {}, poolCache = {};
function rarEra(code){
  if (eraCache[code]) return eraCache[code];
  const r = RAR && RAR[code] && RAR[code].rar, names = new Set(r ? Object.values(r) : []), s = P.SETS[code];
  return eraCache[code] = !r ? (/^Japanese/.test(s.name) ? 'jp' : 'sv')
    : names.has('Mega Hyper Rare') || names.has('MEGA_ATTACK_RARE') ? 'me'
    : names.has('Special Illustration Rare') || names.has('Double Rare') ? 'sv'
    : names.has('Rare Holo V') || names.has('Rare Holo VMAX') ? 'swsh'
    : names.has('Rare Holo GX') ? 'sm' : names.has('Rare Holo EX') || names.has('Rare BREAK') ? 'xy' : 'old';
}
// no rarity list: the main set (up to the printed number) splits by price into commons, uncommons, rares and the dearest 15% as double
// rares; cards past the printed number are the secret rares, cheapest to dearest: 45% illustration, 25% ultra, 22% special, 8% gold
function guessTiers(code){
  const s = P.SETS[code], pr = s.printed || s.cards.length, out = {}, v = c => c.reg ?? c.rh ?? 0;
  const split = (L, cuts) => { L.sort((a, b) => v(a) - v(b)); L.forEach((c, i) => { const q = (i + .5) / L.length; out[c.num] = cuts.find(([t, hi]) => q < hi)[0]; }); };
  split(s.cards.filter(c => c.num <= pr), [['C', .35], ['U', .65], ['R', .85], ['DR', 2]]);
  split(s.cards.filter(c => c.num > pr), [['IR', .45], ['UR', .70], ['SIR', .92], [/Mega/i.test(s.name) ? 'MHR' : 'HR', 2]]);
  return out;
}
function tiersOf(code){
  if (tierCache[code]) return tierCache[code];
  const r = RAR && RAR[code] && RAR[code].rar; if (!r) return tierCache[code] = guessTiers(code);
  const s = P.SETS[code], pr = s.printed || 1e9, out = {};
  // a card numbered past the printed set is a secret rare whatever the list calls it (White Flare's 172/086 Victini is listed as
  // a plain "Rare" and sells for hundreds; as a Rare it turned up in most packs)
  for (const c of s.cards){ const n = r[c.num], t = n && TIER_OF[n] ? TIER_OF[n] : 'R'; out[c.num] = c.num > pr && REVABLE.has(t) ? 'HR' : t; }
  return tierCache[code] = out;
}
// a pool per tier, shaped like drawSlots wants it (one band each); `rev` holds the reverse-holo prints of commons, uncommons and rares.
// The every-set pool (products whose set the site lacks) folds the older tiers into the modern ones.
const FOLD = {RH:'R', BRK:'DR', SP:'DR', BIG:'UR', SHR:'IR', RAIN:'HR'}, REVABLE = new Set(['C', 'U', 'R', 'RH']);
function tierPools(code){
  const key = code || '*'; if (poolCache[key]) return poolCache[key];
  const pools = {any:[[]], rev:[[]]}, codes = code && P.SETS[code] ? [code] : Object.keys(P.SETS);
  for (const k of codes){ const tiers = tiersOf(k);
    for (const c of P.SETS[k].cards){ let t = tiers[c.num]; if (!t) continue; if (!code) t = FOLD[t] || t;
      let main = null;
      for (const f of finsOf(c)){ const e = fpItem(k, c, f); if (!e) continue; if (fpKind(e.f) === 'rev'){ if (REVABLE.has(t)) pools.rev[0].push(e); } else if (!main) main = e; }
      if (main){ (pools[t] = pools[t] || [[]])[0].push(main); pools.any[0].push(main); } } }
  return poolCache[key] = pools;
}
const has = (pools, t) => pools[t] && pools[t][0].length > 0;
const FALL = {R:['RH'], RH:['R'], rev:['C', 'U']};
const resolve = (t, pools) => [t, ...(FALL[t] || []), 'rev', 'C', 'U', 'R', 'RH', 'any'].find(k => has(pools, k));
// tiers the set doesn't have are skipped, so their chance goes to the slot's ordinary card
function pickTier(list, pools, fill){ let r = Math.random(); for (const [t, p] of list){ if (!has(pools, t)) continue; if (r < p) return t; r -= p; } return fill; }
const packKind = st => st.jp ? (st.big ? 'jpbig' : 'jp') : 'en';
const oddsFor = st => ODDS[st.jp ? packKind(st) : st.code ? rarEra(st.code) : 'sv'];
const cardsAPack = st => LAYOUT[packKind(st)].length + (st.jp ? 0 : 1);
function rollPack(st){
  const pools = tierPools(st.code), O = oddsFor(st);
  const slots = LAYOUT[packKind(st)].map(s => ({k: resolve(s === 'C' || s === 'U' ? s : pickTier(O[s] || [], pools, s === 'R' ? 'R' : s === 'X' ? 'IR' : 'rev'), pools), b: 0}));
  // v20.5: each card is a fresh copy. The rip screen writes which board a card belongs to onto the card itself (opQueue sets e.pk), so
  // when two packs from one set shared a common, both copies landed on the later board (the owner's 151 ×3: boards of 9, 7 and 11).
  return drawSlots(slots, pools).map(e => ({...e}));
}
// for checking from the console: renderShop.packStats(stack, 20000) gives the average value and how often each tier turned up
function packStats(st, n = 5000){
  const T = tiersOf, cnt = {}; let v = 0;
  for (let i = 0; i < n; i++) for (const e of rollPack(st)){ v += e.v; const t = (T(e.code) || {})[e.num] || '?'; const k = fpKind(e.f) === 'rev' ? 'rev' : t; cnt[k] = (cnt[k] || 0) + 1; }
  return {avg: +(v / n).toFixed(2), cost: packCost(st), per: Object.fromEntries(Object.entries(cnt).map(([k, c]) => [k, '1 in ' + (n / c).toFixed(1)]))};
}

// what a product's packs are like, and the per-pack chance of each tier its set has (a tier that can land in two slots adds up)
const stLike = p => ({code: p.code, jp: p.era === 'Japanese', big: p.era === 'Japanese' && p.packs <= 10});
function oddsHtml(st){
  const pools = tierPools(st.code), O = oddsFor(st), tot = {};
  for (const sl of LAYOUT[packKind(st)]) for (const [t, p] of (O[sl] || [])) if (has(pools, t)) tot[t] = (tot[t] || 0) + p;
  const L = Object.entries(tot).sort((a, b) => b[1] - a[1]);
  const oneIn = p => p >= .999 ? 'every pack' : p > .5 ? Math.round(p * 100) + '% of packs' : '1 in ' + Math.round(1 / p).toLocaleString('en-US') + ' packs';
  const guessed = st.code && !(RAR && RAR[st.code] && RAR[st.code].rar);
  const rows = L.map(([t, p]) => `<li><span>${esc(TIER_NAME[t] || t)}</span><b>${oneIn(p)}</b></li>`).join('');
  return `<ul class="sh-odds">${rows}</ul>
    <p class="hint">The rest of every pack is commons, uncommons, reverse holos and a rare. Odds are per pack, rounded from real-world estimates (nobody publishes official ones). ${st.code ? 'Cards come from ' + esc(P.SETS[st.code].name) + '.' : 'Cards come from every set on this site.'}${guessed ? ' This set has no rarity list here, so its rarities are worked out from card number and price.' : ''}</p>`;
}
function oddsSheet(key){
  const st = S().packs[key]; if (!st) return;
  const w = document.createElement('div'); w.className = 'sh-det-veil'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true'); w.setAttribute('aria-label', 'Pull rates');
  w.innerHTML = `<div class="sh-det tile sh-oddsheet" style="--h:${hueSet(st.set)}"><button class="shd-x" data-shdx aria-label="Close">✕</button><h2>How often? <small>${esc(st.set)}</small></h2>${oddsHtml(st)}</div>`;
  document.body.appendChild(w); document.documentElement.style.overflow = 'hidden';
  const close = () => { w.remove(); document.documentElement.style.overflow = ''; document.removeEventListener('keydown', k, true); };
  const k = e => { if (e.key === 'Escape'){ e.stopPropagation(); close(); } }; document.addEventListener('keydown', k, true);
  w.addEventListener('click', e => { if (e.target === w || e.target.closest('[data-shdx]')) close(); });
  w.querySelector('.shd-x').focus();
}
const ownedOf = id => S().items.filter(x => x.id === id);

/* ---------- saved state (in vgame/state, next to the wallet) ---------- */
function S(){ P.vstate.shop = P.vstate.shop || {}; const s = P.vstate.shop; s.items = s.items || []; s.packs = s.packs || {}; s.bought = s.bought || 0; return s; }
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const stacks = () => Object.values(S().packs).filter(st => st.n > 0).sort((a, b) => b.n - a.n || a.set.localeCompare(b.set));
const sealedCount = () => S().items.length + stacks().reduce((n, st) => n + st.n, 0);

function buy(id, btn){
  const p = byId(id); if (!p || !p.packs) return;
  if (!P.db || !P.vstateLoaded){ sh.msg = 'Your game wallet isn’t reachable right now. Reload the page to try again.'; return renderShop(); }
  if (P.vstate.wallet < p.price){ toast(`You need ${money(p.price - P.vstate.wallet)} more for that.`); return; }
  // a dear product asks for a second tap, so a stray tap can't spend thousands
  if (p.price >= 1000 && sh.arm !== id){ sh.arm = id; btn.classList.add('armed'); btn.textContent = 'Tap again to buy'; setTimeout(() => { if (sh.arm === id){ sh.arm = ''; renderShop(); } }, 3500); return; }
  sh.arm = '';
  const s = S(); P.vstate.wallet = +(P.vstate.wallet - p.price).toFixed(2); P.vstate.spent = +((P.vstate.spent || 0) + p.price).toFixed(2);
  s.items.push({u: uid(), id, at: today(), paid: p.price}); s.bought++; saveVState();
  sfx.unlock(); sfx.pop();
  if (btn && !RM){ const r = btn.getBoundingClientRect(), dest = document.querySelector('[data-shtab="sealed"]'), d = dest && dest.getBoundingClientRect();
    sparks(r.left + r.width / 2, r.top + r.height / 2, 30, false);
    if (d){ const f = document.createElement('div'); f.className = 'sh-fly'; f.style.setProperty('--h', hueSet(p.set)); f.style.left = r.left + r.width / 2 + 'px'; f.style.top = r.top + 'px'; document.body.appendChild(f);
      f.animate([{transform:'translate(-50%,-50%) scale(1)', opacity:1}, {transform:`translate(${d.left + d.width / 2 - r.left - r.width / 2 - 20}px,${d.top + d.height / 2 - r.top - 20}px) scale(.35)`, opacity:.7}], {duration:650, easing:'cubic-bezier(.5,-.3,.6,1)'}).onfinish = () => { f.remove(); const t = document.querySelector('[data-shtab="sealed"]'); if (t) t.animate([{transform:'scale(1)'}, {transform:'scale(1.18)'}, {transform:'scale(1)'}], {duration:300}); }; } }
  toast(`Bought: ${p.name}. Open it from “My sealed” at the top.`);
  renderShop();
}

/* ---------- opening a sealed product ---------- */
function stackFor(p){ const s = S(), key = p.set; const jp = p.era === 'Japanese';
  return s.packs[key] = s.packs[key] || {key, set: p.set, code: p.code, n: 0, jp, big: jp && p.packs <= 10}; }
function crack(u){
  const s = S(), i = s.items.findIndex(x => x.u === u); if (i < 0) return; const p = byId(s.items[i].id); if (!p) return;
  const paid = s.items[i].paid ?? p.price; s.items.splice(i, 1);
  let gotTxt;
  // what was paid follows the product: a case's boxes each carry a share of the case price, and a stack of packs knows what its packs cost
  if (p.child && p.childN){ const kid = byId(p.child); for (let k = 0; k < p.childN; k++) s.items.push({u: uid(), id: p.child, at: today(), paid: +(paid / p.childN).toFixed(2)}); gotTxt = `${p.childN} × ${kid.name}`; }
  else { const st = stackFor(p); st.n += p.packs; st.val = +((st.val || 0) + paid).toFixed(2); gotTxt = `${p.packs} pack${p.packs === 1 ? '' : 's'} of ${p.set}`; }
  saveVState(); crackShow(p, gotTxt);
}
function crackShow(p, gotTxt){
  sfx.unlock(); const w = document.createElement('div'); w.className = 'sh-crack'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'Opening ' + p.name);
  const st = S().packs[p.set], n = Math.min(p.child ? p.childN : p.packs, 14);
  w.innerHTML = `<div class="shc-rays"></div><div class="shc-in"><div class="shc-box">${artHtml(p, true)}</div>
    <div class="shc-out">${Array.from({length:n}, (_, i) => `<span class="shc-pk ${p.child ? 'kid' : ''}" style="--i:${i};--n:${n};--h:${hueSet(p.set)}"></span>`).join('')}</div>
    <div class="shc-txt"><b>${esc(gotTxt)}</b><span>${p.child ? 'They’re on your shelf, ready to open.' : 'They’re on your shelf as loose packs.'}</span></div>
    <div class="shc-ctl">${!p.child && st && st.n ? `<button class="btn" data-shrip="${esc(st.key)}" data-n="1">Rip one now</button>${st.n >= 3 ? `<button class="btn" data-shrip="${esc(st.key)}" data-n="3">Rip three</button>` : ''}${st.n >= 2 ? `<button class="btn" data-shall="${esc(st.key)}">Rip all ${st.n}</button>` : ''}` : ''}<button class="btn ghost" data-shcclose>${!p.child && st && st.n ? 'Save them for later' : 'Back to my shelf'}</button></div></div>`;
  document.body.appendChild(w); document.documentElement.style.overflow = 'hidden';
  sfx.rustle(); setTimeout(() => { sfx.tear(); setTimeout(() => { sfx.big(); }, 250); }, RM ? 0 : 500);
  if (!RM) setTimeout(() => { const r = w.querySelector('.shc-box').getBoundingClientRect(); sparks(r.left + r.width / 2, r.top + r.height / 3, 70, true); }, 650);
  w.addEventListener('click', ev => { const b = ev.target.closest('button'); if (!b) return; w.remove(); document.documentElement.style.overflow = '';
    if (b.dataset.shrip) rip(b.dataset.shrip, +b.dataset.n); else if (b.dataset.shall) quick(b.dataset.shall); else { sh.tab = 'sealed'; renderShop(); } });
  const f = w.querySelector('button'); if (f) f.focus();
}

/* ---------- tearing packs on the rip screen ---------- */
function packCost(st){ return st && st.n > 0 ? +((st.val || 0) / st.n).toFixed(2) : 0; }
function takePacks(key, n){ const st = S().packs[key]; if (!st || st.n <= 0) return []; const k = Math.min(n, st.n), out = [], c = packCost(st);
  for (let i = 0; i < k; i++){ const pk = rollPack(st); if (pk.length) out.push(pk); }
  out.cost = +(c * out.length).toFixed(2); st.val = Math.max(0, +((st.val || 0) - out.cost).toFixed(2)); st.n -= out.length; P.vstate.opened = (P.vstate.opened || 0) + out.length; saveVState(); return out; }
function rip(key, n){
  const st = S().packs[key]; if (!st || st.n <= 0) return;
  if (P.op) return;
  const first = takePacks(key, 1); if (!first.length) return; const each = first.cost;
  const packs = [first[0]], tier = st.jp ? 'master' : /^(Mega Evolution|Scarlet)/.test(eraOfSet(st.set)) ? 'aura' : 'spark';
  const title = st.set.replace(/ \((JP|CN)\)$/, '');
  showOpening(first[0], {tier, title, price: each, energy: false, sellRate: 80, keepLabel: 'Add all to my virtual binder', isNew: vbIsNew,
    morePrice: 0, canMore: () => (S().packs[key] || {}).n > 0, moreLabel: st.n >= 2 ? 'Open 3 at once · two more from this stack' : 'Open 2 at once · one more from this stack',
    more(){ const ps = takePacks(key, 2); packs.push(...ps); this.morePrice = ps.cost || 0; return ps.length ? ps : null; },
    settle(sell, total){ const all = packs.flat();
      if (sell){ P.vstate.wallet = +(P.vstate.wallet + total * .8).toFixed(2); P.vstate.sold = +((P.vstate.sold || 0) + total * .8).toFixed(2); }
      else { addToVB(all.filter(e => !e.slab && !e.graded)); P.vstate.won = +((P.vstate.won || 0) + total).toFixed(2); }
      fp.recent.unshift({tier: title + (packs.length > 1 ? ' ×' + packs.length : ''), total, sold: sell, best: all.slice().sort((a, b) => b.v - a.v)[0]}); fp.recent = fp.recent.slice(0, 12);
      saveVState(); },
    canAgain: () => (S().packs[key] || {}).n > 0, againLabel: () => `Next pack (${(S().packs[key] || {}).n} left)`, backLabel: 'Back to my shelf',
    again(){ closeOpening(false, true); rip(key, 1); },
    after(){ sh.tab = 'sealed'; if (P.view.name === 'shop') renderShop(); else renderGame(); }});
  if (n >= 2 && P.op && st.n > 0) addMorePacks();
}
function eraOfSet(set){ const p = STORE && STORE.find(x => x.set === set); return p ? p.era : ''; }

/* ---------- quick open: every pack in a stack at once ---------- */
// v22.3 (the owner, 8 Dec 2026: "Once opened I cannot click a card to make it larger so I can read it"): tap a result to see it big
function qZoom(w, key){
  const [code, num, f, v] = key.split('|'), c = cardOf(code, +num), set = P.SETS[code], u = realArtUrl(code, +num), lo = realArtUrl(code, +num, true);
  const z = document.createElement('div'); z.className = 'shq-zoom'; z.setAttribute('role', 'dialog'); z.setAttribute('aria-label', c.name + ', shown big');
  z.innerHTML = `<div class="shqz-in"><div class="shqz-card">${u ? `<img src="${u}" alt="${esc(c.name)}" onerror="if(this.getAttribute('src')!=='${lo}'){this.src='${lo}'}else{this.remove()}">` : ''}<span class="shq-ph">${esc(c.name)}</span></div>
    <div class="shqz-t"><b>${esc(c.name)}</b><span>${set ? esc(set.name) : ''} · #${esc(num)}</span><em>${money(+v)}</em><button type="button" class="btn">Close</button><small>Tap anywhere or press Esc</small></div></div>`;
  w.appendChild(z); z.querySelector('button').focus({preventScroll:true});
  const esc1 = ev => { if (ev.key === 'Escape' && z.isConnected){ ev.stopPropagation(); z.remove(); document.removeEventListener('keydown', esc1, true); } };
  document.addEventListener('keydown', esc1, true);
}
// picks the column count that gives the biggest cards while every row still fits in the window
function fitQuick(w){
  const g = w.querySelector('.shq-grid'), inner = w.querySelector('.shc-in'); if (!g || !inner) return;
  const n = g.children.length; if (!n) return;
  g.style.gridTemplateColumns = 'repeat(' + Math.min(n, 6) + ', 120px)';
  const cs = getComputedStyle(w), padV = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
  const W = inner.clientWidth, H = w.clientHeight - padV - (inner.offsetHeight - g.offsetHeight) - 12;
  const gs = getComputedStyle(g), gx = parseFloat(gs.columnGap) || 16, gy = parseFloat(gs.rowGap) || 16;
  const cap = innerWidth < 640 ? 40 : 46, ratio = 63 / 88;
  let best = 0, cols = 1;
  for (let c = 1; c <= n; c++){
    const r = Math.ceil(n / c), cw = Math.min((W - gx * (c - 1)) / c, ((H - gy * (r - 1)) / r - cap) * ratio, 320);
    if (cw > best + .5){ best = cw; cols = c; }
  }
  // even rows: 12 cards in 2 rows is 6 + 6, not 10 + 2
  { const r = Math.ceil(n / cols); cols = Math.ceil(n / r); best = Math.min((W - gx * (cols - 1)) / cols, ((H - gy * (r - 1)) / r - cap) * ratio, 320); }
  // too small to read: keep a floor and let the screen scroll a little instead, with only as many columns as the width holds
  const min = innerWidth < 640 ? 96 : 100; if (best < min){ best = min; cols = Math.max(1, Math.min(n, Math.floor((W + gx) / (min + gx)))); cols = Math.ceil(n / Math.ceil(n / cols)); if (innerWidth < 640) best = (W - gx * (cols - 1)) / cols; }
  best = Math.floor(best);
  g.style.gridTemplateColumns = 'repeat(' + cols + ', ' + best + 'px)'; g.style.justifyContent = 'center';
}
function quick(key){
  const st = S().packs[key]; if (!st || st.n <= 0) return;
  const n = st.n, packs = takePacks(key, n), all = packs.flat(), total = all.reduce((t, e) => t + e.v, 0);
  addToVB(all); P.vstate.won = +((P.vstate.won || 0) + total).toFixed(2); saveVState();
  const grp = {}; for (const e of all){ const k = e.code + '|' + e.num + '|' + e.f; (grp[k] = grp[k] || {...e, k: 0}).k++; }
  const top = Object.values(grp).sort((a, b) => b.v - a.v).slice(0, 12), title = st.set.replace(/ \((JP|CN)\)$/, '');
  fp.recent.unshift({tier: title + ' ×' + packs.length + ' (quick)', total, sold: false, best: all.slice().sort((a, b) => b.v - a.v)[0]}); fp.recent = fp.recent.slice(0, 12);
  sfx.unlock(); sfx.big();
  const w = document.createElement('div'); w.className = 'sh-crack sh-quick'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-label', 'Quick open results');
  w.innerHTML = `<div class="shc-rays"></div><div class="shc-in"><h2>${packs.length} packs of ${esc(title)}</h2>
    <p class="shq-tot">${all.length} cards worth <b>${money(total)}</b></p>
    <div class="shq-grid">${top.map(e => { const c = cardOf(e.code, e.num), u = realArtUrl(e.code, e.num, true);
      const hi = realArtUrl(e.code, e.num); return `<figure class="shq-c${e.v >= 20 ? ' hit' : ''}"><button type="button" class="shq-art" data-shqbig="${esc(e.code)}|${e.num}|${esc(e.f)}|${e.v}" aria-label="Show ${esc(c.name)} big"><span class="shq-ph">${esc(c.name)}</span>${u || hi ? `<img src="${u || hi}" data-hi="${hi}" alt="" loading="lazy" decoding="async" onerror="if(this.dataset.hi&&this.getAttribute('src')!==this.dataset.hi){this.src=this.dataset.hi}else{this.remove()}">` : ''}</button><figcaption><b>${esc(c.name)}${e.k > 1 ? ` ×${e.k}` : ''}</b><span>${money(e.v)}${e.k > 1 ? ' each' : ''}</span></figcaption></figure>`; }).join('')}</div>
    <p class="hint">Every card went into your virtual binder. The best ${top.length} are shown.</p>
    <div class="shc-ctl"><a class="btn" href="#vbinder">See my binder</a><button class="btn ghost" data-shcclose>Back to my shelf</button></div></div>`;
  document.body.appendChild(w); document.documentElement.style.overflow = 'hidden';
  // v22.4 (the owner, 8 Dec 2026: "lets fit them all on the screen nicely"): size the cards so the whole grid fits the window
  const fit = () => { if (!w.isConnected){ removeEventListener('resize', fit); return; } fitQuick(w); };
  fit(); addEventListener('resize', fit);
  if (!RM) for (let k = 0; k < 3; k++) setTimeout(() => sparks(innerWidth / 2 + (k - 1) * innerWidth / 4, innerHeight * .3, 50, true), k * 200);
  w.addEventListener('click', ev => { const z = ev.target.closest('[data-shqbig],.shq-zoom'); if (z){ ev.preventDefault(); if (z.classList.contains('shq-zoom')) z.remove(); else qZoom(w, z.dataset.shqbig); return; }
    const b = ev.target.closest('button,a'); if (!b) return; w.remove(); document.documentElement.style.overflow = ''; sh.tab = 'sealed'; if (b.tagName === 'BUTTON') renderShop(); });
}

/* ---------- v20.1: details, with links to the real product ----------
   the owner (6 Dec 2026): "is there a way to have these link to real world products if I choose to see the details?"
   Two kinds of link, both open in a new tab:
   - where the price came from: the page the price chart read (a price guide like PriceCharting, or a store like Hobbiesville),
     with the price and date it gave;
   - stores to buy it at: a search for the product at trusted Canadian stores (no marketplaces such as eBay, TCGplayer or Amazon).
     These are searches, not product pages, and we don't know their prices, so none is shown.
   v20.2: Best Buy Canada taken out (the owner avoids it for its marketplace sellers).
   Search addresses checked 6 Dec 2026: 401 Games and Costco.ca (search page, 200);
   Pokémon Center Canada answered 200 to a plain request but blocked the test browser. Walmart.ca and EB Games couldn't be
   confirmed, so they're left out. */
const SELLER_SRC = /hobbiesville|samurai|maxgaming/i; // stores in the price chart; the other sources are price guides
const STORES = [
  {name: 'Pokémon Center Canada', url: q => 'https://www.pokemoncenter.com/en-ca/search/' + encodeURIComponent(q), when: p => /Pokémon Center/.test(p.where) || (p.era !== 'Japanese' && p.era !== 'Chinese' && /PC ETB/.test(p.type))},
  {name: '401 Games', url: q => 'https://store.401games.ca/pages/search-results?q=' + encodeURIComponent(q), when: () => true},
  {name: 'Costco.ca', url: q => 'https://www.costco.ca/s?keyword=' + encodeURIComponent(q), when: p => /Costco/.test(p.where)}];
// a search works best without the catalog's notes: "(Target Exclusive) [Keldeo]" and the like
const searchName = p => ('Pokemon ' + p.name.replace(/\[[^\]]*\]|\([^)]*\)/g, '').replace(/\s+/g, ' ').trim()).replace(/^Pokemon Pokemon /, 'Pokemon ');
const host = u => { try { return new URL(u).host.replace(/^www\./, ''); } catch { return ''; } };
function details(id){
  const p = byId(id); if (!p) return;
  const w = document.createElement('div'); w.className = 'sh-det-veil'; w.setAttribute('role', 'dialog'); w.setAttribute('aria-modal', 'true'); w.setAttribute('aria-label', p.name);
  const ok = p.packs && P.vstateLoaded && P.vstate.wallet >= p.price, seller = SELLER_SRC.test(p.src || '');
  const ext = (href, label, sub, right) => `<a class="shd-link" href="${esc(href)}" target="_blank" rel="noopener noreferrer"><span><b>${esc(label)}</b><small>${esc(sub)}</small></span>${right ? `<span class="shd-lp">${right}</span>` : ''}<span class="shd-go" aria-hidden="true">↗</span></a>`;
  const stores = STORES.filter(st => st.when(p)), own = P.vstateLoaded ? ownedOf(p.id) : [];
  w.innerHTML = `<div class="sh-det tile" style="--h:${hueSet(p.set)}">
    <button class="shd-x" data-shdx aria-label="Close">✕</button>
    <div class="shd-top"><div class="sh-stage shd-stage"><div class="sh-glow"></div>${artHtml(p, true)}</div>
      <div class="shd-head"><div class="sh-set">${esc(p.set)}</div><h2>${esc(p.name)}</h2>
        <div class="sh-meta">${esc(short(p))}${p.packs ? ` · ${p.packs} pack${p.packs === 1 ? '' : 's'}` : ''}${p.child ? ` · opens into ${p.childN} boxes` : ''}</div>
        <dl class="shd-prices"><div><dt>Pika Mart</dt><dd class="g">${money(p.price)}</dd></div>${p.msrp ? `<div><dt>MSRP</dt><dd>${money(p.msrp)}</dd></div>` : ''}<div><dt>Market</dt><dd>${money(p.market)}</dd></div>${perPack(p) && p.packs > 1 ? `<div><dt>A pack</dt><dd>${money(perPack(p))}</dd></div>` : ''}</dl>
        ${p.packs ? (ok ? `<button class="btn sh-buy" data-shdbuy="${esc(p.id)}">Buy with game money · ${money(p.price)}</button>` : `<button class="btn sh-buy" disabled>${P.vstateLoaded ? 'Need ' + m0(p.price - P.vstate.wallet) + ' more' : 'Loading…'}</button>`) : '<button class="btn sh-buy" disabled>Coming soon</button>'}</div></div>
    ${own.length ? `<div class="shd-own"><span>📦 You have <b>${own.length}</b> of these sealed on your shelf.</span><button class="btn" data-shdopen="${esc(own[0].u)}">${p.child ? 'Crack one open now' : 'Open one now'}</button></div>` : ''}
    ${p.packs ? `<h3>How often each rarity turns up</h3>${oddsHtml(stLike(p.child ? byId(p.child) || p : p))}` : ''}
    <h3>Where the price came from</h3>
    ${p.link ? ext(p.link, p.src || host(p.link), `${seller ? 'Store' : 'Price guide'} · ${p.kind || 'price'} · read ${p.date || ''}`, money(p.market)) : '<p class="hint">No source page in the price chart.</p>'}
    <h3>Buy the real thing</h3>
    <div class="shd-stores">${stores.map(st => ext(st.url(searchName(p)), st.name, 'Search their store for this product', '')).join('')}</div>
    <p class="hint">Real stores, real money: these open the store’s own site in a new tab. Store links are searches, so check that it’s the same product. Their prices aren’t checked here. The chart says to look at: ${esc(p.where || '—')}.</p>
  </div>`;
  document.body.appendChild(w); document.documentElement.style.overflow = 'hidden';
  const close = () => { w.remove(); document.documentElement.style.overflow = ''; document.removeEventListener('keydown', key, true); };
  const key = e => { if (e.key === 'Escape'){ e.stopPropagation(); close(); } };
  document.addEventListener('keydown', key, true);
  w.addEventListener('click', e => { if (e.target === w || e.target.closest('[data-shdx]')){ close(); return; }
    const o = e.target.closest('[data-shdopen]'); if (o){ close(); sh.tab = 'sealed'; renderShop(); crack(o.dataset.shdopen); return; }
    const b = e.target.closest('[data-shdbuy]'); if (b){ close(); const card = document.querySelector(`[data-shbuy="${CSS.escape(b.dataset.shdbuy)}"]`); buy(b.dataset.shdbuy, card || b); } });
  w.querySelector('.shd-x').focus();
}

/* ---------- drawing ---------- */
/* v20.8: real product photos (the owner, 6 Dec 2026: "make everything look as a legit as you can"). Official catalogue photos from
   TCGplayer, stored with the private site in public/shop-img/ (not in this repo; the demo draws stand-ins); public/shop-img/sources.json records
   where each came from. A product with no photo keeps the drawn box. */
let PHOTOS = {};
function artHtml(p, big){
  const ph = p.id && PHOTOS[p.id];
  if (ph) return `<div class="sh-art sh-photo${big ? ' big' : ''}" aria-hidden="true"><img src="/shop-img/${esc(ph.file)}" alt="" loading="lazy" decoding="async"></div>`;
  const shape = SHAPE(p.type), name = p.set.replace(/ \((JP|CN)\)$/, ''), lang = p.era === 'Japanese' ? 'JP' : p.era === 'Chinese' ? 'CN' : '';
  const word = {pack:'BOOSTER', blister:'BLISTER', bundle:'BUNDLE', etb:'ELITE TRAINER', box:'BOOSTER BOX', coll:'COLLECTION', case:'SEALED CASE'}[shape];
  return `<div class="sh-art s-${shape}${big ? ' big' : ''}" style="--h:${hueSet(p.set)}" aria-hidden="true">
    <div class="sha-face"><div class="sha-ball">${PK_BALL}</div><span class="sha-brand">PIKA PIKA</span><span class="sha-set">${esc(name)}</span><span class="sha-word">${word}</span>${lang ? `<span class="sha-lang">${lang}</span>` : ''}${p.packs ? `<span class="sha-n">${p.packs} PACK${p.packs === 1 ? '' : 'S'}</span>` : ''}<i class="sha-foil"></i></div>
    ${shape === 'etb' || shape === 'box' || shape === 'case' ? '<div class="sha-lid"></div>' : ''}</div>`;
}
function cardHtml(p){
  const pp = perPack(p), ok = P.vstateLoaded && P.vstate.wallet >= p.price, armed = sh.arm === p.id;
  const disc = p.msrp && p.price > p.msrp * 1.02 ? `<s>${m0(p.msrp)} MSRP</s>` : p.msrp ? `<span class="sh-deal">at MSRP</span>` : '';
  const hot = p.msrp && p.market / p.msrp >= 3 ? '<span class="sh-badge hot">🔥 HOT</span>' : p.price >= 2000 ? '<span class="sh-badge grail">✦ GRAIL</span>' : '';
  return `<article class="sh-card k-${kindOf(p)}" style="--h:${hueSet(p.set)}">
    <button type="button" class="sh-stage" data-shinfo="${esc(p.id)}" aria-label="Details and real stores for ${esc(p.name)}"><div class="sh-glow"></div>${artHtml(p)}${hot}<span class="sh-more">Details ↗</span></button>
    <div class="sh-info"><div class="sh-set">${esc(p.set)}</div><h3><button type="button" class="sh-title" data-shinfo="${esc(p.id)}">${esc(p.name)}</button></h3>
      <div class="sh-meta">${esc(short(p))}${p.packs ? ` · ${p.packs} pack${p.packs === 1 ? '' : 's'}` : ''}${pp && p.packs > 1 ? ` · ${money(pp)} a pack` : ''}${p.child ? ` · opens into ${p.childN} boxes` : ''}</div>
      <div class="sh-buyrow"><span class="sh-price">${money(p.price)} ${disc}</span>
      ${!p.packs ? '<button class="btn sh-buy" disabled title="The price chart doesn’t say how many packs are in it yet">Coming soon</button>'
        : !P.vstateLoaded ? '<button class="btn sh-buy" disabled>Loading…</button>'
        : ok ? `<button class="btn sh-buy${armed ? ' armed' : ''}" data-shbuy="${esc(p.id)}" aria-label="Buy ${esc(p.name)} for ${money(p.price)}">${armed ? 'Tap again to buy' : 'Buy'}</button>`
        : `<button class="btn sh-buy" disabled>Need ${m0(p.price - P.vstate.wallet)}</button>`}</div>
      ${P.vstateLoaded && ownedOf(p.id).length ? `<button type="button" class="sh-ownbtn" data-shopen="${esc(ownedOf(p.id)[0].u)}">📦 You have ${ownedOf(p.id).length} sealed · open one</button>` : ''}
      <div class="sh-src">${p.code ? `Packs pull from ${esc(P.SETS[p.code].name)}` : 'Packs pull from every set'}</div></div></article>`;
}
function filtered(){
  const q = sh.q.trim().toLowerCase();
  let L = STORE.filter(p => (!sh.era || p.era === sh.era) && (!sh.kind || kindOf(p) === sh.kind) && (!sh.price || (p => { const [lo, hi] = sh.price.split('-').map(Number); return p.price >= lo && p.price < hi; })(p)) && (!q || (p.name + ' ' + p.set + ' ' + p.type).toLowerCase().includes(q)));
  if (sh.sort === 'lo') L = L.slice().sort((a, b) => a.price - b.price);
  else if (sh.sort === 'hi') L = L.slice().sort((a, b) => b.price - a.price);
  else if (sh.sort === 'pp') L = L.filter(p => p.packs).sort((a, b) => perPack(a) - perPack(b));
  return L;
}
/* ---------- v20.7: browse by series and set ----------
   the owner, 6 Dec 2026: "When I go to the shop is is every production one place. No sub levels or grouping or just any kind of
   organization. How would you fix it so I can see sets and subsets". The Shop tab now opens on series (Mega Evolution, Scarlet &
   Violet, Sword & Shield, Sun & Moon, XY and earlier, Japanese, Chinese), each with its sets newest first: main sets, then special
   sets (sets sold without booster boxes, like 151 or Prismatic Evolutions). A set opens its products grouped by kind. Search, or
   "All products", gives the old flat list with era, kind and price filters. */
const SERIES = [['me', 'Mega Evolution'], ['sv', 'Scarlet & Violet'], ['swsh', 'Sword & Shield'], ['sm', 'Sun & Moon'], ['xy', 'XY and earlier'], ['old', 'Other older sets'], ['jp', 'Japanese'], ['cn', 'Chinese']];
const PRICES = [['', 'Any price'], ['0-25', 'Under $25'], ['25-100', '$25–100'], ['100-500', '$100–500'], ['500-1e9', '$500+']];
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/^scarlet & violet (?=151$)/, '').replace(/[^a-z0-9]+/g, ' ').trim();
// sets the release table has no date for: their series by name
const NAME_SERIES = {'black bolt':'sv', 'shrouded fable':'sv', 'brilliant stars':'swsh', 'celebrations':'swsh', "champion s path":'swsh', 'crown zenith':'swsh', 'darkness ablaze':'swsh', 'shining fates':'swsh', 'silver tempest':'swsh',
  'cosmic eclipse':'sm', 'forbidden light':'sm', 'guardians rising':'sm', 'sun moon':'sm', 'ancient origins':'xy', 'breakpoint':'xy', 'breakthrough':'xy', 'generations':'xy', 'plasma blast':'xy', 'plasma storm':'xy', 'roaring skies':'xy', 'steam siege':'xy'};
// special sets: subsets sold without a regular booster box
const SPECIAL = new Set(['151', 'paldean fates', 'prismatic evolutions', 'shrouded fable', 'black bolt', 'white flare', 'ascended heroes', '30th celebration', 'crown zenith', 'celebrations', 'shining fates',
  'champion s path', 'pokemon go', 'hidden fates', 'dragon majesty', 'shining legends', 'generations']);
const relOf = code => (code && RAR && RAR[code] && RAR[code].released) || '';
function seriesOf(p){
  if (p.era === 'Japanese') return 'jp'; if (p.era === 'Chinese') return 'cn';
  const d = relOf(p.code).replace(/\//g, '-');
  if (p.era === 'Mega Evolution') return 'me';
  if (!d && NAME_SERIES[norm(p.set)]) return NAME_SERIES[norm(p.set)];
  if (p.era === 'Scarlet & Violet' || d >= '2023-03-31') return 'sv';
  return !d ? 'old' : d >= '2020-02-07' ? 'swsh' : d >= '2017-02-03' ? 'sm' : 'xy';
}
let SETIDX = null;
function setIndex(){
  if (SETIDX) return SETIDX;
  const m = new Map();
  STORE.forEach((p, i) => { const key = (p.era === 'Chinese' ? 'cn:' : p.era === 'Japanese' ? 'jp:' : '') + (p.code || norm(p.set.replace(/ \((JP|CN)\)$/, '')));
    let s = m.get(key); if (!s){ s = {key, names: [], series: seriesOf(p), rel: relOf(p.code), first: i, items: []}; m.set(key, s); }
    s.items.push(p); s.names.push(p.set); });
  for (const s of m.values()){
    s.name = s.names.slice().sort((a, b) => a.length - b.length)[0];
    s.special = !['jp', 'cn'].includes(s.series) && s.names.some(n => SPECIAL.has(norm(n)));
    s.from = Math.min(...s.items.map(p => p.price));
    s.face = ['Booster box', 'ETB', 'UPC', 'Booster bundle'].map(t => s.items.find(p => p.type === t)).find(Boolean) || s.items.find(p => /box/i.test(p.type)) || s.items[0];
  }
  // newest first: the release date when the site knows it, else the price chart's own order (it lists newer sets first)
  const order = [...m.values()].sort((a, b) => (b.rel || '').localeCompare(a.rel || '') || a.first - b.first);
  return SETIDX = {order, byKey: m};
}
const ownedIn = s => P.vstateLoaded ? s.items.reduce((n, p) => n + ownedOf(p.id).length, 0) : 0;
function setTile(s){
  const own = ownedIn(s);
  return `<button type="button" class="sh-settile" data-shset="${esc(s.key)}" style="--h:${hueSet(s.names[0])}"><span class="sst-art">${artHtml(s.face)}</span>
    <span class="sst-txt"><b>${esc(s.name.replace(/ \((JP|CN)\)$/, ''))}</b><small>${s.items.length} product${s.items.length === 1 ? '' : 's'} · from ${m0(s.from)}${s.rel ? ' · ' + s.rel.slice(0, 4) : ''}</small>${own ? `<span class="sst-own">📦 ${own} on your shelf</span>` : ''}</span><span class="sst-go" aria-hidden="true">›</span></button>`;
}
function browseHtml(){
  const {order} = setIndex();
  return SERIES.map(([id, label]) => { const sets = order.filter(s => s.series === id); if (!sets.length) return '';
    const main = sets.filter(s => !s.special), spec = sets.filter(s => s.special);
    return `<section class="sh-series"><h2 class="sh-h2">${esc(label)} <small>${sets.length} set${sets.length === 1 ? '' : 's'}</small></h2>
      ${main.length ? `${spec.length ? '<h3 class="sh-sub">Main sets</h3>' : ''}<div class="sh-sets">${main.map(setTile).join('')}</div>` : ''}
      ${spec.length ? `<h3 class="sh-sub">Special sets <small>like 151: smaller sets with no regular booster box</small></h3><div class="sh-sets">${spec.map(setTile).join('')}</div>` : ''}</section>`; }).join('');
}
// v22.3 (the owner, 8 Dec 2026: "can't this be enlarged and centred or show the breakdown of the box to the packet?"): a set with one
// product shows it big, centred, beside what's inside. Only what the price chart knows: no guesses about sleeves or dice.
function soloHtml(p){
  const n = p.child ? p.childN : p.packs, pp = perPack(p), code = p.code && P.SETS[p.code];
  const fan = n ? `<div class="sh-fan" style="--n:${Math.min(n, 18)};--h:${hueSet(p.set)}" aria-hidden="true">${Array.from({length: Math.min(n, 18)}, (_, i) => `<span class="${p.child ? 'kid' : ''}" style="--i:${i}"></span>`).join('')}</div>` : '';
  return `<div class="sh-solo">${cardHtml(p)}<div class="sh-inside tile"><h3>What’s inside</h3>${fan}
    <ul>${p.child ? `<li><b>${p.childN} sealed boxes</b> · ${p.packs} packs in all</li>` : n ? `<li><b>${n} booster pack${n === 1 ? '' : 's'}</b> of ${esc(p.set.replace(/ ((JP|CN))$/, ''))}</li>` : '<li>The price chart doesn’t say how many packs are in it yet</li>'}
      ${pp ? `<li><b>${money(pp)}</b> a pack at this price</li>` : ''}
      ${p.msrp ? `<li>MSRP <b>${money(p.msrp)}</b>${pp ? ` (${money(p.msrp / p.packs)} a pack)` : ''}</li>` : ''}
      <li>${code ? 'Packs pull from <b>' + esc(code.name) + '</b> at real-world rarity odds' : 'This site doesn’t have this set’s cards yet, so its packs pull from every set'}</li>
      ${p.where ? `<li>Sold at ${esc(p.where)}</li>` : ''}</ul>
    <button type="button" class="btn ghost" data-shinfo="${esc(p.id)}">Details and real stores</button></div></div>`;
}
function setPageHtml(){
  const s = setIndex().byKey.get(sh.set); if (!s){ sh.set = ''; return browseHtml(); }
  const series = (SERIES.find(x => x[0] === s.series) || [, ''])[1], code = s.items[0].code;
  const groups = KINDS.filter(([v]) => v).map(([v, l]) => [l, s.items.filter(p => kindOf(p) === v).sort((a, b) => a.price - b.price)]).filter(g => g[1].length);
  return `<div class="sh-sethead tile" style="--h:${hueSet(s.names[0])}"><button type="button" class="btn ghost sh-back" data-shset="">‹ All sets</button>
      <div class="ssh-art">${artHtml(s.face, true)}</div>
      <div class="ssh-txt"><span class="sh-set">${esc(series)}${s.special ? ' · special set' : ''}</span><h2>${esc(s.name.replace(/ \((JP|CN)\)$/, ''))}</h2>
        <small>${s.items.length} product${s.items.length === 1 ? '' : 's'} · from ${money(s.from)}${s.rel ? ' · released ' + esc(s.rel.replace(/\//g, '-')) : ''}</small>
        <small>${code && P.SETS[code] ? 'Packs pull from ' + esc(P.SETS[code].name) + ' at real-world rarity odds' : 'This site doesn’t have this set’s cards, so packs pull from every set'}</small></div></div>
    ${s.items.length === 1 ? '' : `<div class="sh-chips sh-jump" role="group" aria-label="Jump to">${groups.map(([l, L], i) => `<button type="button" data-shjump="${i}">${esc(l)} <small>${L.length}</small></button>`).join('')}</div>`}
    ${s.items.length === 1 ? soloHtml(s.items[0]) : groups.map(([l, L], i) => `<h3 class="sh-h2 sh-grp" id="shgrp${i}">${esc(l)} <small>${L.length}</small></h3><div class="sh-grid">${L.map(cardHtml).join('')}</div>`).join('')}`;
}
function shopHtml(){
  const browse = !sh.q.trim() && sh.mode !== 'all', L = browse ? [] : filtered(), feat = browse && !sh.set;
  const hero = feat ? ['S186', 'S138', 'S095'].map(byId).filter(Boolean) : [];
  const n = P.vstateLoaded ? sealedCount() : 0;
  return `${n ? `<button type="button" class="sh-waiting" data-shtab="sealed"><span class="shw-ic" aria-hidden="true">📦</span><span class="shw-t"><b>You have ${n} sealed thing${n === 1 ? '' : 's'} to open</b><small>Your purchases wait on the My sealed shelf until you open them</small></span><span class="shw-go">Open my purchases ›</span></button>` : ''}${hero.length ? `<div class="sh-hero">${hero.map((p, i) => `<div class="sh-hcard tile" style="--h:${hueSet(p.set)}"><div class="shh-rays"></div>${artHtml(p, true)}
      <div class="shh-txt"><span class="shh-tag">${['Grail of the week', 'Fan favourite', 'Fresh this season'][i]}</span><b>${esc(p.name)}</b><span>${p.packs} packs · ${money(p.price)}</span>
      ${P.vstateLoaded && P.vstate.wallet >= p.price ? `<button class="btn sh-buy${sh.arm === p.id ? ' armed' : ''}" data-shbuy="${esc(p.id)}">${sh.arm === p.id ? 'Tap again to buy' : 'Buy it'}</button>` : ''}</div></div>`).join('')}</div>` : ''}
    <div class="sh-filters">
      <input type="search" class="sh-q" placeholder="Search: Charizard, 151, booster box…" value="${esc(sh.q)}" aria-label="Search the shop" data-shq>
      <div class="seg sh-mode" role="group" aria-label="Browse"><button type="button" data-shmode="sets" aria-pressed="${browse}">By set</button><button type="button" data-shmode="all" aria-pressed="${!browse}">All products</button></div>
      ${browse ? '' : `
      <select data-shsort aria-label="Order"><option value="feat"${sh.sort === 'feat' ? ' selected' : ''}>Newest sets first</option><option value="lo"${sh.sort === 'lo' ? ' selected' : ''}>Price: low to high</option><option value="hi"${sh.sort === 'hi' ? ' selected' : ''}>Price: high to low</option><option value="pp"${sh.sort === 'pp' ? ' selected' : ''}>Cheapest per pack</option></select>
      <div class="sh-chips" role="group" aria-label="Era">${ERAS.map(([v, l]) => `<button type="button" data-shera="${esc(v)}" aria-pressed="${sh.era === v}">${l}</button>`).join('')}</div>
      <div class="sh-chips" role="group" aria-label="Kind">${KINDS.map(([v, l]) => `<button type="button" data-shkind="${v}" aria-pressed="${sh.kind === v}">${l}</button>`).join('')}</div>
      <div class="sh-chips" role="group" aria-label="Price">${PRICES.map(([v, l]) => `<button type="button" data-shprice="${v}" aria-pressed="${sh.price === v}">${l}</button>`).join('')}</div>`}
    </div>
    ${browse ? (sh.set ? setPageHtml() : browseHtml()) : `<p class="hint sh-count">${L.length} product${L.length === 1 ? '' : 's'}${L.length > sh.show ? `, showing ${sh.show}` : ''}</p>
    ${L.length ? `<div class="sh-grid">${L.slice(0, sh.show).map(cardHtml).join('')}</div>` : '<p class="empty">Nothing matches. Try another search or “Everything”.</p>'}
    ${L.length > sh.show ? '<p style="text-align:center"><button class="btn ghost" data-shmore>Show more</button></p>' : ''}`}
    <p class="hint">Prices are the store prices from the price chart of 4–5 December 2026 (market prices from PriceCharting, eBay and price guides, in US dollars), paid with game money. Packs pull from the product’s own set when this site has it, otherwise from every set. Pull odds follow real-world estimates for each rarity (illustration rares, special illustration rares, gold and so on); tap “How often?” on your shelf to see them.</p>`;
}
function sealedHtml(){
  const s = S(), sts = stacks();
  const groups = {}; for (const it of s.items){ const p = byId(it.id); if (!p) continue; (groups[it.id] = groups[it.id] || {p, us: []}).us.push(it.u); }
  const G = Object.values(groups).sort((a, b) => b.p.price - a.p.price);
  if (!G.length && !sts.length) return `<div class="sh-empty tile"><div class="she-art">${artHtml({set:'Empty shelf', type:'Booster box', era:'', packs:0}, true)}</div><p>Your shelf is empty. Buy something in the shop and it waits here, sealed, until you open it.</p><button class="btn" data-shtab="shop">Go shopping</button></div>`;
  const worth = G.reduce((t, g) => t + g.p.market * g.us.length, 0);
  return `${G.length ? `<h2 class="sh-h2">Sealed <small>${s.items.length} item${s.items.length === 1 ? '' : 's'} · market ${money(worth)}</small></h2>
    <div class="sh-grid sh-shelf">${G.map(g => `<article class="sh-card sealed" style="--h:${hueSet(g.p.set)}"><div class="sh-stage"><div class="sh-glow"></div>${artHtml(g.p)}${g.us.length > 1 ? `<span class="sh-qty">×${g.us.length}</span>` : ''}</div>
      <div class="sh-info"><div class="sh-set">${esc(g.p.set)}</div><h3>${esc(g.p.name)}</h3><div class="sh-meta">${g.p.child ? `Opens into ${g.p.childN} sealed boxes` : `${g.p.packs} pack${g.p.packs === 1 ? '' : 's'} inside`}</div>
      <div class="sh-buyrow"><span class="sh-price">${money(g.p.market)} <small>market</small></span><button class="btn sh-open" data-shopen="${esc(g.us[0])}">${g.p.child ? 'Crack the case' : 'Open it'}</button></div></div></article>`).join('')}</div>` : ''}
    ${sts.length ? `<h2 class="sh-h2">Loose packs <small>${sts.reduce((n, st) => n + st.n, 0)} to rip</small></h2>
    <div class="sh-stacks">${sts.map(st => `<div class="sh-stack tile" style="--h:${hueSet(st.set)}"><div class="shs-pile">${Array.from({length: Math.min(st.n, 5)}, (_, i) => `<span style="--i:${i}"></span>`).join('')}<b>×${st.n}</b></div>
      <div class="shs-txt"><b>${esc(st.set)}</b><small>${st.code ? 'pulls from ' + esc(P.SETS[st.code].name) : 'pulls from every set'} · ${cardsAPack(st)} cards a pack</small>
      <div class="shs-btns"><button class="btn" data-shrip="${esc(st.key)}" data-n="1">Rip one</button>${st.n >= 2 ? `<button class="btn" data-shrip="${esc(st.key)}" data-n="3">Rip ${Math.min(3, st.n)}</button>` : ''}<button class="btn ghost" data-shodds="${esc(st.key)}">How often?</button>${st.n >= 4 ? `<button class="btn ghost" data-shquick="${esc(st.key)}">Quick open all ${st.n}</button>` : ''}</div></div></div>`).join('')}</div>` : ''}`;
}
function renderShop(){
  const main = document.querySelector('#main'); if (!main) return;
  if (!STORE){ main.innerHTML = `<h1>Shop</h1><p class="empty">${storeErr ? 'Couldn’t load the shop. Reload the page to try again.' : 'Loading the shop…'}</p>`; loadStore(); return; }
  const n = P.vstateLoaded ? sealedCount() : 0, y = scrollY, focus = document.activeElement && document.activeElement.matches('[data-shq]');
  main.innerHTML = `<div class="sh">
    <div class="sh-head"><h1><span class="sh-logo" aria-hidden="true">${PK_BALL}</span>Pika Mart</h1>
      <div class="seg sh-tabs" role="group" aria-label="Shop or shelf"><button data-shtab="shop" aria-pressed="${sh.tab === 'shop'}">Shop</button><button data-shtab="sealed" aria-pressed="${sh.tab === 'sealed'}">My sealed${n ? ` <span class="sh-n">${n}</span>` : ''}</button></div></div>
    <div class="pg-bar tile sh-bar"><div class="pg-money"><span class="lbl">Game money</span><b>${P.vstateLoaded ? money(P.vstate.wallet) : '…'}</b><small>${(S().bought || 0).toLocaleString()} bought in the shop · ${(P.vstate.opened || 0).toLocaleString()} packs opened</small></div>
      <a class="pg-vb" href="#game"><span class="vbj-ic" aria-hidden="true">🎴</span><span><b>Pack game</b><small>Pika Pika packs and the daily prize</small></span><span class="vbj-go" aria-hidden="true">›</span></a>
      <a class="pg-vb" href="#vbinder"><span class="vbj-ic" aria-hidden="true">📒</span><span><b>Virtual binder</b><small>where your pulls go</small></span><span class="vbj-go" aria-hidden="true">›</span></a></div>
    ${sh.msg ? `<div class="note">${esc(sh.msg)}</div>` : ''}
    ${sh.tab === 'sealed' ? sealedHtml() : shopHtml()}</div>`;
  if (focus){ const i = main.querySelector('[data-shq]'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  window.scrollTo(0, y);
}
function loadStore(){
  if (loadStore.p) return;
  // v20.3: the rarity list (public/setinfo.json) comes in with the products, so no pack is rolled before rarities are known
  const rar = fetch('/setinfo.json', {credentials:'same-origin'}).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  const pho = fetch('/shop-img/sources.json', {credentials:'same-origin'}).then(r => r.ok ? r.json() : {}).catch(() => ({}));
  loadStore.p = Promise.all([fetch('/store.json', {credentials:'same-origin'}).then(r => r.ok ? r.json() : Promise.reject(r.status)), rar, pho])
    .then(([j, si, ph]) => { RAR = (si && si.sets) || {}; PHOTOS = (ph && ph.photos) || {}; STORE = j.products; if (P.view.name === 'shop') renderShop(); })
    .catch(() => { storeErr = true; loadStore.p = null; if (P.view.name === 'shop') renderShop(); });
}

/* ---------- taps ---------- */
document.addEventListener('click', e => {
  if (P.view.name !== 'shop' || P.op) return;
  const t = e.target.closest('[data-shinfo],[data-shbuy],[data-shtab],[data-shera],[data-shkind],[data-shmore],[data-shopen],[data-shrip],[data-shquick],[data-shodds],[data-shset],[data-shmode],[data-shprice],[data-shjump]'); if (!t || !t.closest('#main')) return;
  if (t.dataset.shinfo) details(t.dataset.shinfo);
  else if (t.dataset.shbuy) buy(t.dataset.shbuy, t);
  else if (t.dataset.shtab){ sh.tab = t.dataset.shtab; sh.msg = ''; renderShop(); window.scrollTo(0, 0); }
  else if (t.dataset.shera != null){ sh.era = t.dataset.shera; sh.show = 48; renderShop(); }
  else if (t.dataset.shkind != null){ sh.kind = t.dataset.shkind; sh.show = 48; renderShop(); }
  else if (t.dataset.shmore != null){ sh.show += 48; renderShop(); }
  else if (t.dataset.shopen) crack(t.dataset.shopen);
  else if (t.dataset.shrip) rip(t.dataset.shrip, +t.dataset.n);
  else if (t.dataset.shquick) quick(t.dataset.shquick);
  else if (t.dataset.shodds) oddsSheet(t.dataset.shodds);
  else if (t.dataset.shset != null){ sh.set = t.dataset.shset; sh.tab = 'shop'; renderShop(); const h = document.querySelector(sh.set ? '.sh-sethead' : '.sh-filters'); if (h) h.scrollIntoView({block:'start'}); }
  else if (t.dataset.shmode){ sh.mode = t.dataset.shmode; if (sh.mode === 'sets') sh.q = ''; sh.show = 48; renderShop(); }
  else if (t.dataset.shprice != null){ sh.price = t.dataset.shprice; sh.show = 48; renderShop(); }
  else if (t.dataset.shjump != null){ const g = document.getElementById('shgrp' + t.dataset.shjump); if (g) g.scrollIntoView({block:'start', behavior: RM ? 'auto' : 'smooth'}); }
});
let qT = 0;
document.addEventListener('input', e => { if (!e.target.matches || !e.target.matches('[data-shq]')) return; sh.q = e.target.value; clearTimeout(qT); qT = setTimeout(() => { sh.show = 48; renderShop(); }, 200); });
document.addEventListener('change', e => { if (!e.target.matches || !e.target.matches('[data-shsort]')) return; sh.sort = e.target.value; sh.show = 48; renderShop(); });

/* ---------- looks: Sky glass, with a night stage behind each product ---------- */
const css = document.createElement('style'); css.textContent = `
.sh-head{display:flex;align-items:center;flex-wrap:wrap;gap:8px 18px;margin:2px 0 12px}.sh-head h1{margin:0;display:flex;align-items:center;gap:10px}
.sh-logo{display:inline-flex;width:34px;height:34px;color:#e8235c;animation:shspin 9s linear infinite}.sh-logo svg{width:100%;height:100%}
@keyframes shspin{to{transform:rotate(360deg)}}
@keyframes shspinc{from{transform:translate(-50%,-50%) rotate(0)}to{transform:translate(-50%,-50%) rotate(360deg)}}
.sh-tabs{margin:0}.sh-n{display:inline-block;min-width:20px;padding:0 6px;border-radius:999px;background:#e8235c;color:#fff;font-size:12px;font-weight:800;line-height:20px}
.sh-bar .pg-vb:first-of-type{margin-left:auto}
.sh-waiting{display:flex;align-items:center;gap:14px;width:100%;margin:0 0 16px;padding:14px 18px;border-radius:22px;text-align:left;font:inherit;cursor:pointer;color:#fff;
  background:linear-gradient(100deg,#e8235c,#ff8a3d 55%,#ffcf4a);border:0;box-shadow:0 10px 28px -10px rgba(232,35,92,.7);animation:shwbob 2.6s ease-in-out infinite}
.sh-waiting:hover{filter:brightness(1.06)}.sh-waiting:focus-visible{outline:3px solid var(--ink);outline-offset:3px}
.shw-ic{font-size:30px;flex:none}.shw-t{display:flex;flex-direction:column;gap:2px;min-width:0}.sh-waiting .shw-t b{font-size:17px;line-height:1.2;color:#fff}.shw-t small{opacity:.92;font-size:13px}
.shw-go{margin-left:auto;flex:none;padding:9px 16px;border-radius:999px;background:#fff;color:#c4184c;font-weight:800;font-size:14px}
@keyframes shwbob{50%{transform:translateY(-2px)}}
@media (max-width:560px){.sh-waiting{flex-wrap:wrap}.shw-go{margin-left:0;width:100%;text-align:center}}
@media (prefers-reduced-motion:reduce){.sh-waiting{animation:none}}
.sh-ownbtn{display:block;width:100%;margin:8px 0 0;padding:8px 10px;border-radius:12px;border:1px dashed #e8235c;background:rgba(232,35,92,.08);color:#c4184c;font:inherit;font-size:13.5px;font-weight:800;cursor:pointer;text-align:center}
.sh-ownbtn:hover{background:rgba(232,35,92,.16)}
.shd-own{display:flex;align-items:center;flex-wrap:wrap;gap:10px;margin:14px 0 0;padding:12px 14px;border-radius:14px;background:rgba(232,35,92,.1);border:1px solid rgba(232,35,92,.35)}
.shd-own span{flex:1 1 200px}
.sh-odds{list-style:none;margin:6px 0 4px;padding:0;display:grid;gap:4px}
.sh-odds li{display:flex;justify-content:space-between;gap:12px;padding:7px 12px;border-radius:10px;background:var(--field);font-size:14px}
.sh-odds li b{white-space:nowrap}.sh-odds li.dim{opacity:.7}.sh-odds li.dim b{white-space:normal;text-align:right;font-weight:600}
.sh-det .sh-odds li span,.sh-det .sh-odds li b{display:inline;font:inherit;font-size:14px;line-height:1.3;color:var(--ink);letter-spacing:0;text-transform:none;opacity:1}.sh-det .sh-odds li b{font-weight:800;text-align:right}
.sh-det .shd-own span,.sh-det .shd-own b{display:inline;font:inherit;font-size:14.5px;color:var(--ink);opacity:1}.sh-det .shd-own b{font-weight:800}
.sh-oddsheet h2 small{display:block;font-size:14px;opacity:.75;font-weight:600}
.sh-hero{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin:0 0 18px}
.sh .sh-hcard,.sh-hcard{position:relative;overflow:hidden;display:flex;align-items:center;gap:16px;padding:18px!important;min-height:210px;isolation:isolate;
  background:radial-gradient(120% 140% at 20% 30%,hsl(var(--h) 70% 45%),hsl(calc(var(--h) + 50) 60% 14%) 70%)!important;color:#fff;border-color:rgba(255,255,255,.25)!important}
.shh-rays{position:absolute;left:28%;top:50%;width:260%;aspect-ratio:1;transform:translate(-50%,-50%);z-index:-1;opacity:.5;
  background:repeating-conic-gradient(from 0deg,rgba(255,255,255,.35) 0 4deg,transparent 4deg 12deg);animation:shspinc 40s linear infinite}
.sh-hcard .sh-art.big{flex:none;width:96px}.sh-hcard .sh-art.big.s-box,.sh-hcard .sh-art.big.s-coll,.sh-hcard .sh-art.big.s-case{width:124px}.sh-hcard .sh-art.big.s-pack{width:70px}
.shh-txt{display:flex;flex-direction:column;gap:6px;min-width:0}.sh-hcard .shh-txt b{color:#fff!important;text-shadow:0 2px 0 rgba(0,0,0,.3)}.shh-txt b{font-family:var(--f-display);font-size:19px;line-height:1.15;overflow-wrap:anywhere}.shh-txt span{opacity:.9;font-size:14px}
.shh-tag{align-self:flex-start;padding:3px 10px;border-radius:999px;background:linear-gradient(90deg,#ffd76a,#ff7ac8);color:#2b1530!important;font-weight:800;font-size:11px!important;letter-spacing:.08em;text-transform:uppercase;opacity:1!important}
.sh-hcard .sh-buy{align-self:flex-start;margin-top:4px}
.sh-filters{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 6px}
.sh-q{flex:1 1 260px;min-width:0;padding:11px 14px;border-radius:14px;border:1px solid var(--gline);font:inherit}
.sh-filters select{padding:10px 12px;border-radius:14px;font:inherit}
.sh-chips{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;flex:1 1 100%;padding:2px 0}.sh-chips::-webkit-scrollbar{display:none}
.sh-chips button{flex:none;padding:7px 13px;border-radius:999px;border:1px solid var(--gline);background:var(--field);color:var(--ink);font:inherit;font-size:13.5px;font-weight:700;cursor:pointer}
.sh-chips button[aria-pressed="true"]{background:var(--ink);color:#fff;border-color:var(--ink)}
html[data-theme="dark"] .sh-chips button[aria-pressed="true"]{background:#eef2f8;color:#0f1a2e}
.sh-count{margin:6px 0 10px}
.sh-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:16px;margin:0 0 14px}
.sh-mode{flex:none}
.sh-series{margin:18px 0 26px}.sh-series>.sh-h2{margin:0 0 10px;font-family:var(--f-display);font-size:24px}
.sh-sub{margin:12px 0 8px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}.sh-sub small{text-transform:none;letter-spacing:0;font-weight:600;margin-left:6px}
.sh-sets{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
.sh .sh-settile{display:flex;align-items:center;gap:12px;width:100%;text-align:left;padding:10px 12px;border-radius:16px;border:1px solid var(--gline);background:var(--field);color:var(--ink);font:inherit;cursor:pointer;
  box-shadow:inset 4px 0 0 hsl(var(--h,220) 70% 55%);transition:transform .15s,box-shadow .15s}
.sh .sh-settile:hover{transform:translateY(-2px);box-shadow:inset 4px 0 0 hsl(var(--h,220) 70% 55%),0 8px 20px rgba(0,0,0,.12)}
.sh .sh-settile:focus-visible{outline:3px solid hsl(var(--h,220) 70% 55%);outline-offset:2px}
.sst-art{flex:none;width:58px;display:flex;justify-content:center}.sst-art .sh-art span{display:none}.sst-art .sha-ball{opacity:.95}.sst-art .sh-art{width:58px}.sst-art .sh-art.s-pack{width:40px}
.sst-txt{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}.sst-txt b{font-size:15px;line-height:1.2;overflow-wrap:anywhere}.sst-txt small{font-size:12.5px;color:var(--muted)}
.sst-own{font-size:12px;font-weight:700;color:#2f9e5b}.sst-go{flex:none;font-size:22px;color:var(--muted)}
.sh .sh-sethead{display:flex;flex-wrap:wrap;align-items:center;gap:16px;padding:16px!important;margin:12px 0 10px;border-radius:20px}
.sh-back{flex:1 1 100%;align-self:flex-start;justify-self:start;width:auto}.sh .sh-sethead .sh-back{flex:0 0 auto;margin-right:auto;order:-1}.sh .sh-sethead .ssh-art{flex:none;width:110px}.sh-sethead .ssh-art .sh-art.big{width:110px}
.ssh-txt{display:flex;flex-direction:column;gap:4px;min-width:0;flex:1 1 240px}.ssh-txt h2{margin:0;font-family:var(--f-display);font-size:26px;line-height:1.1}.ssh-txt small{color:var(--muted);font-size:13.5px}
.sh .sh-sethead,.sh-filters{scroll-margin-top:62px}.sh-jump{margin:4px 0 4px;position:sticky;top:50px;z-index:2;padding:6px 0;background:var(--page)}
.sh-grp{margin:18px 0 10px;scroll-margin-top:110px}
.sh-solo{display:grid;grid-template-columns:minmax(0,380px) minmax(0,440px);gap:22px;justify-content:center;align-items:start;margin:22px 0}
.sh-solo .sh-card .sh-stage{height:300px}.sh-solo .sh-card .sh-art.sh-photo{width:250px}.sh-solo .sh-card .sh-art:not(.sh-photo){width:150px}
.sh .sh-inside{display:flex;flex-direction:column;gap:12px;padding:20px!important;border-radius:20px}
.sh-inside h3{margin:0;font-family:var(--f-display);font-size:22px}
.sh .sh-inside li b{font-size:inherit;color:inherit;font-weight:800;font-family:inherit}
.sh-inside ul{margin:0;padding-left:18px;display:flex;flex-direction:column;gap:6px;font-size:15px}.sh-inside .btn{align-self:flex-start}
.sh-fan{position:relative;height:96px;margin:4px 0 6px}
.sh-fan span{position:absolute;left:calc(var(--i) * min(22px,(100% - 50px) / var(--n)));top:6px;width:50px;height:78px;border-radius:5px;
  background:linear-gradient(160deg,hsl(var(--h) 70% 58%),hsl(calc(var(--h) + 50) 60% 28%));border-top:4px solid rgba(255,255,255,.75);border-bottom:4px solid rgba(255,255,255,.75);
  box-shadow:0 6px 14px rgba(0,0,0,.3);transform:rotate(calc((var(--i) - var(--n) / 2) * 2deg))}
.sh-fan span.kid{width:70px;height:56px;border:2px solid rgba(255,255,255,.7);top:18px}
@media (max-width:760px){.sh-solo{grid-template-columns:minmax(0,1fr)}.sh-solo .sh-card .sh-stage{height:220px}.sh-solo .sh-card .sh-art.sh-photo{width:190px}}
@media (max-width:640px){.sh-sets{grid-template-columns:1fr}.sh .sh-sethead .ssh-art{width:84px}.sh-sethead .ssh-art .sh-art.big{width:84px}.ssh-txt h2{font-size:21px}}
.sh-card{position:relative;display:flex;flex-direction:column;border-radius:22px;overflow:hidden;background:var(--glass);border:1px solid var(--gline);box-shadow:var(--gshadow);
  backdrop-filter:blur(14px) saturate(1.3);-webkit-backdrop-filter:blur(14px) saturate(1.3);transition:transform .2s,box-shadow .2s}
.sh-card:hover{transform:translateY(-4px);box-shadow:0 18px 40px rgba(20,40,90,.28)}
.sh-stage{position:relative;height:190px;display:flex;align-items:center;justify-content:center;overflow:hidden;isolation:isolate;
  background:radial-gradient(90% 110% at 50% 35%,hsl(var(--h) 65% 42%),hsl(calc(var(--h) + 40) 55% 12%))}
.sh-stage::before{content:"";position:absolute;left:50%;top:55%;width:220%;aspect-ratio:1;transform:translate(-50%,-50%);z-index:-1;opacity:.35;
  background:repeating-conic-gradient(from 0deg,rgba(255,255,255,.4) 0 3deg,transparent 3deg 11deg);animation:shspinc 50s linear infinite}
.sh-card:hover .sh-stage::before{opacity:.6;animation-duration:12s}
.sh-stage::after{content:"";position:absolute;left:18%;right:18%;bottom:12px;height:14px;border-radius:50%;background:radial-gradient(closest-side,rgba(0,0,0,.5),transparent);z-index:-1}
.sh-glow{position:absolute;inset:20% 25%;border-radius:50%;background:hsl(var(--h) 90% 70%);filter:blur(30px);opacity:.45;z-index:-1}
.sh-badge{position:absolute;top:10px;left:10px;padding:4px 10px;border-radius:999px;font-size:11px;font-weight:900;letter-spacing:.06em;color:#fff;background:linear-gradient(90deg,#ff5a36,#e8235c);box-shadow:0 4px 12px rgba(0,0,0,.3)}
.sh-badge.grail{background:linear-gradient(90deg,#8a5d0c,#ffd76a,#8a5d0c);color:#2b1a00;background-size:200% 100%;animation:shshim 3s linear infinite}
@keyframes shshim{to{background-position:-200% 0}}
.sh-qty{position:absolute;top:10px;right:10px;padding:2px 10px;border-radius:999px;background:#fff;color:#1d2a3a;font-weight:900}
.sh-info{display:flex;flex-direction:column;gap:4px;padding:12px 14px 14px;flex:1}
.sh-set{font-size:11px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:hsl(var(--h) 55% 40%)}
html[data-theme="dark"] .sh-set{color:hsl(var(--h) 80% 75%)}
.sh-info h3{margin:0;font-size:15.5px;line-height:1.25;color:var(--ink)}
.sh-meta{font-size:12.5px;color:var(--muted)}
.sh-buyrow{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;margin-top:auto;padding-top:8px}.sh-buyrow .sh-buy{flex:1 0 auto;max-width:100%;white-space:nowrap}
.sh-price{font-family:var(--f-mono);font-weight:800;font-size:18px;color:var(--accent);display:flex;flex-direction:column;line-height:1.1}
.sh-price s,.sh-price small{font-size:11px;font-weight:600;color:var(--muted)}.sh-deal{font-size:11px;color:#e8235c;font-weight:800}
.sh-buy,.sh-open{flex:none;padding:9px 18px;border-radius:999px;font-weight:800}
.sh-buy.armed{background:linear-gradient(90deg,#ff5a36,#e8235c)!important;color:#fff!important;animation:shpulse .6s ease-in-out infinite alternate}
@keyframes shpulse{to{transform:scale(1.06)}}
.sh-open{background:linear-gradient(90deg,#ffd76a,#ff7ac8,#7fd0ff);background-size:200% 100%;color:#2b1530!important;animation:shshim 4s linear infinite}
.sh-src{font-size:11px;color:var(--muted)}
button.sh-stage{width:100%;border:0;padding:0;cursor:pointer;font:inherit;color:inherit}
.sh-more{position:absolute;right:10px;bottom:10px;padding:3px 10px;border-radius:999px;background:rgba(255,255,255,.88);color:#1d2a3a;font-size:11.5px;font-weight:800;opacity:0;transform:translateY(4px);transition:.2s}
.sh-card:hover .sh-more,.sh-stage:focus-visible .sh-more{opacity:1;transform:none}
@media (hover:none){.sh-more{opacity:.9;transform:none}}
.sh-title{all:unset;cursor:pointer}.sh-title:hover,.sh-title:focus-visible{text-decoration:underline}
.sh-det-veil{position:fixed;inset:0;z-index:260;display:flex;align-items:flex-start;justify-content:center;overflow:auto;overscroll-behavior:contain;padding:24px 14px;background:rgba(6,12,30,.55);backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px)}
.sh-det{position:relative;width:min(720px,100%);margin:auto;padding:18px 20px 16px!important;animation:shpop .3s cubic-bezier(.2,1.3,.4,1)}
.shd-x{position:absolute;top:10px;right:10px;width:38px;height:38px;border-radius:999px;border:1px solid var(--gline);background:var(--field);color:var(--ink);font-size:16px;cursor:pointer;z-index:2}
.shd-top{display:grid;grid-template-columns:240px minmax(0,1fr);gap:18px;align-items:center}
.shd-stage{height:220px;border-radius:18px}
.shd-head h2{margin:2px 0 4px;font-family:var(--f-display);font-size:22px;line-height:1.2;color:var(--ink);padding-right:30px}
.shd-prices{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0}.shd-prices div{padding:6px 12px;border-radius:14px;background:var(--field);border:1px solid var(--gline)}
.shd-prices dt{font-size:10.5px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}.shd-prices dd{margin:0;font-family:var(--f-mono);font-weight:800;color:var(--ink)}.shd-prices dd.g{color:var(--accent)}
.sh-det h3{margin:16px 0 8px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.shd-stores{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:8px}
.shd-link{display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:16px;background:var(--field);border:1px solid var(--gline);color:var(--ink);text-decoration:none}
.shd-link:hover,.shd-link:focus-visible{border-color:var(--accent)}
.sh-det .shd-link b{color:var(--ink)!important;font-size:15px;font-family:inherit}
.shd-link>span:first-child{display:flex;flex-direction:column;min-width:0;flex:1}.shd-link small{color:var(--muted);font-size:12px}
.shd-lp{font-family:var(--f-mono);font-weight:800;color:var(--accent)}.shd-go{font-weight:900;color:var(--accent)}
@media (max-width:620px){.shd-top{grid-template-columns:1fr}.shd-stage{height:180px}.shd-head h2{font-size:19px}.sh-det .sh-buy{width:100%}}
/* the box art: CSS only, a different shape for each kind of product, coloured by its set */
.sh-art{position:relative;width:96px;aspect-ratio:5/7;transform:rotate(-4deg);filter:drop-shadow(0 12px 16px rgba(0,0,0,.45));animation:shfloat 4s ease-in-out infinite;transition:transform .3s}
.sh-card:hover .sh-art{transform:rotate(0) scale(1.07)}
@keyframes shfloat{50%{translate:0 -6px}}
.sh-art.s-pack{width:78px;aspect-ratio:9/16}.sh-art.s-blister{width:92px;aspect-ratio:5/8}
.sh-art.s-bundle{width:120px;aspect-ratio:1/1}.sh-art.s-etb{width:110px;aspect-ratio:4/5}
.sh-art.s-box{width:150px;aspect-ratio:3/2}.sh-art.s-case{width:160px;aspect-ratio:4/3}.sh-art.s-coll{width:150px;aspect-ratio:7/5}
.sh-art.big{width:150px}.sh-art.big.s-box,.sh-art.big.s-case,.sh-art.big.s-coll{width:200px}.sh-art.big.s-pack{width:100px}
.sh-art.sh-photo{width:158px;aspect-ratio:1;transform:none;filter:drop-shadow(0 10px 14px rgba(0,0,0,.35))}.sh-art.sh-photo.big{width:210px}
.sh-photo img{display:block;width:100%;height:100%;object-fit:contain;background:#fff;border-radius:14px;padding:6px;box-sizing:border-box}
.sh-card:hover .sh-art.sh-photo{transform:scale(1.05)}
.sst-art .sh-art.sh-photo{width:58px;filter:none}.sst-art .sh-photo img{border-radius:9px;padding:3px}.sh-sethead .ssh-art .sh-art.sh-photo{width:120px}.sh-hcard .sh-art.big.sh-photo{width:150px}
.sha-face{position:absolute;inset:0;border-radius:8px;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:8px;text-align:center;color:#fff;
  background:linear-gradient(160deg,hsl(var(--h) 85% 62%),hsl(calc(var(--h) + 35) 75% 38%) 55%,hsl(calc(var(--h) + 70) 70% 22%));border:2px solid rgba(255,255,255,.55);box-shadow:inset 0 0 0 3px rgba(0,0,0,.15)}
.s-pack .sha-face{border-radius:4px;border-width:0;border-top:6px solid rgba(255,255,255,.65);border-bottom:6px solid rgba(255,255,255,.65)}
.s-blister .sha-face{border-radius:14px;outline:4px solid rgba(255,255,255,.7);outline-offset:-10px}
.s-case .sha-face{background:repeating-linear-gradient(0deg,rgba(0,0,0,.05) 0 2px,transparent 2px 9px),linear-gradient(160deg,#d8b98a,#a37a45);color:#3a2610}
.s-case .sha-ball{color:#3a2610}.s-case .sha-set{color:#3a2610;text-shadow:none}
.s-case .sha-face::after{content:"";position:absolute;left:0;right:0;top:46%;height:12%;background:rgba(255,255,255,.35)}
.s-coll .sha-face{border-radius:10px;border-color:#ffd76a}
.sha-ball{position:absolute;width:85%;aspect-ratio:1;left:50%;top:50%;transform:translate(-50%,-50%);color:rgba(255,255,255,.22);z-index:0}.sha-ball svg{width:100%;height:100%}
.sha-face>span{position:relative;z-index:1}
.sha-brand{font-size:7px;font-weight:900;letter-spacing:.28em;opacity:.9}
.sha-set{font-family:var(--f-display);font-weight:700;font-size:13px;line-height:1.05;text-shadow:0 2px 0 rgba(0,0,0,.35);-webkit-text-stroke:.4px rgba(0,0,0,.25);overflow-wrap:anywhere}
.big .sha-set{font-size:17px}
.sha-word{font-size:7.5px;font-weight:900;letter-spacing:.14em;padding:2px 6px;border-radius:999px;background:rgba(0,0,0,.3)}
.sha-lang{position:absolute!important;top:5px;right:5px;padding:1px 5px;border-radius:4px;background:#e8235c;font-size:8px;font-weight:900}
.sha-n{font-size:7px;font-weight:800;letter-spacing:.1em;opacity:.85}
.sha-foil{position:absolute;inset:0;z-index:2;pointer-events:none;mix-blend-mode:overlay;
  background:linear-gradient(115deg,transparent 30%,rgba(255,255,255,.8) 45%,rgba(255,180,255,.5) 50%,transparent 62%);background-size:250% 100%;animation:shfoil 3.5s ease-in-out infinite}
@keyframes shfoil{0%{background-position:150% 0}60%,100%{background-position:-60% 0}}
.sha-lid{position:absolute;left:-3%;right:-3%;top:-4%;height:22%;border-radius:8px 8px 4px 4px;background:linear-gradient(180deg,hsl(var(--h) 80% 70%),hsl(var(--h) 70% 45%));border:2px solid rgba(255,255,255,.6);box-shadow:0 3px 6px rgba(0,0,0,.3)}
.s-case .sha-lid{background:linear-gradient(180deg,#e8cfa4,#b48a52);border-color:rgba(0,0,0,.1)}
/* my shelf */
.sh-h2{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap}.sh-h2 small{font-size:14px;font-weight:600;color:var(--muted)}
.sh-stacks{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px;margin-bottom:16px}
.sh-stack{display:flex;align-items:center;gap:16px;padding:14px 16px!important}
.shs-pile{position:relative;flex:none;width:70px;height:96px}
.shs-pile span{position:absolute;left:8px;top:6px;width:52px;height:84px;border-radius:4px;border-top:5px solid rgba(255,255,255,.7);border-bottom:5px solid rgba(255,255,255,.7);
  background:linear-gradient(160deg,hsl(var(--h) 85% 62%),hsl(calc(var(--h) + 50) 70% 30%));transform:rotate(calc((var(--i) - 2) * 7deg)) translateY(calc(var(--i) * -2px));box-shadow:0 4px 8px rgba(0,0,0,.25)}
.shs-pile b{position:absolute;right:-6px;bottom:-4px;padding:1px 8px;border-radius:999px;background:#e8235c;color:#fff;font-size:14px;z-index:2}
.shs-txt{display:flex;flex-direction:column;gap:3px;min-width:0}.shs-txt b{font-size:16px}.shs-txt small{color:var(--muted);font-size:12.5px}
.shs-btns{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}.shs-btns .btn{padding:8px 14px;border-radius:999px;font-weight:800}
.sh-empty{display:flex;flex-direction:column;align-items:center;gap:12px;padding:26px!important;text-align:center}
.she-art{display:flex;justify-content:center;padding:16px;border-radius:20px;background:radial-gradient(circle,#2a3a7a,#0b1430)}
/* the opening show */
.sh-fly{position:fixed;z-index:400;width:40px;height:52px;border-radius:6px;pointer-events:none;background:linear-gradient(160deg,hsl(var(--h) 85% 62%),hsl(calc(var(--h) + 50) 70% 30%));box-shadow:0 0 18px hsl(var(--h) 90% 60%)}
.sh-crack{position:fixed;inset:0;z-index:250;display:flex;align-items:flex-start;justify-content:center;overflow:auto;overscroll-behavior:contain;padding:20px;background:radial-gradient(circle at 50% 40%,#2a3a7a,#050a1c 75%);color:#fff;isolation:isolate}
.shc-rays{position:fixed;left:50%;top:40%;width:250vmax;aspect-ratio:1;transform:translate(-50%,-50%);z-index:-1;opacity:.5;background:repeating-conic-gradient(from 0deg,rgba(255,215,106,.35) 0 4deg,transparent 4deg 10deg,rgba(255,122,200,.25) 10deg 13deg,transparent 13deg 20deg);animation:shspin 30s linear infinite}
.shc-in{display:flex;flex-direction:column;align-items:center;gap:16px;max-width:900px;width:100%;margin:auto;padding:12px 0 calc(16px + env(safe-area-inset-bottom,0px));text-align:center}
.shc-box{animation:shshake .5s ease-in-out 2}
.shc-box .sh-art{animation:none}
.shc-box .sha-lid{animation:shlid .7s .9s cubic-bezier(.3,1.4,.5,1) forwards}
/* v23: the opening screens in the jungle palette: green-black night, leaf-green rays, cream titles, larger cards */
.sh-crack{background:radial-gradient(circle at 50% 40%,#1c4a2d 0,#0a1f12 45%,#020403 85%)!important;font-family:var(--f-body)}
.sh-crack .shc-rays{position:fixed;left:50%;top:50%;width:260vmax;height:260vmax;aspect-ratio:auto;opacity:.55;animation:shspinc 60s linear infinite;
  background:repeating-conic-gradient(from 0deg,rgba(198,255,138,.16) 0 5deg,transparent 5deg 15deg,rgba(255,216,74,.11) 15deg 18deg,transparent 18deg 30deg);
  -webkit-mask:radial-gradient(circle,#000 0,#000 18%,transparent 48%);mask:radial-gradient(circle,#000 0,#000 18%,transparent 48%)}
.sh-crack .shc-txt b,.sh-crack.sh-quick h2{font-family:"Fredoka",var(--f-display);font-weight:700;font-size:clamp(26px,4vw,40px);letter-spacing:-.01em;color:#f4f6e4;text-shadow:0 2px 0 rgba(0,0,0,.4),0 0 28px rgba(111,220,149,.45)}
.sh-crack .shc-txt span{font-size:16px;color:#bcd3c2}
.sh-quick .shq-tot{font-size:19px;color:#d9e8dc;font-weight:600}.sh-quick .shq-tot b{font-family:var(--f-body);font-weight:800;font-variant-numeric:tabular-nums;color:#8ff0b0}
.sh-crack .shc-ctl .btn{font-family:"Fredoka",var(--f-display);font-weight:600;font-size:16px;padding:12px 22px;border-radius:999px;border:1.5px solid #6fdc95!important;background:#6fdc95!important;color:#03140a!important;box-shadow:0 6px 18px rgba(0,0,0,.35);text-decoration:none}
.sh-crack .shc-ctl .btn:hover{background:#8ff0b0!important}
.sh-crack .shc-ctl .btn.ghost{background:rgba(3,8,5,.6)!important;color:#e6f1e8!important;border-color:rgba(110,220,150,.55)!important}
.sh-crack .shc-ctl .btn:focus-visible{outline:3px solid #ffd84a;outline-offset:3px}
.sh-crack .shc-pk{background:linear-gradient(160deg,#3fb67a,#0f4a2a)!important;box-shadow:0 0 16px rgba(111,220,149,.55)!important}
.sh-quick .shc-in{max-width:min(1700px,100%);gap:10px;padding-top:0}
.sh-quick .shq-grid{grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:20px 18px}
.shq-art{position:relative;display:block;width:100%;aspect-ratio:63/88;padding:0;border:0;background:none;cursor:zoom-in;border-radius:10px}
.shq-art img{position:absolute;inset:0;width:100%!important;height:100%!important}
.shq-art:focus-visible{outline:3px solid #ffd84a;outline-offset:3px}
.shq-art:hover img{transform:translateY(-4px) scale(1.03);transition:transform .2s}
.shq-ph{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:10px;border-radius:10px;border:1.5px dashed rgba(110,220,150,.45);background:#0b1a11;color:#bcd3c2;font-weight:700;font-size:14px;text-align:center}
.shq-zoom{position:fixed;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(2,4,3,.86);backdrop-filter:blur(6px);cursor:zoom-out;animation:shin .2s}
.shqz-in{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:24px}
.shqz-card{position:relative;width:min(440px,86vw,calc((100dvh - 60px) * .715));aspect-ratio:63/88}
.shqz-card img{position:absolute;inset:0;z-index:1;width:100%;height:100%;object-fit:contain;border-radius:16px;box-shadow:0 20px 60px rgba(0,0,0,.7)}
.shqz-t{display:flex;flex-direction:column;align-items:flex-start;gap:6px;max-width:300px;text-align:left}
.shqz-t b{font-family:"Fredoka",var(--f-display);font-size:28px;color:#f4f6e4}.shqz-t span{color:#bcd3c2}.shqz-t em{font-style:normal;font-weight:800;font-size:22px;color:#8ff0b0}
.shqz-t .btn{margin-top:8px}.shqz-t small{color:#a9c2b0}
@media (max-width:640px){.shqz-t{align-items:center;text-align:center}}
.sh-quick .shq-c img{border-radius:10px;background:#0b1a11;box-shadow:0 10px 24px rgba(0,0,0,.55)}
.sh-quick .shq-c.hit img{box-shadow:0 0 0 2px #ffd84a,0 0 26px rgba(255,216,74,.6)}
.sh-quick .shq-c figcaption{font-size:14px;gap:2px;margin-top:4px}.sh-quick .shq-c figcaption b{font-weight:800;color:#f4f6e4}
.sh-quick .shq-c figcaption span{font-family:var(--f-body);font-weight:700;font-variant-numeric:tabular-nums;color:#8ff0b0}
.sh-quick .hint{color:#a9c2b0!important;font-size:14px}
.sh-quick .shq-c figcaption b,.sh-quick .shq-c figcaption span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
@media (max-width:640px){.sh-quick .shq-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 10px}}
/* v22.1: shop rips have no energy slots, so the boards take that room and grow about 25% ("scoot them 3 frames left and make them about 25% larger") */
@media (min-width:721px){
  .opening.two .tablewrap:not(:has(.energy-slot)),.opening .tablewrap:not(:has(.energy-slot)){width:min(1800px,100%)!important}
  .opening .tablewrap:not(:has(.energy-slot)) .table{width:100%}
  .opening.three .tablewrap:not(:has(.energy-slot)) .binder{max-width:min(575px,calc((100vh - 220px) / (var(--rows,3) * .4733)))}
  .opening.two .tablewrap:not(:has(.energy-slot)) .binder{max-width:min(700px,calc((100vh - 220px) / (var(--rows,3) * .4733)))}
}
@keyframes shshake{25%{transform:rotate(-4deg) scale(1.03)}75%{transform:rotate(4deg) scale(1.03)}}
@keyframes shlid{to{transform:translate(70px,-90px) rotate(28deg);opacity:0}}
.shc-out{position:relative;width:min(560px,90vw);height:110px}
.shc-pk{position:absolute;left:50%;top:0;width:44px;height:70px;border-radius:4px;border-top:4px solid rgba(255,255,255,.7);border-bottom:4px solid rgba(255,255,255,.7);
  background:linear-gradient(160deg,hsl(var(--h) 85% 62%),hsl(calc(var(--h) + 50) 70% 30%));box-shadow:0 0 14px hsl(var(--h) 90% 60%);opacity:0;
  animation:shout .7s calc(1.1s + var(--i) * 70ms) cubic-bezier(.2,1.3,.4,1) forwards}
.shc-pk.kid{width:64px;height:48px;border-radius:6px;border:2px solid rgba(255,255,255,.6)}
@keyframes shout{from{opacity:0;transform:translate(-50%,-80px) scale(.3)}to{opacity:1;transform:translate(calc(-50% + (var(--i) - (var(--n) - 1) / 2) * min(38px,80vw / var(--n))),0) rotate(calc((var(--i) - (var(--n) - 1) / 2) * 4deg))}}
.shc-txt{display:flex;flex-direction:column;gap:4px;opacity:0;animation:shin .5s 1.6s forwards}.shc-txt b{font-family:var(--f-display);font-size:26px;color:#ffd76a}
.shc-ctl{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;opacity:0;animation:shin .5s 1.8s forwards}
@keyframes shin{to{opacity:1}}
.sh-crack .btn{background:linear-gradient(90deg,#ffd76a,#ff9a5a);color:#2b1530;border:0;font-weight:800;padding:11px 20px;border-radius:999px}
.sh-crack .btn.ghost{background:rgba(255,255,255,.08);color:#fff;border:1px solid rgba(255,255,255,.5)}
.sh-quick h2{margin:0;font-family:var(--f-display);font-size:28px;color:#ffd76a}.shq-tot{margin:0;font-size:18px}.shq-tot b{color:#7fd39a;font-family:var(--f-mono)}
.sh-quick .shc-txt,.sh-quick .shc-ctl{opacity:1;animation:none}
.shq-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(110px,1fr));gap:10px;width:100%}
.shq-c{margin:0;display:flex;flex-direction:column;gap:4px;animation:shpop .5s calc(var(--d,0) * 1ms) backwards}
.shq-c img{width:100%;aspect-ratio:63/88;object-fit:cover;border-radius:6px;background:#1b2550;box-shadow:0 6px 14px rgba(0,0,0,.4)}
.shq-c.hit img{box-shadow:0 0 0 2px #ffd76a,0 0 22px rgba(255,215,106,.7)}
.shq-c figcaption{display:flex;flex-direction:column;font-size:11.5px;line-height:1.2}.shq-c figcaption span{color:#7fd39a;font-family:var(--f-mono)}
@keyframes shpop{from{transform:scale(.6);opacity:0}}
.sh-quick .hint{color:rgba(255,255,255,.75)}
@media (max-width:1180px){.sh-hero{grid-template-columns:1fr}.sh-hero .sh-hcard:nth-child(n+2){display:none}}
@media (max-width:820px){.sh-bar .pg-vb{flex:1 1 200px}.sh-bar .pg-vb:first-of-type{margin-left:0}
  .sh-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
  .sh-stage{height:150px}.sh-art{width:76px}.sh-art.s-box,.sh-art.s-case,.sh-art.s-coll{width:122px}.sh-art.s-bundle{width:96px}.sh-art.s-etb{width:90px}.sh-art.s-pack{width:62px}
  .sh-info{padding:10px 10px 12px}.sh-info h3{font-size:13.5px}.sh-meta{font-size:11.5px}
  .sh-buyrow{flex-direction:column;align-items:stretch}.sh-buy,.sh-open{width:100%;padding:9px}
  .sh-hcard{min-height:170px}.sh-hcard .sh-art.big{width:96px}.sh-hcard .sh-art.big.s-box,.sh-hcard .sh-art.big.s-coll{width:130px}.shh-txt b{font-size:17px}
  .sh-stacks{grid-template-columns:1fr}.sh-filters select{flex:1 1 auto}}
@media (prefers-reduced-motion:reduce){.sh-art,.sh-logo,.sha-foil,.sh-stage::before,.shh-rays,.shc-rays,.sh-badge.grail,.sh-open{animation:none!important}
  .shc-pk,.shc-txt,.shc-ctl{animation-duration:.01s!important;animation-delay:0s!important}.shc-box .sha-lid{animation:none;opacity:0}}`;
document.head.appendChild(css);

window.renderShop = renderShop;
renderShop.rollPack = rollPack; renderShop.packStats = packStats; renderShop.stacks = () => S().packs; // for checking pulls from the console
loadStore();
if (typeof P.view !== 'undefined' && P.view.name === 'shop' && typeof P.SETS !== 'undefined' && P.SETS) renderShop();
})();
