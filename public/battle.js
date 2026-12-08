/* Pika Pika Binder, v21: the Battle page, split out of app.html (it was v18 there).
   Two modes against the computer:
   - Learner: 20-card decks (12 Pokémon + 8 Energy), 3 Bench spots, first to 3 points, only the printed damage counts.
   - Full rules: the official rules from the Scarlet & Violet era rulebook: 60-card decks, 7-card hands, 6 Prize cards, 5 Bench spots,
     Item and Supporter cards (one Supporter a turn, none on the very first turn), Special Conditions with Pokémon Checkup,
     Weakness and Resistance, losing when you can't draw. Card text is read from the real card (TCGdex) and played when it matches
     a pattern this file understands; anything it doesn't understand is labelled on the card, and Trainers it can't play stay out of decks.
   Only English cards are used. The page reaches app.html's state and helpers through window.PPB. */
(() => {
'use strict';
const P = window.PPB; if (!P) return;
const {esc, money, cardOf, realArtUrl, RM} = P;
const prefs = P.prefs, owned = P.owned;
const $ = s => document.querySelector(s);
const SETS = () => P.SETS;

/* ---------- constants ---------- */
const TYPES = {Grass:['#3a9d4a','🌿'],Fire:['#e5542a','🔥'],Water:['#2f8de0','💧'],Lightning:['#e2b007','⚡'],Psychic:['#9a5bc4','🔮'],Fighting:['#b4632c','👊'],
  Darkness:['#3d4260','🌙'],Metal:['#7e8b9a','⚙️'],Fairy:['#e46aa6','✨'],Dragon:['#a8892a','🐉'],Colorless:['#b9b3a6','⭐']};
const EN_TYPES = ['Grass','Fire','Water','Lightning','Psychic','Fighting','Darkness','Metal','Fairy'];
const RIVAL = ['MEG','PFL','ASC','POR','SVI','PAL','OBF','PAR','TEF','TWM','SCR','SSP','JTG','DRI','PRE','SFA'];
const LEARN = {full: false, bench: 3, hand: 5, win: 3};
const FULL = {full: true, bench: 5, hand: 7, win: 6};
const COND = {psn: ['☠️', 'Poisoned'], brn: ['🔥', 'Burned'], slp: ['💤', 'Asleep'], par: ['⚡', 'Paralyzed'], cnf: ['💫', 'Confused']};
// Trainer cards most decks play; looked up by name in the English sets this site knows, newest era first
const STAPLES = ["Professor's Research", 'Iono', "Boss's Orders", 'Ultra Ball', 'Nest Ball', 'Switch', 'Rare Candy', 'Potion', 'Energy Retrieval', 'Super Rod',
  'Judge', 'Great Ball', 'Buddy-Buddy Poffin', 'Earthen Vessel', 'Night Stretcher', 'Nemona', 'Jacq', 'Marnie', 'Cynthia', "Lillie's Determination", 'Energy Search', 'Energy Switch'];
// v22.6: more Trainers for variety, looked up the same way; a card whose text the engine can't read still stays out of decks
const EXTRA_TR = ['Poké Ball', 'Pokémon Catcher', 'Crushing Hammer', 'Team Star Grunt', 'Picnic Basket', 'Jumbo Ice Cream', 'Poké Pad', 'Mega Signal', 'Dawn', 'Pal Pad', 'Miriam',
  'Clive', 'Emma', 'Surfer', 'Firebreather', 'Fighting Gong', 'Electric Generator', 'Wondrous Patch', 'Philippe', 'Canari', 'Waitress', 'Quick Ball', 'Evolution Incense', 'Level Ball',
  'Dive Ball', 'Hau', 'Tierno', 'Bianca', 'Professor Sycamore', 'Hop', 'Cheren', 'Youngster', 'Pokégear 3.0', 'Energy Retrieval', 'Ordinary Rod', 'Energy Recycler', 'Fisherman', 'Hyper Potion',
  'Max Potion', 'Super Potion', 'Escape Rope', 'Hisuian Heavy Ball', 'Capturing Aroma', 'Professor Burnet', 'Raihan', 'Sonia', 'Bede', 'Cynthia\'s Ambition', 'Iris\'s Fighting Spirit', 'Urbain', 'Lacey', 'Carmine'];
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k) || 'null') ?? d; } catch { return d; } };
const bt = {stats: load('ppb-bstats-1', {}), sets: load('ppb-bsets-1', []), miss: new Set(), deck: null, full: null, opp: null, g: null, loading: '', err: '', auto: false,
  mode: prefs.btMode === 'full' ? 'full' : 'learn', src: prefs.btSrc === 'any' ? 'any' : 'mine', type: prefs.btType || 'auto', ftype: prefs.btFType || 'auto', hints: prefs.btHints !== false,
  level: ['easy', 'normal', 'hard'].includes(prefs.btLevel) ? prefs.btLevel : 'normal', recent: Array.isArray(prefs.btRecent) ? prefs.btRecent : [], recentTr: Array.isArray(prefs.btRecentTr) ? prefs.btRecentTr : []};
// difficulty: how strong the Rival's deck is (next match) and how well it plays (at once)
const LEVELS = [['easy', 'Easy'], ['normal', 'Normal'], ['hard', 'Hard']];
const lvl = () => bt.level;
// Pokémon used in the last few decks (both sides) count against being picked again, so matches don't repeat
const isRecent = name => bt.recent.includes(String(name).toLowerCase());
function noteRecent(list){ const names = [...new Set(list.filter(x => isMon(x.s) && isBasic(x.s)).map(x => x.s.name.toLowerCase()))];
  bt.recent = [...names, ...bt.recent.filter(n => !names.includes(n))].slice(0, 30); prefs.btRecent = bt.recent;
  const trn = [...new Set(list.filter(x => x.s.cat === 'Trainer' && STAPLES.indexOf(x.s.name) < 0).map(x => x.s.name))];
  if (trn.length){ bt.recentTr = [...trn, ...(bt.recentTr || []).filter(n => !trn.includes(n))].slice(0, 24); prefs.btRecentTr = bt.recentTr; } P.savePrefs(); }
// a few simple Trainers for Learner decks: heal, switch, and a plain "draw 3"
const LEARN_TR = ['Potion', 'Switch', 'Hop', 'Cheren'];
const K = (code, num) => code + '|' + num;
const wait = ms => new Promise(r => setTimeout(r, RM ? Math.round(ms / 2) : ms));
const save = () => { try { localStorage.setItem('ppb-bstats-1', JSON.stringify(bt.stats)); localStorage.setItem('ppb-bsets-1', JSON.stringify(bt.sets)); } catch { /* storage full: kept in memory for this visit */ } };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const flip = () => Math.random() < .5;
const isMon = s => s && s.cat !== 'Trainer';
const isBasic = s => s.stage === 'Basic' || (!s.from && !/stage|vmax|vstar|mega|break|level|restored/i.test(s.stage || ''));
const dmgNum = a => parseInt(a.damage, 10) || 0;
const power = s => s.hp + 1.2 * Math.max(0, ...s.attacks.map(dmgNum));
const color = t => (TYPES[t] || TYPES.Colorless)[0];
const sym = t => (TYPES[t] || TYPES.Colorless)[1];
const txt = s => esc(s).replace(/\{([GRWLPFDMYCN])\}/g, (m, c) => pip(SYMT[c]));
const pip = (t, big) => `<i class="bt-pip${big ? ' big' : ''}" style="--pc:${color(t)}" title="${esc(t)}${t === 'Colorless' ? ' (any Energy)' : ' Energy'}">${sym(t)}</i>`;
const stageLbl = s => s.cat === 'Trainer' ? String(s.trainer || 'Trainer').toUpperCase() : isBasic(s) ? 'BASIC' : String(s.stage || 'Evolution').replace(/^Stage(\d)$/, 'STAGE $1').toUpperCase();
// Prize cards (or points) for a Knock Out: 1, 2 for ex / EX / GX / V / VSTAR, 3 for VMAX, TAG TEAM GX and Mega Evolution ex
function prize(s){ const n = s.name || ''; if (/\bVMAX\b|V-UNION/.test(n) || (/ & /.test(n) && /GX$/.test(n)) || (/^Mega /.test(n) && /ex$/i.test(n))) return 3; if (/\b(ex|EX|GX|V|VSTAR)$/.test(n) || s.suffix) return 2; return 1; }
function short(cost, en){ const pool = en.slice(); let n = 0, cl = 0;
  for (const c of cost){ if (c === 'Colorless') cl++; else if (TYPES[c]){ const i = pool.indexOf(c); if (i < 0) n++; else pool.splice(i, 1); } }
  return n + Math.max(0, cl - pool.length); }
const canPay = (att, m) => short(att.cost, m.en) === 0;
function needOf(m){ const ds = m.s.attacks.filter(a => dmgNum(a) > 0 || a.effect); const list = ds.length ? ds : m.s.attacks; if (!list.length) return {n: 99};
  let best = null; for (const a of list){ const n = short(a.cost, m.en); if (!best || n < best.n) best = {n, att: a}; } return best; }
function needText(att, m){ const pool = m.en.slice(), out = [];
  for (const c of att.cost){ if (c === 'Colorless') continue; const i = pool.indexOf(c); if (i < 0) out.push(c); else pool.splice(i, 1); }
  const cl = att.cost.filter(c => c === 'Colorless').length - pool.length; for (let i = 0; i < cl; i++) out.push('Colorless');
  const by = {}; for (const t of out) by[t] = (by[t] || 0) + 1;
  return Object.entries(by).map(([t, n]) => `${n} ${t === 'Colorless' ? 'more Energy of any type' : t + ' Energy'}`).join(' and '); }
const hpLeft = m => Math.max(0, m.s.hp - m.dmg);
const mons = p => [p.active, ...p.bench].filter(Boolean);
const foe = w => w === 'me' ? 'ai' : 'me';
const whose = w => w === 'me' ? 'Your' : 'The Rival’s';

/* ---------- reading card text ---------- */
// TCGdex writes Energy types as {G}, {R}, {W}…: read them as words, and show them as Energy symbols
const SYMT = {G: 'Grass', R: 'Fire', W: 'Water', L: 'Lightning', P: 'Psychic', F: 'Fighting', D: 'Darkness', M: 'Metal', Y: 'Fairy', C: 'Colorless', N: 'Dragon'};
const NORM = t => String(t || '').replace(/\{([GRWLPFDMYCN])\}/g, (m, c) => SYMT[c]).replace(/[’‘]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const NUMW = {a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, another: 1};
const num = x => { const s = String(x || '').toLowerCase().replace(/^up to /, '').replace(/ other$/, ''); return NUMW[s] ?? (parseInt(s, 10) || 0); };
const cap = s => s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s;
const PK = 'Pok[eé]mon', OPP = `(?:your opponent's Active ${PK}|the Defending ${PK})`, CN = '(Asleep|Burned|Confused|Paralyzed|Poisoned)';
const CK = {Asleep: 'slp', Burned: 'brn', Confused: 'cnf', Paralyzed: 'par', Poisoned: 'psn'};
const NOOP = () => ({k: 'noop'});
function parseText(text, rules){
  let t = ' ' + NORM(text) + ' '; const ops = [];
  for (const [re, f] of rules) t = t.replace(new RegExp(re, 'gi'), (...m) => { const o = f(m); if (!o) return m[0]; if (o.k !== 'noop') ops.push(o); return ' '; });
  return {ops, rest: t.replace(/[^A-Za-z0-9]+/g, ' ').trim()};
}
const PER = {selfEn: `each (?:basic )?Energy attached to this ${PK}`, selfDmg: `each damage counter on this ${PK}`, foeDmg: `each damage counter on ${OPP}`,
  myBench: `each of your Benched ${PK}`, foeBench: `each of your opponent's Benched ${PK}`, foeEn: `each Energy attached to ${OPP}`};
const TO = `(this ${PK}|1 of your ${PK}|your ${PK} in any way you like|1 of your Benched ${PK}|your Benched ${PK} in any way you like)`;
const ATT_RULES = [
  [String.raw`\(Don't apply Weakness and Resistance for Benched ${PK}\.\)`, NOOP],
  [String.raw`Then,? shuffle your deck\.`, NOOP],
  [String.raw`Flip a coin\. If tails, this attack does nothing\.`, () => ({k: 'coinFail'})],
  [String.raw`Flip a coin\. If heads, this attack does (\d+) more damage\.`, m => ({k: 'coinPlus', n: +m[1]})],
  [String.raw`Flip (\d+|two|three|four|five|six) coins\. This attack does (\d+) (more )?damage for each heads\.`, m => ({k: 'coins', c: num(m[1]), n: +m[2], more: !!m[3]})],
  [String.raw`Flip a coin until you get tails\. This attack does (\d+) (more )?damage for each heads\.`, m => ({k: 'coinsUntil', n: +m[1], more: !!m[2]})],
  [String.raw`(Flip a coin\. If heads, )?${OPP} is now ${CN}(?:(?:,| and|, and) ${CN})?(?:(?:,| and|, and) ${CN})?\.`, m => ({k: 'cond', coin: !!m[1], c: [m[2], m[3], m[4]].filter(Boolean).map(x => CK[cap(x)])})],
  ...Object.entries(PER).map(([what, re]) => [String.raw`This attack does (\d+) (more |less )?damage for ${re}\.`, m => ({k: 'per', what, n: +m[1], mode: m[2] ? m[2].trim() : 'times'})]),
  [String.raw`If ${OPP} (is a ${PK} ex|is a ${PK} V|is a ${PK} ex or ${PK} V|has any damage counters on it|is an Evolution ${PK}|is a Basic ${PK}|is ${CN}), this attack does (\d+) more damage\.`, m => ({k: 'ifFoe', c: m[1].toLowerCase(), n: +m[3]})],
  [String.raw`If this ${PK} has any damage counters on it, this attack does (\d+) more damage\.`, m => ({k: 'ifSelfDmg', n: +m[1]})],
  [String.raw`Heal (\d+) damage from this ${PK}\.`, m => ({k: 'heal', n: +m[1]})],
  [String.raw`Heal from this ${PK} the same amount of damage you did to ${OPP}\.`, () => ({k: 'drain'})],
  [String.raw`Discard (an|a|one|two|three|\d+|all) (?:(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy|basic) )?Energy(?: cards?)? from this ${PK}\.`, m => ({k: 'discardSelf', n: /all/i.test(m[1]) ? 99 : num(m[1]), t: m[2] && !/basic/i.test(m[2]) ? cap(m[2]) : ''})],
  [String.raw`This ${PK} also does (\d+) damage to itself\.`, m => ({k: 'recoil', n: +m[1]})],
  [String.raw`This attack (?:also )?does (\d+) damage to (1|2|one|two) of your opponent's Benched ${PK}\.`, m => ({k: 'snipe', n: +m[1], c: num(m[2])})],
  [String.raw`This attack does (\d+) damage to 1 of your opponent's ${PK}\.`, m => ({k: 'snipeAny', n: +m[1]})],
  [String.raw`This attack (?:also )?does (\d+) damage to each of your opponent's Benched ${PK}\.`, m => ({k: 'spread', n: +m[1]})],
  [String.raw`This attack (?:also )?does (\d+) damage to each of your Benched ${PK}\.`, m => ({k: 'selfSpread', n: +m[1]})],
  [String.raw`This attack does (\d+) damage to each of your opponent's ${PK}\.`, m => ({k: 'spreadAll', n: +m[1]})],
  [String.raw`Heal (\d+) damage from each of your (Basic )?${PK}\.`, m => ({k: 'healAll', n: +m[1], basic: !!m[2]})],
  [String.raw`Put (\d+) damage counters? on ${OPP}\.`, m => ({k: 'countersActive', n: +m[1]})],
  [String.raw`Put (\d+) damage counters? on (?:1 of )?your opponent's (?:Benched )?${PK}(?: in any way you like)?\.`, m => ({k: 'counters', n: +m[1]})],
  [String.raw`Draw (a|an|one|two|three|four|\d+) cards?\.`, m => ({k: 'draw', n: num(m[1])})],
  [String.raw`During your next turn, this ${PK} can't (attack|use attacks|use ([^.]{2,40}))\.`, m => ({k: 'noAtk', att: m[2] || ''})],
  [String.raw`Switch this ${PK} with 1 of your Benched ${PK}\.`, () => ({k: 'switchSelf'})],
  [String.raw`Your opponent switches their Active ${PK} with 1 of their Benched ${PK}\.`, () => ({k: 'forceSwitch'})],
  [String.raw`Switch out your opponent's Active ${PK} to the Bench\. \(Your opponent chooses the new Active ${PK}\.\)`, () => ({k: 'forceSwitch'})],
  [String.raw`Switch in 1 of your opponent's Benched ${PK} to the Active Spot\.`, () => ({k: 'gust'})],
  [String.raw`Search your deck for (a|an|up to \d+|\d+) Basic (?:(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) )?Energy(?: cards?)?,? and attach (?:it|them) to ${TO}\.`, m => ({k: 'enSearch', n: num(m[1]), t: cap(m[2] || ''), to: /^this/i.test(m[3]) ? 'self' : /Bench/i.test(m[3]) ? 'bench' : 'any'})],
  [String.raw`Attach (a|an|up to \d+|\d+) Basic (?:(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) )?Energy(?: cards?)? from your discard pile to ${TO}\.`, m => ({k: 'enDiscard', n: num(m[1]), t: cap(m[2] || ''), to: /^this/i.test(m[3]) ? 'self' : /Bench/i.test(m[3]) ? 'bench' : 'any'})],
  [String.raw`Search your deck for (a|up to \d+|\d+) Basic ${PK} and put (?:it|them) onto your Bench\.`, m => ({k: 'callBasics', n: num(m[1])})],
  [String.raw`(Flip a coin\. If heads, )?discard (?:an|a) Energy from ${OPP}\.`, m => ({k: 'stripEn', coin: !!m[1]})],
  [String.raw`Discard the top (card|\d+ cards) of your opponent's deck\.`, m => ({k: 'mill', n: num(m[1]) || 1})],
  [String.raw`This attack's damage isn't affected by Weakness or Resistance(?:, or by any effects on ${OPP})?\.`, () => ({k: 'noWR'})],
  [String.raw`This attack's damage isn't affected by any effects on ${OPP}\.`, NOOP],
  [String.raw`(Flip a coin\. If heads, )?during your opponent's next turn, ${OPP} can't (attack|retreat)\.`, m => ({k: 'foeLock', coin: !!m[1], what: m[2].toLowerCase() === 'retreat' ? 'ret' : 'atk'})],
  [String.raw`(Flip a coin\. If heads, )?during your opponent's next turn, this ${PK} takes (\d+) less damage from attacks(?: \(after applying Weakness and Resistance\))?\.`, m => ({k: 'shield', coin: !!m[1], n: +m[2]})],
  [String.raw`(Flip a coin\. If heads, )?(?:during your opponent's next turn, )?prevent all (?:damage from and effects of attacks|effects of attacks, including damage,|damage) done to this ${PK}(?: during your opponent's next turn)?\.`, m => ({k: 'protect', coin: !!m[1]})],
];
const ACT = `(if this ${PK} is in the Active Spot, )?`;
const AB_RULES = [
  [String.raw`Then,? shuffle your deck\.`, NOOP],
  [String.raw`You can't use more than 1 ([^.]{2,40}) Ability each turn\.`, () => ({k: 'one'})],
  [String.raw`Once during your turn, ${ACT}you may draw (a|an|one|two|three|\d+) cards?\.`, m => ({k: 'draw', act: !!m[1], n: num(m[2])})],
  [String.raw`Once during your turn, ${ACT}you may heal (\d+) damage from (each of your ${PK}|your Active ${PK}|1 of your ${PK}|this ${PK})\.`, m => ({k: 'heal', act: !!m[1], n: +m[2], to: /each/i.test(m[3]) ? 'all' : /Active/i.test(m[3]) ? 'active' : /this/i.test(m[3]) ? 'self' : 'one'})],
  [String.raw`Once during your turn, ${ACT}you may search your deck for (a|an|up to \d+) Basic (?:(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) )?Energy(?: cards?)?,? and attach (?:it|them) to this ${PK}\.`, m => ({k: 'accel', act: !!m[1], n: num(m[2]), t: cap(m[3] || '')})],
  [String.raw`This ${PK} takes (\d+) less damage from attacks(?: \(after applying Weakness and Resistance\))?\.`, m => ({k: 'tough', n: +m[1]})],
];
const TR_RULES = [
  [String.raw`^ ?Flip a coin\. If heads, `, () => ({k: 'coinGate'})],
  [String.raw`You can use this card only if you discard (\d+|another|2 other|two other) (?:other )?cards? from your hand\.`, m => ({k: 'cost', n: num(m[1].replace(/ other/i, '')) || 1})],
  [String.raw`Then,? shuffle your deck\.`, NOOP],
  [String.raw`\([^)]*Rule Box[^)]*\)`, NOOP],
  [String.raw`If you do, (?=draw)`, NOOP],
  [String.raw`Discard an Energy from (1 of your opponent's ${PK}|your opponent's Active ${PK})\.`, m => ({k: 'foeEn', any: /^1 of/i.test(m[1]), dest: 'discard'})],
  [String.raw`Put an Energy attached to your opponent's Active ${PK} on top of their deck\.`, () => ({k: 'foeEn', any: false, dest: 'deck'})],
  [String.raw`Heal (\d+) damage from each ${PK} \(both yours and your opponent's\)\.`, m => ({k: 'healBoth', n: +m[1]})],
  [String.raw`Heal (\d+) damage from your Active ${PK} that has (\d+) or more Energy attached\.`, m => ({k: 'heal', n: +m[1], active: true, minEn: +m[2]})],
  [String.raw`Search your deck for (a|an|up to \d+|\d+) (Basic (Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) Energy cards?|Basic (Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) Energy card or a Basic (Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) ${PK}|(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) ${PK}|${PK} that doesn't have a Rule Box|Mega Evolution ${PK} ex|Trainer card|Basic ${PK}, a Stage 1 ${PK}, and a Stage 2 ${PK})(?:, reveal (?:it|them),)? and put (?:it|them) into your hand\.`,
    m => { const w = m[2], t = cap(m[3] || m[4] || m[6] || ''); return {k: 'search', n: /Stage 2/.test(w) ? 3 : num(m[1]), upTo: /up to/i.test(m[1]), to: 'hand', t,
      what: /Stage 2/.test(w) ? 'dawn' : / or a /.test(w) ? 'enOrMon' : /Energy/.test(w) ? 'energy' : /Rule Box/.test(w) ? 'norule' : /^Mega/.test(w) ? 'mega' : /^Trainer/.test(w) ? 'Trainer' : 'mon'}; }],
  [String.raw`Attach (a|an|up to \d+|\d+) Basic (?:(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) )?Energy cards? from your discard pile to 1 of your (Benched )?(?:(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) )?${PK}\.`, m => ({k: 'trEnDiscard', n: num(m[1]), t: cap(m[2] || ''), bench: !!m[3], mt: cap(m[4] || '')})],
  [String.raw`Look at the top (\d+) cards of your deck and attach (a|an|up to \d+|\d+) Basic (?:(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) )?Energy cards? you find there to (your Benched (?:(Grass|Fire|Water|Lightning|Psychic|Fighting|Darkness|Metal|Fairy) )?${PK} in any way you like|1 of your ${PK})\. Shuffle the other cards back into your deck\.`,
    m => ({k: 'lookAttach', look: +m[1], n: num(m[2]), t: cap(m[3] || ''), bench: /Benched/i.test(m[4]), mt: cap(m[5] || '')})],
  [String.raw`Shuffle up to (\d+) Supporter cards from your discard pile into your deck\.`, m => ({k: 'palpad', n: +m[1]})],
  [String.raw`Shuffle up to (\d+) ${PK} from your discard pile into your deck\. If you shuffled any cards into your deck in this way, draw (\d+) cards\.`, m => ({k: 'rodMon', n: +m[1], d: +m[2]})],
  [String.raw`Your opponent reveals their hand, and you draw (a card|(\d+) cards) for each (Supporter card|${PK}) you find there\.`, m => ({k: 'peekDraw', per: +m[2] || 1, what: /Supporter/i.test(m[3]) ? 'Supporter' : 'mon'})],
  [String.raw`Discard your hand and draw (\d+) cards\.`, m => ({k: 'discardDraw', n: +m[1]})],
  [String.raw`Shuffle your hand into your deck\. Then, draw (\d+) cards\.(?: If you have exactly (\d+) Prize cards remaining, draw (\d+) cards instead\.)?`, m => ({k: 'shuffleDraw', n: +m[1], ifP: +m[2] || 0, n2: +m[3] || 0})],
  [String.raw`Each player shuffles their hand and puts it on the bottom of their deck\. If either player put any cards on the bottom of their deck in this way, each player draws a card for each of their remaining Prize cards\.`, () => ({k: 'iono'})],
  [String.raw`Each player shuffles their hand and puts it on the bottom of their deck\. (?:If either player put any cards on the bottom of their deck in this way, |Then, )you draw (\d+) cards, and your opponent draws (\d+) cards\.`, m => ({k: 'marnie', a: +m[1], b: +m[2]})],
  [String.raw`Each player shuffles their hand into their deck and draws (\d+) cards\.`, m => ({k: 'judge', n: +m[1]})],
  [String.raw`Switch in 1 of your opponent's Benched ${PK} to the Active Spot\.`, () => ({k: 'gust'})],
  [String.raw`Switch your Active ${PK} with 1 of your Benched ${PK}\.`, () => ({k: 'switch'})],
  [String.raw`Heal (\d+) damage from (1 of your ${PK}|your Active ${PK})\.`, m => ({k: 'heal', n: +m[1], active: /Active/i.test(m[2])})],
  [String.raw`Search your deck for (a|an|up to \d+|\d+) (Basic ${PK}|Evolution ${PK}|${PK}|Basic Energy cards?|Basic Energy|Supporter cards?|Item cards?)( with (\d+) HP or less)?(?:, reveal (?:it|them),)? and put (?:it|them) (into your hand|onto your Bench)\.`,
    m => ({k: 'search', n: num(m[1]), upTo: /up to/i.test(m[1]), what: /^Basic P/i.test(m[2]) ? 'basic' : /^Evolution/i.test(m[2]) ? 'evo' : /Energy/i.test(m[2]) ? 'energy' : /Supporter/i.test(m[2]) ? 'Supporter' : /Item/i.test(m[2]) ? 'Item' : 'mon', hp: +m[4] || 0, to: /Bench/i.test(m[5]) ? 'bench' : 'hand'})],
  [String.raw`Look at the top (\d+) cards of your deck\. You may reveal a (${PK}|Supporter card|Item card) you find there and put it into your hand\. Shuffle the other cards back into your deck\.`, m => ({k: 'look', n: +m[1], what: /Supporter/i.test(m[2]) ? 'Supporter' : /Item/i.test(m[2]) ? 'Item' : 'mon'})],
  [String.raw`Put up to (\d+) Basic Energy cards from your discard pile into your hand\.`, m => ({k: 'retrieve', n: +m[1]})],
  [String.raw`Put a ${PK} or a Basic Energy card from your discard pile into your hand\.`, () => ({k: 'stretch'})],
  [String.raw`Shuffle up to (\d+) in any combination of ${PK} and Basic Energy cards from your discard pile into your deck\.`, m => ({k: 'rod', n: +m[1]})],
  [String.raw`Move a Basic Energy from 1 of your ${PK} to another of your ${PK}\.`, () => ({k: 'enMove'})],
  [String.raw`Draw cards until you have (\d+) cards in your hand\.`, m => ({k: 'drawTo', n: +m[1]})],
  [String.raw`Draw (a|an|one|two|three|four|\d+) cards?\.`, m => ({k: 'draw', n: num(m[1])})],
];
const fxMemo = new Map();
function memo(kind, text, rules){ const key = kind + '|' + text; if (!fxMemo.has(key)) fxMemo.set(key, parseText(text, rules)); return fxMemo.get(key); }
const attFx = att => { const f = memo('a', att.effect || '', ATT_RULES), base = String(att.damage || '');
  // "30+" and "20×" need a rule that says what to add or multiply; without one only the printed number counts
  const needsRule = /[+×x\-]$/.test(base) && !f.ops.some(o => ['coinPlus', 'coins', 'coinsUntil', 'per', 'ifFoe', 'ifSelfDmg'].includes(o.k));
  return {ops: f.ops, ok: !f.rest && !needsRule}; };
const abFx = ab => { const f = memo('b', ab.effect || '', AB_RULES); return {ops: f.ops, ok: !f.rest && f.ops.some(o => o.k !== 'one')}; };
function trFx(s){
  if (!s || s.cat !== 'Trainer' || !['Item', 'Supporter'].includes(s.trainer)) return null;
  if (s.name === 'Rare Candy') return {ops: [{k: 'candy'}]};
  const f = memo('t', s.text || '', TR_RULES); return !f.rest && f.ops.length ? {ops: f.ops} : null;
}
const fxTypes = f => [...new Set(f.ops.flatMap(o => [o.t, o.mt]).filter(Boolean))];
function trKind(f){ const k = f.ops.map(o => o.k);
  if (k.includes('foeEn')) return 'disrupt'; if (k.includes('healBoth')) return 'heal'; if (k.some(x => ['trEnDiscard', 'lookAttach'].includes(x))) return 'energy';
  if (k.some(x => ['palpad', 'rodMon'].includes(x))) return 'recover'; if (k.includes('peekDraw')) return 'draw';
  if (k.includes('candy')) return 'candy'; if (k.includes('gust')) return 'gust'; if (k.includes('switch')) return 'switch'; if (k.includes('heal')) return 'heal';
  if (k.some(x => ['discardDraw', 'shuffleDraw', 'iono', 'marnie', 'judge', 'draw', 'drawTo'].includes(x))) return 'draw';
  const s = f.ops.find(o => o.k === 'search' || o.k === 'look'); if (s) return s.what === 'energy' ? 'energy' : s.to === 'bench' || (s.what === 'basic' && !s.t) ? 'bench' : 'find';
  if (k.some(x => ['retrieve', 'stretch', 'rod'].includes(x))) return 'recover'; if (k.includes('enMove')) return 'energy'; return 'other'; }

/* ---------- card data ---------- */
const engCodes = () => P.ORDER.filter(k => { const S = SETS()[k]; return S && !S.temp && !S.tcg && !/^Japanese /.test(S.name); });
async function fetchSet(code, nums){
  for (let i = 0; i < nums.length; i += 30){
    const part = nums.slice(i, i + 30);
    const r = await fetch('/api/battle?code=' + encodeURIComponent(code) + '&nums=' + part.join(','), {credentials: 'same-origin'});
    if (r.status === 404 || r.status === 400){ part.forEach(n => bt.miss.add(K(code, n))); continue; }
    if (!r.ok) throw new Error('battle ' + r.status);
    const j = await r.json();
    for (const n of part){ const c = j.cards && j.cards[n];
      if (c && ((c.cat === 'Pokemon' && c.hp > 0 && c.attacks && c.attacks.length) || c.cat === 'Trainer')) bt.stats[K(code, n)] = c; else bt.miss.add(K(code, n)); }
  }
}
async function fetchMany(want){
  const by = {}; for (const x of want) (by[x.code] || (by[x.code] = [])).push(x.num);
  const jobs = Object.entries(by); let fails = 0;
  for (let i = 0; i < jobs.length; i += 4) await Promise.all(jobs.slice(i, i + 4).map(([code, nums]) => fetchSet(code, nums).catch(() => { fails++; })));
  save(); if (fails && fails === jobs.length) throw new Error('battle data');
}
const ERA = {'Mega Evolution': 0, 'Scarlet & Violet': 1, 'Sword & Shield': 2, 'Sun & Moon': 3, 'XY': 4, 'Black & White': 5};
function ownedMons(){
  const out = [];
  for (const code of engCodes()){ const o = owned[code]; if (!o || !o.c) continue;
    for (const k in o.c){ const n = +k, copies = Object.values(o.c[k] || {}).reduce((a, v) => a + (+v || 0), 0), c = cardOf(code, n);
      if (copies > 0 && c && c.d != null) out.push({key: K(code, n), code, num: n, copies}); } }
  return out;
}
async function rivalPool(){
  const have = Object.values(bt.stats).filter(isMon).length; if (have >= 600) return;
  const wide = engCodes().filter(k => SETS()[k].printed >= 60 && !/McDonald|Trainer Kit/.test(SETS()[k].name));
  const sets = shuffle((have < 50 ? RIVAL : wide).filter(k => SETS()[k])).slice(0, have < 50 ? 3 : 2), want = [];
  for (const code of sets){ const S = SETS()[code];
    for (const c of shuffle(S.cards.filter(c => c.d != null && c.num <= S.printed && !bt.stats[K(code, c.num)] && !bt.miss.has(K(code, c.num)))).slice(0, 30)) want.push({code, num: c.num}); }
  await fetchMany(want);
}
const entry = key => { const s = bt.stats[key], i = key.lastIndexOf('|'), code = key.slice(0, i); return s && SETS()[code] ? {key, code, num: +key.slice(i + 1), s, copies: 4} : null; };
const poolMons = () => Object.keys(bt.stats).map(entry).filter(x => x && isMon(x.s) && x.s.attacks && x.s.attacks.length);
const poolTrainers = () => Object.keys(bt.stats).map(entry).filter(x => x && x.s.cat === 'Trainer').map(x => ({...x, fx: trFx(x.s)})).filter(x => x.fx);
function typeCounts(pool){ const n = {}; for (const x of pool){ const t = x.s.types[0]; if (t && t !== 'Colorless') n[t] = (n[t] || 0) + 1; } return n; }
// "any cards": every English set this site knows. Two sets are read on the first full-rules deck, then one more with each new deck
// or match (up to MAXSETS); during a match the next set is read quietly in the background.
const MAXSETS = 16;
async function ensureFull(quiet){
  const codes = engCodes().filter(k => SETS()[k].printed >= 60 && !/McDonald|Trainer Kit/.test(SETS()[k].name));
  const want = bt.sets.length < 2 ? 2 - bt.sets.length : bt.sets.length < MAXSETS ? 1 : 0;
  if (quiet && (bt.sets.length < 2 || !want)) return;
  const ranked = codes.filter(k => !bt.sets.includes(k)).map(k => ({k, r: (ERA[P.eraOf(k)] ?? 6) + Math.random() * 4})).sort((a, b) => a.r - b.r).map(o => o.k);
  for (const code of ranked.slice(0, want)){ const S = SETS()[code];
    if (!quiet){ bt.loading = `Reading every card in ${S.name}…`; render(); }
    const nums = S.cards.filter(c => c.num <= S.printed && !/ Energy$/.test(c.name) && !bt.stats[K(code, c.num)] && !bt.miss.has(K(code, c.num))).map(c => c.num);
    await fetchMany(nums.map(num => ({code, num}))); if (!bt.sets.includes(code)) bt.sets.push(code); save(); }
  await fetchStaples(STAPLES); await fetchStaples(EXTRA_TR);
}
// look up Trainer cards by name (newest English printing first) and read the ones not read yet
async function fetchStaples(names){
  const st = [];
  for (const name of names){
    const hits = []; for (const code of engCodes()){ const S = SETS()[code]; for (const c of S.cards) if (c.name === name && c.num <= S.printed) hits.push({code, num: c.num, r: ERA[P.eraOf(code)] ?? 6}); }
    hits.sort((a, b) => a.r - b.r); const h = hits[0];
    if (h && !Object.keys(bt.stats).some(k => bt.stats[k].name === name) && !bt.miss.has(K(h.code, h.num))) st.push(h);
  }
  if (st.length){ if (!bt.g){ bt.loading = 'Reading the Trainer cards…'; render(); } await fetchMany(st); }
}

/* ---------- deck building ---------- */
function energyFor(list, n, type){
  const need = {}; for (const x of list) if (isMon(x.s)) for (const a of x.s.attacks) for (const c of a.cost) if (EN_TYPES.includes(c)) need[c] = (need[c] || 0) + 1;
  let top = Object.entries(need).sort((a, b) => b[1] - a[1]).slice(0, 2);
  if (!top.length) top = [[EN_TYPES.includes(type) ? type : 'Water', 1]];
  if (top.length === 2 && top[1][1] < top[0][1] / 4) top = [top[0]];
  const out = []; if (top.length === 1) for (let i = 0; i < n; i++) out.push(top[0][0]);
  else { const a = Math.max(Math.ceil(n * .4), Math.min(Math.floor(n * .65), Math.round(n * top[0][1] / (top[0][1] + top[1][1])))); for (let i = 0; i < n; i++) out.push(i < a ? top[0][0] : top[1][0]); }
  return out;
}
// Learner: 10 Pokémon of one type (plus Colorless), evolution lines kept together, 3 simple Trainers, then Energy to make 20
function buildLearn(pool, type, target){
  const cand = pool.filter(x => x.s.attacks.length), counts = typeCounts(cand);
  if (type === 'auto' || !counts[type]){ const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 3); type = top.length ? top[Math.floor(Math.random() * top.length)][0] : 'Colorless'; }
  const score = x => (target ? -Math.abs(power(x.s) - target) + Math.random() * 60 : power(x.s) + Math.random() * 90) - (isRecent(x.s.name) ? 70 : 0);
  const mine = x => x.s.types.includes(type) || x.s.types.includes('Colorless');
  const deck = [], names = () => new Set(deck.map(x => x.s.name.toLowerCase()));
  const add = x => { if (deck.length >= 10 || deck.filter(y => y.key === x.key).length >= Math.min(x.copies || 1, 2)) return false; deck.push(x); return true; };
  const evos = list => { for (let pass = 0; pass < 2; pass++) for (const x of list) if (!isBasic(x.s) && x.s.from && names().has(x.s.from.toLowerCase())){ add(x); add(x); } };
  const main = cand.filter(mine).sort((a, b) => score(b) - score(a));
  for (const x of main) if (isBasic(x.s) && deck.length < 7){ add(x); if (deck.length < 7) add(x); }
  evos(main);
  for (const x of main) if (isBasic(x.s)) add(x);
  const rest = cand.filter(x => !mine(x)).sort((a, b) => score(b) - score(a));
  for (const x of rest) if (isBasic(x.s) && deck.length < 10) add(x);
  evos(cand.slice().sort((a, b) => score(b) - score(a)));
  deck.sort((a, b) => (isBasic(b.s) - isBasic(a.s)) || a.s.name.localeCompare(b.s.name));
  const trs = learnTrainers();
  return {type, mons: deck, trs, energy: energyFor(deck, 20 - deck.length - trs.length, type)};
}
function learnTrainers(){ const out = [], all = poolTrainers();
  for (const name of LEARN_TR){ const t = all.find(x => x.s.name === name); if (!t) continue;
    if (name === 'Cheren' || name === 'Hop'){ if (out.some(x => x.s.trainer === 'Supporter')) continue; out.push(t); } else out.push(t); }
  return out.slice(0, 3); }
// Full rules: 60 cards, at most 4 with the same name (Basic Energy excepted): 2–3 evolution lines, about 26–30 Trainers, Energy for the rest
function lines(pool){
  const by = {}; for (const x of pool) (by[x.s.name.toLowerCase()] || (by[x.s.name.toLowerCase()] = [])).push(x);
  const best = l => l && l.length ? l.slice().sort((a, b) => power(b.s) - power(a.s) + (Math.random() - .5) * 40)[0] : null;
  const kids = name => pool.filter(x => !isBasic(x.s) && x.s.from && x.s.from.toLowerCase() === name.toLowerCase());
  const out = [];
  for (const [name, l] of Object.entries(by)){ const b = best(l.filter(x => isBasic(x.s))); if (!b) continue;
    const s1 = best(kids(b.s.name)), s2 = s1 ? best(kids(s1.s.name)) : null, top = s2 || s1 || b;
    out.push({b, s1, s2, type: top.s.types[0] || 'Colorless', score: power(top.s) * (prize(top.s) > 1 ? 1.1 : 1) + Math.random() * 90 - (isRecent(b.s.name) ? 150 : 0)}); }
  return out;
}
function buildFull(pool, trs, type, avoid, level){
  const L = lines(pool), counts = {}; for (const l of L) if (l.type !== 'Colorless' && (l.s1 || prize(l.b.s) > 1 || power(l.b.s) > 150)) counts[l.type] = (counts[l.type] || 0) + 1;
  if (type === 'auto' || !counts[type]){ const opts = Object.entries(counts).filter(([t, n]) => n >= 2 && t !== avoid).sort((a, b) => b[1] - a[1]).slice(0, 4);
    type = opts.length ? opts[Math.floor(Math.random() * opts.length)][0] : Object.keys(counts)[0] || 'Colorless'; }
  // Easy picks the weaker lines of its type; Hard the strongest; Normal shuffles the best few, so decks vary
  let mine = L.filter(l => l.type === type).sort((a, b) => b.score - a.score);
  if (level === 'easy') mine.reverse(); else if (level !== 'hard') mine = [...shuffle(mine.slice(0, 5)), ...mine.slice(5)];
  const list = [];
  const cnt = name => list.filter(x => x.s.name === name).length;
  const put = (x, n) => { for (let i = 0; i < n && cnt(x.s.name) < 4; i++) list.push(x); };
  let candy = false;
  for (const l of mine){ const n = list.length; if (n >= 15 || mine.indexOf(l) >= 3) break;
    if (l.s2){ put(l.b, 4); put(l.s1, 2); put(l.s2, 3); candy = true; }
    else if (l.s1){ put(l.b, 4); put(l.s1, 3); }
    else put(l.b, prize(l.b.s) > 1 ? 3 : 2); }
  // a couple of Colorless or off-type Basics that attack for any Energy, if the deck is short on Pokémon
  for (const l of L.filter(l => l.type === 'Colorless' && !l.s1).sort((a, b) => b.score - a.score)) if (list.length < 13) put(l.b, 2);
  if (!list.some(x => isBasic(x.s))) return null;
  const nEnergy = list.length >= 16 ? 12 : 13;
  // v22.6: each role is filled from every Trainer the engine can play, not only the staples. Staples still lead (a real deck runs
  // Professor's Research and Ultra Ball), but only Professor's Research takes 4 copies and the next five 3; the rest take 1–2, so more different cards make it in.
  // Trainers tied to an Energy type (Firebreather, Wondrous Patch) only go in decks of that type; ones in the last few decks score lower.
  const plan = [['draw', 8, 4], ['find', 4, 4], ['bench', 3, 3], ['gust', 2, 2], ['switch', 2, 2], ['heal', 2, 2], ['recover', 2, 2], ['energy', 2, 2], ['disrupt', 2, 2], ['candy', candy ? 3 : 0, 4]];
  const tByName = {}; for (const t of shuffle(trs.slice())) if (!tByName[t.s.name]) tByName[t.s.name] = t;
  const tAll = Object.values(tByName).filter(t => fxTypes(t.fx).every(x => x === type)), tl = [], recentTr = bt.recentTr || [];
  const tcnt = name => tl.filter(x => x.s.name === name).length;
  const cap2 = (t, per) => { const i = STAPLES.indexOf(t.s.name); return i === 0 ? per : i > 0 && i < 6 ? Math.min(per, 3) : Math.min(per, 2); };
  for (const [kind, want, per] of plan){ let got = 0;
    const pref = t => { const i = STAPLES.indexOf(t.s.name); return (i < 0 ? 14 : i * .6) + (kind === 'find' && t.s.trainer === 'Supporter' ? 12 : 0) + (recentTr.includes(t.s.name) ? 9 : 0) + Math.random() * 16; };
    for (const t of tAll.filter(t => trKind(t.fx) === kind).map(t => [pref(t), t]).sort((a, b) => a[0] - b[0]).map(x => x[1])){
      while (got < want && tcnt(t.s.name) < (t.s.name === 'Rare Candy' ? per : cap2(t, per))){ tl.push(t); got++; } if (got >= want) break; } }
  let room = 60 - list.length - nEnergy - tl.length;
  const fill = shuffle(tAll.filter(t => ['draw', 'find', 'bench', 'switch', 'heal', 'recover', 'energy', 'disrupt', 'gust'].includes(trKind(t.fx))));
  for (const most of [1, 2, 3, 4]) for (const t of fill) if (room > 0 && tcnt(t.s.name) < most && (most <= 2 || STAPLES.indexOf(t.s.name) >= 0)){ tl.push(t); room--; }
  const all = [...list, ...tl];
  const energy = energyFor(list, 60 - all.length, type);
  all.sort((a, b) => (isMon(b.s) - isMon(a.s)) || (isMon(a.s) ? (isBasic(b.s) - isBasic(a.s)) : 0) || a.s.name.localeCompare(b.s.name));
  return {type, list: all, energy};
}
function saveDecks(){
  prefs.btDeck = bt.deck ? {type: bt.deck.type, keys: bt.deck.mons.map(x => x.key), trs: (bt.deck.trs || []).map(x => x.key), energy: bt.deck.energy, borrowed: !!bt.deck.borrowed} : null;
  prefs.btFull = bt.full ? {type: bt.full.type, keys: bt.full.list.map(x => x.key), energy: bt.full.energy} : null; P.savePrefs();
}
function restoreDecks(){
  // a Learner deck saved before v22 (no Trainers) is not restored, so it gets rebuilt
  const d = prefs.btDeck; if (!bt.deck && d && d.keys && d.trs){ const m = d.keys.map(entry); if (m.length && m.every(Boolean)){ const tr = (d.trs || []).map(entry).filter(Boolean).map(x => ({...x, fx: trFx(x.s)})).filter(x => x.fx); bt.deck = {type: d.type, mons: m, trs: tr, energy: d.energy, borrowed: d.borrowed}; } }
  const f = prefs.btFull; if (!bt.full && f && f.keys){ const l = f.keys.map(entry); if (l.length && l.every(Boolean)) bt.full = {type: f.type, list: l.map(x => x.s.cat === 'Trainer' ? {...x, fx: trFx(x.s)} : x), energy: f.energy}; }
}
async function makeLearn(any){
  bt.loading = 'Reading your binder…'; bt.err = ''; render();
  try {
    let pool;
    if (any){ bt.loading = 'Gathering cards…'; render(); await rivalPool(); pool = poolMons(); }
    else {
      const own = ownedMons();
      const todo = own.filter(x => !bt.stats[x.key] && !bt.miss.has(x.key)).map(x => ({x, r: (ERA[P.eraOf(x.code)] ?? 7) + Math.random() * 1.5})).sort((a, b) => a.r - b.r).slice(0, 60).map(o => o.x);
      if (todo.length){ bt.loading = `Looking up HP and attacks for ${todo.length} of your cards…`; render(); await fetchMany(todo); }
      pool = own.filter(x => bt.stats[x.key] && isMon(bt.stats[x.key])).map(x => ({...x, s: bt.stats[x.key]}));
      if (pool.length < 6 || pool.filter(x => isBasic(x.s)).length < 3){
        bt.deck = null; saveDecks();
        bt.err = `Only ${pool.length} of your Pokémon cards have English game data so far, and a deck needs at least 6 (3 of them Basic). Japanese cards sit out because their attack text is in Japanese. You can use any cards instead.`;
        bt.loading = ''; render(); return;
      }
    }
    try { await fetchStaples(LEARN_TR); } catch { /* the deck works without Trainers */ }
    bt.deck = {...buildLearn(pool, bt.type), borrowed: !!any}; noteRecent(bt.deck.mons); saveDecks();
  } catch { bt.err = 'The card database didn’t answer, so the deck couldn’t be built. Try again in a minute.'; }
  bt.loading = ''; render();
}
async function makeFull(){
  bt.loading = 'Gathering cards…'; bt.err = ''; render();
  try {
    await ensureFull();
    const d = buildFull(poolMons(), poolTrainers(), bt.ftype);
    if (!d) throw new Error('no deck');
    bt.full = d; noteRecent(d.list); saveDecks();
  } catch { bt.err = 'The card database didn’t answer, so the deck couldn’t be built. Try again in a minute.'; }
  bt.loading = ''; render();
}
function oppLearn(tut){
  const myKeys = new Set(bt.deck.mons.map(x => x.key)), myT = bt.deck.type, pool = poolMons().filter(x => !myKeys.has(x.key));
  const L = lvl(), pw = bt.deck.mons.map(x => power(x.s)).sort((a, b) => a - b), target = pw[Math.floor(pw.length / 2)] * (tut ? .85 : L === 'easy' ? .82 : L === 'hard' ? 1.18 : 1);
  let opts = Object.entries(typeCounts(pool)).filter(([, n]) => n >= 6).map(([t]) => t);
  if (opts.length > 1) opts = opts.filter(t => t !== myT);
  let type = 'auto';
  if (opts.length){
    // the guided match and Easy pick a Rival type that is weak to yours; Hard one that yours is weak to
    const strong = t => bt.deck.mons.filter(x => (x.s.weak || []).some(w => w.type === t)).length;
    if (!tut && L === 'hard'){ opts.sort((a, b) => strong(b) - strong(a) + (Math.random() - .5)); type = opts[0]; }
    else if (tut || L === 'easy'){ const weak = t => { const l = pool.filter(x => x.s.types[0] === t); return l.filter(x => (x.s.weak || []).some(w => w.type === myT)).length / (l.length || 1); };
      opts.sort((a, b) => weak(b) - weak(a)); type = opts[0]; }
    else type = opts[Math.floor(Math.random() * opts.length)];
  }
  return buildLearn(pool, type, target);
}

/* ---------- the match: state ---------- */
let uid = 1;
const newMon = x => ({uid: uid++, kind: 'mon', code: x.code, num: x.num, s: x.s, dmg: 0, en: [], inPlay: 0, evoTurn: -1, under: [], cond: {}, lock: {}, noAtk: null, shield: null, protect: 0});
const newCard = x => isMon(x.s) ? newMon(x) : {uid: uid++, kind: 'trainer', code: x.code, num: x.num, s: x.s, fx: x.fx || trFx(x.s)};
const newEnergy = t => ({uid: uid++, kind: 'energy', t});
function makeSide(d, R){ const cards = (R.full ? d.list : [...d.mons, ...(d.trs || [])]).map(newCard); for (const t of d.energy) cards.push(newEnergy(t));
  return {deck: shuffle(cards), hand: [], active: null, bench: [], discard: [], prizes: [], pts: 0, energyDone: false, retreated: false, supDone: false, mull: 0, abUsed: {}}; }
function draw(p, n){ let got = 0; while (n-- > 0 && p.deck.length){ p.hand.push(p.deck.shift()); got++; } return got; }
function opening(p, R, stack){
  for (;;){ draw(p, R.hand); if (p.hand.some(c => c.kind === 'mon' && isBasic(c.s))) break; p.deck.push(...p.hand); p.hand = []; shuffle(p.deck); p.mull++; if (p.mull > 30) break; }
  if (stack && !p.hand.some(c => c.kind === 'energy')){ // guided match: the first hand always has an Energy to practise with
    const ei = p.deck.findIndex(c => c.kind === 'energy'); let hi = p.hand.findIndex(c => !(c.kind === 'mon' && isBasic(c.s)));
    if (hi < 0 && p.hand.length > 1) hi = p.hand.length - 1;
    if (ei >= 0 && hi >= 0){ const out = p.hand.splice(hi, 1)[0]; p.hand.push(p.deck.splice(ei, 1)[0]); p.deck.push(out); shuffle(p.deck); }
  }
}
const cardName = c => c.kind === 'energy' ? `a ${c.t} Energy` : c.s.name;
function findMon(id){ const g = bt.g; for (const w of ['me', 'ai']) for (const m of mons(g[w])) if (m.uid === id) return {m, w}; return null; }
function log(who, t){ const g = bt.g; if (!g) return; g.log.unshift({who, t}); if (g.log.length > 60) g.log.pop(); }
function say(t){ if (bt.g){ bt.g.flash = t; bt.g.flashWarn = true; } render(); }
function teach(key, t){ const g = bt.g; if (g.seen[key]) return; g.seen[key] = 1; if (bt.hints){ g.flash = t; g.flashWarn = false; } }
const dead = g => g.over || bt.g !== g;
const remaining = w => { const g = bt.g; return g.R.full ? g[w].prizes.length : g.R.win - g[w].pts; };
const won = w => remaining(w) <= 0;
function take(w, n){ const g = bt.g, p = g[w];
  if (!g.R.full){ p.pts += n; return; }
  const got = []; for (let i = 0; i < n && p.prizes.length; i++){ const c = p.prizes.shift(); p.hand.push(c); got.push(c); } return got; }
function toBench(m){ m.cond = {}; m.lock = {}; m.shield = null; m.protect = 0; m.noAtk = null; }
function swapActive(p, m){ const i = p.bench.indexOf(m); if (i < 0) return; const a = p.active; p.bench[i] = a; p.active = m; if (a) toBench(a); }
function applyCond(m, list){ const g = bt.g; for (const c of list){ if (c === 'psn' || c === 'brn') m.cond[c] = true; else { m.cond.rot = c; if (c === 'par') m.cond.parT = g.turn; } } }
const condText = m => Object.keys(COND).filter(k => m.cond[k] || m.cond.rot === k).map(k => COND[k][1]);

// the player's own choices: pick Pokémon in play, or cards from a list
function target(who, o){
  if (!o.list.length) return Promise.resolve(null);
  if (who === 'ai') return Promise.resolve(o.ai ? o.ai(o.list) : o.list[0]);
  return new Promise(res => { bt.g.need = {...o, uids: new Set(o.list.map(m => m.uid)), res}; render(); });
}
function choose(who, o){
  if (!o.cards.length) return Promise.resolve([]);
  if (who === 'ai') return Promise.resolve((o.ai ? o.ai(o.cards) : o.cards.map((c, i) => i)).slice(0, o.max));
  return new Promise(res => { bt.g.pick = {...o, sel: new Set(), res}; render(); });
}

/* ---------- damage ---------- */
function wr(dmg, a, d){
  const notes = []; if (!dmg || !d) return {d: dmg, notes};
  const w = (d.s.weak || []).find(x => a.s.types.includes(x.type));
  if (w){ const v = String(w.value || '×2'), n = parseInt(v.replace(/[^\d]/g, ''), 10) || 2; dmg = v.includes('+') ? dmg + n : dmg * n; notes.push('weak'); }
  const r = (d.s.resist || []).find(x => a.s.types.includes(x.type));
  if (r){ dmg = Math.max(0, dmg - (parseInt(String(r.value).replace(/[^\d]/g, ''), 10) || 30)); notes.push('resist'); }
  return {d: dmg, notes};
}
function perCount(what, a, d, p, o){ return what === 'selfEn' ? a.en.length : what === 'selfDmg' ? a.dmg / 10 : what === 'foeDmg' ? (d ? d.dmg / 10 : 0) : what === 'myBench' ? p.bench.length : what === 'foeBench' ? o.bench.length : what === 'foeEn' ? (d ? d.en.length : 0) : 0; }
function foeIs(c, d){ if (!d) return false; const n = d.s.name || '';
  if (/ex or .*V$/.test(c)) return /\b(ex|V)$/.test(n); if (/ ex$/.test(c)) return /\bex$/i.test(n); if (/ v$/.test(c)) return /\bV$/.test(n);
  if (/damage counters/.test(c)) return d.dmg > 0; if (/evolution/.test(c)) return !isBasic(d.s); if (/basic/.test(c)) return isBasic(d.s);
  const k = Object.entries(CK).find(([word]) => c.includes(word.toLowerCase())); return k ? (d.cond[k[1]] || d.cond.rot === k[1]) : false; }
const tough = m => { const g = bt.g; if (!g.R.full) return 0; let n = 0; for (const ab of m.s.abilities || []){ const f = abFx(ab); if (f.ok) for (const o of f.ops) if (o.k === 'tough') n += o.n; } return n; };
// what an attack would do, with coin flips counted as their average (for the coach and the computer)
function estimate(who, m, att, d){
  const g = bt.g, p = g[who], o = g[foe(who)], full = g.R.full, F = full ? attFx(att) : {ops: []};
  let dmg = dmgNum(att);
  for (const op of F.ops){
    if (op.k === 'coinFail') dmg *= .5;
    if (op.k === 'coinPlus') dmg += op.n / 2;
    if (op.k === 'coins') dmg = op.more ? dmg + op.n * op.c / 2 : op.n * op.c / 2;
    if (op.k === 'coinsUntil') dmg = op.more ? dmg + op.n : op.n;
    if (op.k === 'per'){ const c = perCount(op.what, m, d, p, o); dmg = op.mode === 'times' ? op.n * c : op.mode === 'more' ? dmg + op.n * c : Math.max(0, dmg - op.n * c); }
    if (op.k === 'ifFoe' && foeIs(op.c, d)) dmg += op.n;
    if (op.k === 'ifSelfDmg' && m.dmg > 0) dmg += op.n;
  }
  const r = F.ops.some(x => x.k === 'noWR') ? {d: dmg, notes: []} : wr(Math.round(dmg), m, d);
  let out = r.d;
  if (d && full){ out = Math.max(0, out - tough(d)); if (d.shield && d.shield.turn === g.turn + (who === g.who ? 0 : 1)) out = Math.max(0, out - d.shield.n); if (d.protect === g.turn) out = 0; }
  const extra = F.ops.reduce((n, x) => n + (x.k === 'countersActive' ? x.n * 10 : 0), 0);
  return {d: Math.round(out + extra), base: dmgNum(att), notes: r.notes, ko: d && out + extra >= hpLeft(d)};
}
function attackBlock(who, m, att){
  const g = bt.g; if (!m) return 'No Pokémon';
  if (g.turn === 1) return 'No attacking on the first turn';
  if (!canPay(att, m)) return 'Needs ' + needText(att, m);
  if (g.R.full){
    if (m.cond.rot === 'slp') return 'Asleep: it can’t attack';
    if (m.cond.rot === 'par') return 'Paralyzed: it can’t attack';
    if (m.lock.atk === g.turn) return 'It can’t attack this turn (an attack said so)';
    if (m.noAtk && m.noAtk.turn === g.turn && (!m.noAtk.att || String(m.noAtk.att).toLowerCase() === att.name.toLowerCase())) return 'It can’t use this attack this turn';
  }
  return '';
}
function bestAttack(who, m, d, gentle){
  if (!m || !d) return null; let best = null;
  m.s.attacks.forEach((att, i) => { if (attackBlock(who, m, att)) return; const r = estimate(who, m, att, d);
    const sc = r.d + (r.ko ? 1000 : 0);
    if (r.d <= 0 && !(bt.g.R.full && attFx(att).ops.length)) return;
    if (!best || (gentle ? r.d > 0 && r.d < best.d : sc > best.sc)) best = {i, att, sc, ...r}; });
  return best;
}
const canRetreat = (p, m) => { const g = bt.g; return m && p.bench.length && !p.retreated && m.en.length >= (m.s.retreat || 0) && !(g.R.full && (m.cond.rot === 'slp' || m.cond.rot === 'par' || m.lock.ret === g.turn)); };

/* ---------- the match: flow ---------- */
async function beginMatch(tut){
  const full = bt.mode === 'full', R = full ? FULL : LEARN, mine = full ? bt.full : bt.deck;
  if (!mine) return;
  bt.loading = 'Finding you a rival…'; bt.err = ''; render();
  let opp = null;
  try { if (full){ if (bt.sets.length < 2) await ensureFull(); } else await rivalPool(); } catch { /* a smaller pool still works */ }
  bt.loading = '';
  opp = full ? buildFull(poolMons(), poolTrainers(), 'auto', mine.type, lvl()) : oppLearn(tut);
  const oppMons = opp ? (full ? opp.list.filter(x => isMon(x.s)) : opp.mons) : [];
  if (!opp || oppMons.length < 6 || !oppMons.some(x => isBasic(x.s))){ bt.err = 'The card database didn’t answer, so there’s no rival deck yet. Try again in a minute.'; render(); return; }
  bt.opp = opp; noteRecent(full ? opp.list : opp.mons);
  if (full) ensureFull(true).catch(() => {}); // the next set is read in the background, for the next deck
  const me = makeSide(mine, R), ai = makeSide(opp, R);
  opening(me, R, tut && !full); opening(ai, R, false);
  const g = bt.g = {R, me, ai, myType: mine.type, aiType: opp.type, turn: 0, who: null, first: tut ? 'me' : (flip() ? 'me' : 'ai'), phase: 'setup', sel: null, need: null, pick: null, zoom: null, log: [], tut: tut && !full, fx: [], over: null, seen: {}, flash: '', look: null, busy: false};
  // the Rival sets up: its strongest Basic in front, more on the Bench
  const basics = ai.hand.filter(c => c.kind === 'mon' && isBasic(c.s)).sort((a, b) => power(b.s) - power(a.s));
  ai.active = basics[0]; for (const c of basics.slice(1, full ? 1 + R.bench : 3)) ai.bench.push(c);
  ai.hand = ai.hand.filter(c => c !== ai.active && !ai.bench.includes(c));
  log('sys', `New ${full ? 'full-rules ' : ''}match: your ${typeName(mine.type)} deck against the Rival’s ${typeName(opp.type)} deck.`);
  if (me.mull) log('sys', `Your first hand had no Basic Pokémon, so it was shuffled back and redrawn${me.mull > 1 ? ' ' + me.mull + ' times' : ''} (a mulligan).`);
  if (full){
    if (ai.mull > me.mull){ const n = draw(me, ai.mull - me.mull); log('me', `The Rival took ${ai.mull} mulligan${ai.mull > 1 ? 's' : ''}, so you drew ${n} extra card${n > 1 ? 's' : ''}.`); }
    if (me.mull > ai.mull) draw(ai, me.mull - ai.mull);
    me.prizes = me.deck.splice(0, 6); ai.prizes = ai.deck.splice(0, 6);
    teach('prizes', 'Each player put their top 6 cards aside face down as Prize cards. Every time you Knock Out a Pokémon you take Prize cards into your hand: 1, or 2 for a Pokémon ex or V. Take all 6 to win.');
  }
  render(); scrollTo({top: 0, behavior: RM ? 'auto' : 'smooth'});
}
const typeName = t => t === 'auto' ? 'mixed' : t;
async function ready(){ const g = bt.g; g.phase = 'play'; log('sys', g.first === 'me' ? 'Coin flip: heads. You go first.' : 'Coin flip: tails. The Rival goes first.'); await turn(g.first); }
async function turn(who){
  const g = bt.g; if (!g || g.over) return;
  g.turn++; g.who = who; g.sel = null; const p = g[who]; p.energyDone = false; p.retreated = false; p.supDone = false; p.abUsed = {};
  if (!p.deck.length && g.R.full){ log(who, `${who === 'me' ? 'Your' : 'The Rival’s'} deck is empty at the start of the turn.`); return over(foe(who), 'deckout'); }
  const n = draw(p, 1);
  if (who === 'me') log('me', n ? `Your turn ${Math.ceil(g.turn / 2)}. You drew ${cardName(p.hand[p.hand.length - 1])}.` : 'Your deck is empty, so you didn’t draw. (In full rules that loses the match.)');
  else log('ai', n ? 'Rival’s turn. It drew a card.' : 'The Rival’s deck is empty, so it didn’t draw.');
  if (who === 'me' && g.turn <= 2) teach('draw', 'Every turn starts by drawing a card. That’s how new Pokémon and Energy reach your hand.');
  render();
  if (who === 'ai'){
    try { await aiTurn(); }
    catch (e){ if (bt.g !== g) return; report(e); // a match left mid-turn just stops
      if (bt.g === g && !g.over && g.who === 'ai'){ g.attacking = null; await recover(g, 'The Rival’s turn hit a problem in the app, so it was skipped. The match goes on.'); if (!dead(g) && g.who === 'ai' && !g.need && !g.pick) await endTurn(); } }
  }
}
// get a match moving again after an error: finish Knock Outs, fill empty Active Spots, and end the turn if an attack was under way
async function recover(g, why){
  if (g.recovering || dead(g)) return; g.recovering = true;
  try { g.busy = false; g.need = null; g.pick = null; g.sel = null; g.zoom = null; log('sys', why);
    const att = g.attacking; g.attacking = null;
    await knockOuts(att); if (!dead(g)) await promote();
    if (!dead(g) && att && g.who === att){ g.recovering = false; return await endTurn(); }
  } catch (e2){ report(e2); }
  g.recovering = false; if (!dead(g)) render();
}
function report(e){ try { console.error(e); if (P.errLog) P.errLog('battleError', {msg: String(e && e.message || e).slice(0, 200), stack: String(e && e.stack || '').slice(0, 300)}); } catch {} }
async function endTurn(){
  const g = bt.g; if (!g || g.over) return; g.sel = null;
  if (g.R.full){ await checkup(); if (dead(g)) return; }
  await turn(foe(g.who));
}
// Pokémon Checkup, between turns: Poison, then Burn (and a flip), then Asleep (a flip), then Paralyzed wears off after its owner's turn
async function checkup(){
  const g = bt.g; let any = false;
  for (const w of [g.who, foe(g.who)]){ const m = g[w].active; if (!m) continue; const c = m.cond, nm = `${whose(w)} ${m.s.name}`;
    if (c.psn){ m.dmg += 10; g.fx.push({uid: m.uid, t: '−10'}); log(w, `${nm} took 10 damage from Poison.`); any = true; if (w === 'me') teach('psn', 'Poisoned: a Poisoned Pokémon takes 10 damage between every turn until it goes to the Bench or evolves.'); }
    if (c.brn){ m.dmg += 20; g.fx.push({uid: m.uid, t: '−20'}); const h = flip(); if (h) delete c.brn; log(w, `${nm} took 20 damage from its Burn. Coin flip: ${h ? 'heads, the Burn is gone' : 'tails, it stays Burned'}.`); any = true; }
    if (c.rot === 'slp'){ const h = flip(); if (h) delete c.rot; log(w, `${nm} is Asleep. Coin flip: ${h ? 'heads, it woke up' : 'tails, it stays Asleep'}.`); any = true; }
    if (c.rot === 'par' && w === g.who && c.parT < g.turn){ delete c.rot; log(w, `${nm} is no longer Paralyzed.`); any = true; }
  }
  if (any){ render(); await wait(800); }
  await knockOuts(null);
}
async function knockOuts(by){
  const g = bt.g, out = {me: [], ai: []};
  for (const w of ['me', 'ai']) for (const m of mons(g[w])) if (m.dmg >= m.s.hp) out[w].push(m);
  if (!out.me.length && !out.ai.length) return;
  for (const w of ['me', 'ai']) for (const m of out[w]){ const p = g[w], tk = foe(w), n = prize(m.s);
    if (p.active === m) p.active = null; else p.bench.splice(p.bench.indexOf(m), 1);
    p.discard.push(m, ...m.under, ...m.en.map(newEnergy)); m.en = [];
    const got = take(tk, n) || [];
    log(tk, `${whose(w)} ${m.s.name} was Knocked Out. ${tk === 'me' ? 'You take' : 'The Rival takes'} ${n} ${g.R.full ? 'Prize card' + (n > 1 ? 's' : '') : 'point' + (n > 1 ? 's' : '')} (${g.R.full ? remaining(tk) + ' left' : g[tk].pts + ' of ' + g.R.win})${tk === 'me' && got.length ? ': ' + got.map(cardName).join(', ') + ', now in your hand' : ''}.`);
    if (tk === 'me') teach('ko', g.R.full ? `Knock Out! You took ${n} Prize card${n > 1 ? 's' : ''} into your hand${n > 1 ? ', because Pokémon ex and V give up 2' : ''}. Prizes come off the top of your own face-down Prize pile, so you don’t pick them: they’re a surprise, and they go straight into your hand. Take all 6 to win.` : `Knock Out! You scored ${n} point${n > 1 ? 's' : ''}${n > 1 ? ', because strong Pokémon like ex, V and GX are worth more' : ''}. In the real game you’d take ${n} Prize card${n > 1 ? 's' : ''} instead.`);
  }
  render(); await wait(500);
  const meWin = won('me') || !mons(g.ai).length, aiWin = won('ai') || !mons(g.me).length;
  if (meWin || aiWin){ const winner = meWin && aiWin ? (by || 'me') : meWin ? 'me' : 'ai'; return over(winner, won(winner) ? 'prizes' : 'bench'); }
  await promote();
}
// after a Knock Out, each player with an empty Active Spot sends in a Benched Pokémon
async function promote(){
  const g = bt.g; if (dead(g)) return;
  if (!g.ai.active && !g.ai.bench.length && g.me.active) return over('me', 'bench');
  if (!g.me.active && !g.me.bench.length && g.ai.active) return over('ai', 'bench');
  if (!g.ai.active && g.ai.bench.length){ const o = g.me.active;
    const m = g.ai.bench.slice().sort((a, b) => (hpLeft(b) + (bestAttack('ai', b, o) ? 100 : 0) - needOf(b).n * 20) - (hpLeft(a) + (bestAttack('ai', a, o) ? 100 : 0) - needOf(a).n * 20))[0];
    g.ai.bench.splice(g.ai.bench.indexOf(m), 1); g.ai.active = m; log('ai', `The Rival sent in ${m.s.name}.`); render(); await wait(500); }
  if (!g.me.active && g.me.bench.length){ const busy = g.busy; g.busy = false;
    const m = await target('me', {k: 'promote', title: 'Your Active Pokémon was Knocked Out. Tap a Benched Pokémon to send it into battle.', why: 'Pick one that has Energy on it, or plenty of HP.', list: g.me.bench.slice()});
    g.me.bench.splice(g.me.bench.indexOf(m), 1); g.me.active = m; log('me', `You sent in ${m.s.name}.`); g.busy = busy; render(); }
}
function over(winner, why){
  const g = bt.g; g.over = {winner, why}; g.who = null; g.sel = null; g.need = null; g.pick = null; g.busy = false;
  log('sys', winner === 'me' ? 'You won the match!' : 'The Rival won this one.');
  try { const list = Array.isArray(prefs.btResults) ? prefs.btResults : [];
    list.unshift({d: Date.now(), m: g.R.full ? 'full' : 'learn', l: g.tut ? 'guided' : lvl(), me: g.myType, ai: g.aiType, w: winner, why, t: Math.ceil(g.turn / 2)});
    prefs.btResults = list.slice(0, 60); P.savePrefs(); } catch { /* the match still ends */ }
  if (g.tut){ prefs.btTut = true; P.savePrefs(); }
  render();
}
function evoTargets(p, c){ const g = bt.g; if (!c || c.kind !== 'mon' || isBasic(c.s) || !c.s.from || g.turn <= 2) return [];
  const f = c.s.from.toLowerCase(); return mons(p).filter(m => m.s.name.toLowerCase() === f && m.inPlay < g.turn && m.evoTurn !== g.turn); }
function evolve(p, i, m){
  const g = bt.g, c = p.hand.splice(i, 1)[0];
  c.dmg = m.dmg; c.en = m.en; c.inPlay = m.inPlay; c.evoTurn = g.turn; c.under = [...m.under, {...m, en: [], under: []}]; c.cond = {}; c.lock = {}; c.noAtk = null; c.shield = null; c.protect = 0;
  if (p.active === m) p.active = c; else p.bench[p.bench.indexOf(m)] = c;
  if (g.look === m.uid) g.look = c.uid;
  return c;
}
// Rare Candy: a Basic straight to the Stage 2 that grows from it
function baseOf(name){ const l = name.toLowerCase(); for (const s of Object.values(bt.stats)) if (isMon(s) && s.name.toLowerCase() === l && s.from) return s.from.toLowerCase(); return null; }
function candyPairs(p){ const g = bt.g, out = [];
  for (const c of p.hand) if (c.kind === 'mon' && /2/.test(c.s.stage || '') && c.s.from){ const b = baseOf(c.s.from);
    if (b) for (const m of mons(p)) if (isBasic(m.s) && m.s.name.toLowerCase() === b && m.inPlay < g.turn && m.evoTurn !== g.turn) out.push({c, m}); }
  return out; }
function attach(p, i, m){ const c = p.hand.splice(i, 1)[0]; m.en.push(c.t); p.energyDone = true; return c.t; }
function retreat(p, bi){ const a = p.active, cost = a.s.retreat || 0; for (let i = 0; i < cost; i++) p.discard.push(newEnergy(a.en.pop())); swapActive(p, p.bench[bi]); p.retreated = true; }
function energyTarget(p, t){
  let best = null;
  for (const m of mons(p)){ const before = needOf(m).n, after = needOf({...m, en: [...m.en, t]}).n; if (after >= before) continue;
    const sc = (m === p.active ? 30 : 0) - after * 10 + (after === 0 ? 25 : 0) + (isBasic(m.s) ? 0 : 8); if (!best || sc > best.sc) best = {m, sc}; }
  return best ? best.m : p.active;
}

/* ---------- attacks ---------- */
async function doAttack(who, i){
  const g = bt.g, p = g[who], o = g[foe(who)], a = p.active, att = a.s.attacks[i], full = g.R.full, W = who === 'me' ? 'Your' : 'Rival’s';
  g.busy = true; g.zoom = null; g.attacking = who;
  const finish = async () => { await knockOuts(who); g.busy = false; g.attacking = null; if (!dead(g)) await endTurn(); };
  log(who, `${W} ${a.s.name} used ${att.name}.`);
  if (full && a.cond.rot === 'cnf'){
    if (!flip()){ a.dmg += 30; g.fx.push({uid: a.uid, t: '−30'}); log(who, 'It’s Confused. Coin flip: tails, so the attack failed and it hurt itself for 30.'); if (who === 'me') teach('cnf', 'Confused: before a Confused Pokémon attacks, flip a coin. Tails means the attack fails and it takes 30 damage. Retreating or evolving cures it.'); render(); await wait(900); return finish(); }
    log(who, 'It’s Confused. Coin flip: heads, so the attack goes ahead.');
  }
  const ops = full ? attFx(att).ops : [], has = k => ops.some(x => x.k === k), flips = [];
  const fl = () => { const h = flip(); flips.push(h ? 'heads' : 'tails'); return h; };
  const say1 = () => { if (flips.length){ log(who, `Coin flip${flips.length > 1 ? 's' : ''}: ${flips.join(', ')}.`); flips.length = 0; } };
  if (has('coinFail') && !fl()){ say1(); log(who, 'Tails, so the attack did nothing.'); render(); await wait(700); return finish(); }
  let d = o.active, dmg = dmgNum(att);
  for (const op of ops){
    if (op.k === 'coinPlus' && fl()) dmg += op.n;
    if (op.k === 'coins'){ let h = 0; for (let j = 0; j < op.c; j++) if (fl()) h++; dmg = op.more ? dmg + op.n * h : op.n * h; }
    if (op.k === 'coinsUntil'){ let h = 0; while (h < 20 && fl()) h++; dmg = op.more ? dmg + op.n * h : op.n * h; }
    if (op.k === 'per'){ const c = perCount(op.what, a, d, p, o); dmg = op.mode === 'times' ? op.n * c : op.mode === 'more' ? dmg + op.n * c : Math.max(0, dmg - op.n * c); }
    if (op.k === 'ifFoe' && foeIs(op.c, d)) dmg += op.n;
    if (op.k === 'ifSelfDmg' && a.dmg > 0) dmg += op.n;
  }
  say1();
  const r = has('noWR') ? {d: dmg, notes: []} : wr(dmg, a, d);
  let dealt = r.d;
  if (full && dealt > 0 && d){ const t = tough(d); if (t) dealt = Math.max(0, dealt - t); if (d.shield && d.shield.turn === g.turn) dealt = Math.max(0, dealt - d.shield.n); if (d.protect === g.turn){ dealt = 0; log(who, `${d.s.name} is protected this turn, so no damage.`); } }
  if (dealt > 0){ d.dmg += dealt; g.fx.push({uid: d.uid, t: '−' + dealt}); }
  log(who, `${dealt ? `It did ${dealt} damage to ${d.s.name}` : `It did no damage to ${d.s.name}`}${r.notes.includes('weak') ? ' (Weakness: doubled)' : ''}${r.notes.includes('resist') ? ' (Resistance: 30 less)' : ''}.`);
  if (r.notes.includes('weak')) teach('weak', `Weakness! ${d.s.name} is weak to ${a.s.types[0]}, so the damage was doubled. Look for the Weakness line at the bottom of a card.`);
  else if (r.notes.includes('resist')) teach('resist', `Resistance: ${d.s.name} resists ${a.s.types[0]}, so it took 30 less damage.`);
  if (who === 'ai' && dealt > 0) teach('hit', 'Damage stays on a Pokémon until it’s Knocked Out. When its HP reaches 0, it’s Knocked Out and its trainer has to send in another one from the Bench.');
  render(); await wait(700);
  // what the attack does besides damage, in a sensible order
  const myPick = (title, list, aiPick) => target(who, {k: 'effect', title, list, ai: aiPick});
  for (const op of ops){
    if (dead(g)) return;
    if (op.k === 'cond' && d && (!op.coin || fl())){ say1(); applyCond(d, op.c); log(who, `${d.s.name} is now ${op.c.map(c => COND[c][1]).join(' and ')}.`);
      if (foe(who) === 'me') teach('cond', `Special Conditions: ${op.c.map(c => COND[c][1]).join(', ')}. Asleep and Paralyzed Pokémon can’t attack or retreat. Poison and Burn do damage between turns. Moving to the Bench or evolving cures them all.`); }
    else if (op.coin) say1();
    if (op.k === 'heal'){ const h = Math.min(a.dmg, op.n); a.dmg -= h; if (h) log(who, `${a.s.name} healed ${h} damage.`); }
    if (op.k === 'drain'){ const h = Math.min(a.dmg, dealt); a.dmg -= h; if (h) log(who, `${a.s.name} healed ${h} damage.`); }
    if (op.k === 'discardSelf'){ let n = Math.min(op.n, a.en.length), gone = 0;
      while (n-- > 0){ let j = op.t ? a.en.lastIndexOf(op.t) : a.en.length - 1; if (j < 0) break; p.discard.push(newEnergy(a.en.splice(j, 1)[0])); gone++; }
      if (gone) log(who, `${a.s.name} discarded ${gone} Energy.`); }
    if (op.k === 'recoil'){ a.dmg += op.n; g.fx.push({uid: a.uid, t: '−' + op.n}); log(who, `${a.s.name} also took ${op.n} damage itself.`); }
    if (op.k === 'snipe') for (let j = 0; j < op.c && o.bench.length; j++){
      const m = await myPick(`Pick one of the Rival’s Benched Pokémon to take ${op.n} damage.`, o.bench.slice(), l => l.slice().sort((x, y) => (hpLeft(x) <= op.n ? -1000 : 0) - (hpLeft(y) <= op.n ? -1000 : 0) || hpLeft(x) - hpLeft(y))[0]);
      if (m){ m.dmg += op.n; g.fx.push({uid: m.uid, t: '−' + op.n}); log(who, `${m.s.name} on the Bench took ${op.n} damage.`); } }
    if (op.k === 'snipeAny'){ const m = await myPick(`Pick one of the Rival’s Pokémon to take ${op.n} damage.`, mons(o), l => l.slice().sort((x, y) => hpLeft(x) - hpLeft(y))[0]);
      if (m){ const n = m === o.active ? wr(op.n, a, m).d : op.n; m.dmg += n; g.fx.push({uid: m.uid, t: '−' + n}); log(who, `${m.s.name} took ${n} damage.`); } }
    if (op.k === 'spreadAll') for (const m of mons(o)){ const n = m === o.active ? wr(op.n, a, m).d : op.n; m.dmg += n; g.fx.push({uid: m.uid, t: '−' + n}); }
    if (op.k === 'healAll') for (const m of mons(p)) if (!op.basic || isBasic(m.s)) m.dmg = Math.max(0, m.dmg - op.n);
    if (op.k === 'spread') for (const m of o.bench){ m.dmg += op.n; g.fx.push({uid: m.uid, t: '−' + op.n}); }
    if (op.k === 'selfSpread') for (const m of p.bench){ m.dmg += op.n; g.fx.push({uid: m.uid, t: '−' + op.n}); }
    if (op.k === 'countersActive' && d){ d.dmg += op.n * 10; g.fx.push({uid: d.uid, t: '−' + op.n * 10}); log(who, `${op.n} damage counters went on ${d.s.name}.`); }
    if (op.k === 'counters'){ const m = await myPick(`Pick one of the Rival’s Pokémon for ${op.n} damage counters.`, mons(o), l => l.slice().sort((x, y) => hpLeft(x) - hpLeft(y))[0]);
      if (m){ m.dmg += op.n * 10; g.fx.push({uid: m.uid, t: '−' + op.n * 10}); log(who, `${op.n} damage counters went on ${m.s.name}.`); } }
    if (op.k === 'draw'){ const n = draw(p, op.n); log(who, `${who === 'me' ? 'You' : 'The Rival'} drew ${n} card${n === 1 ? '' : 's'}.`); }
    if (op.k === 'noAtk') a.noAtk = {turn: g.turn + 2, att: op.att};
    if (op.k === 'shield' && (!op.coin || fl())){ say1(); a.shield = {turn: g.turn + 1, n: op.n}; }
    if (op.k === 'protect' && (!op.coin || fl())){ say1(); a.protect = g.turn + 1; log(who, `${a.s.name} will be protected during the next turn.`); }
    if (op.k === 'foeLock' && d && (!op.coin || fl())){ say1(); d.lock[op.what] = g.turn + 1; log(who, `${d.s.name} can’t ${op.what === 'ret' ? 'retreat' : 'attack'} next turn.`); }
    if (op.k === 'stripEn' && d && d.en.length && (!op.coin || fl())){ say1(); const t = d.en.pop(); o.discard.push(newEnergy(t)); log(who, `${d.s.name} lost a ${t} Energy.`); }
    if (op.k === 'mill'){ const gone = o.deck.splice(0, op.n); o.discard.push(...gone); log(who, `The top ${gone.length} card${gone.length === 1 ? '' : 's'} of ${who === 'me' ? 'the Rival’s' : 'your'} deck ${gone.length === 1 ? 'was' : 'were'} discarded.`); }
    if (op.k === 'enSearch' || op.k === 'enDiscard'){ const src = op.k === 'enSearch' ? p.deck : p.discard;
      const found = src.filter(c => c.kind === 'energy' && (!op.t || c.t === op.t)).slice(0, op.n);
      for (const c of found){ src.splice(src.indexOf(c), 1);
        const m = op.to === 'self' ? a : await myPick(`Pick which of your Pokémon gets a ${c.t} Energy.`, op.to === 'bench' ? p.bench.slice() : mons(p), l => energyTarget({...p, active: op.to === 'bench' ? null : p.active, bench: l.filter(x => x !== p.active)}, c.t) || l[0]);
        if (m){ m.en.push(c.t); log(who, `${m.s.name} got a ${c.t} Energy.`); } }
      if (op.k === 'enSearch') shuffle(p.deck); }
    if (op.k === 'callBasics'){ const room = g.R.bench - p.bench.length, cands = p.deck.filter(c => c.kind === 'mon' && isBasic(c.s));
      const idx = await choose(who, {title: `Pick up to ${Math.min(op.n, room)} Basic Pokémon to put on your Bench.`, cards: cands, min: 0, max: Math.min(op.n, room), ai: l => l.map((c, i) => [power(c.s), i]).sort((x, y) => y[0] - x[0]).map(x => x[1])});
      for (const c of idx.map(k => cands[k])){ p.deck.splice(p.deck.indexOf(c), 1); c.inPlay = g.turn; p.bench.push(c); log(who, `${c.s.name} went onto the Bench.`); } shuffle(p.deck); }
    if (op.k === 'switchSelf' && p.bench.length){ const m = await target(who, {k: 'effect', title: 'Pick a Benched Pokémon to switch in.', list: p.bench.slice(), ai: l => l.slice().sort((x, y) => needOf(x).n - needOf(y).n)[0]}); if (m){ swapActive(p, m); log(who, `${m.s.name} switched in.`); } }
    if (op.k === 'forceSwitch' && o.bench.length){ const m = await target(foe(who), {k: 'effect', title: 'Your Active Pokémon has to switch out. Pick a Benched Pokémon to send in.', list: o.bench.slice(), ai: l => l.slice().sort((x, y) => hpLeft(y) - hpLeft(x))[0]}); if (m){ swapActive(o, m); d = o.active; log(foe(who), `${m.s.name} came in.`); } }
    if (op.k === 'gust' && o.bench.length){ const m = await myPick('Pick one of the Rival’s Benched Pokémon to drag into the Active Spot.', o.bench.slice(), l => l.slice().sort((x, y) => hpLeft(x) - hpLeft(y))[0]); if (m){ swapActive(o, m); d = o.active; log(who, `${m.s.name} was dragged into the Active Spot.`); } }
    say1(); render();
  }
  render(); await wait(400);
  return finish();
}

/* ---------- Trainer cards and Abilities ---------- */
function trainerProblem(who, c){
  const g = bt.g, p = g[who], o = g[foe(who)], f = c.fx;
  if (!f) return `${c.s.name}’s card text isn’t played in this version, so it can’t be used.`;
  if (c.s.trainer === 'Supporter'){ if (p.supDone) return 'You’ve already played a Supporter this turn (one per turn).'; if (g.turn === 1) return 'The player who goes first can’t play a Supporter on their very first turn.'; }
  const others = p.hand.filter(x => x !== c).length;
  for (const op of f.ops){
    if (op.k === 'gust' && !o.bench.length) return 'The Rival has no Benched Pokémon to switch in.';
    if (op.k === 'switch' && !p.bench.length) return 'You have no Benched Pokémon to switch with.';
    if (op.k === 'heal' && !op.minEn && !(op.active ? [p.active] : mons(p)).some(m => m && m.dmg > 0)) return 'None of your Pokémon have damage to heal.';
    if (op.k === 'cost' && others < op.n) return `You need ${op.n} other card${op.n > 1 ? 's' : ''} in your hand to discard for it.`;
    if ((op.k === 'search' || op.k === 'look') && !p.deck.length) return 'Your deck is empty.';
    if (op.k === 'search' && op.to === 'bench' && p.bench.length >= g.R.bench) return 'Your Bench is full.';
    if (op.k === 'retrieve' && !p.discard.some(x => x.kind === 'energy')) return 'There’s no Basic Energy in your discard pile.';
    if ((op.k === 'stretch' || op.k === 'rod') && !p.discard.some(x => x.kind === 'energy' || x.kind === 'mon')) return 'Your discard pile has no Pokémon or Energy.';
    if (op.k === 'candy'){ if (g.turn <= 2) return 'Rare Candy can’t be used on your first turn.'; if (!candyPairs(p).length) return 'Rare Candy needs a Basic Pokémon that’s been in play since before this turn, and the Stage 2 that grows from it in your hand.'; }
    if (['discardDraw', 'draw', 'drawTo'].includes(op.k) && !p.deck.length) return 'Your deck is empty.';
    if (op.k === 'enMove' && (mons(p).length < 2 || !mons(p).some(m => m.en.length))) return 'You need a Pokémon with Energy and another Pokémon to move it to.';
    if (op.k === 'heal' && op.minEn && !(p.active && p.active.dmg > 0 && p.active.en.length >= op.minEn)) return `Your Active Pokémon needs damage and ${op.minEn} or more Energy for this.`;
    if (op.k === 'foeEn' && !(op.any ? mons(o) : [o.active]).some(m => m && m.en.length)) return op.any ? 'None of the Rival’s Pokémon have Energy.' : 'The Rival’s Active Pokémon has no Energy.';
    if (op.k === 'healBoth' && ![...mons(p), ...mons(o)].some(m => m.dmg > 0)) return 'No Pokémon in play has damage to heal.';
    if (op.k === 'trEnDiscard' && (!p.discard.some(x => x.kind === 'energy' && (!op.t || x.t === op.t)) || !enTargets(p, op).length)) return op.t ? `You need a ${op.t} Energy in your discard pile and a Pokémon to attach it to.` : 'You need a Basic Energy in your discard pile.';
    if (op.k === 'lookAttach' && (!p.deck.length || !enTargets(p, op).length)) return !p.deck.length ? 'Your deck is empty.' : `You have no ${op.bench ? 'Benched ' : ''}${op.mt ? op.mt + ' ' : ''}Pokémon to attach Energy to.`;
    if (op.k === 'palpad' && !p.discard.some(x => x.kind === 'trainer' && x.s.trainer === 'Supporter')) return 'There’s no Supporter in your discard pile.';
    if (op.k === 'rodMon' && !p.discard.some(x => x.kind === 'mon')) return 'There’s no Pokémon in your discard pile.';
    if (op.k === 'peekDraw' && !p.deck.length) return 'Your deck is empty.';
  }
  return '';
}
function searchable(c, op){ if (op.what === 'energy') return c.kind === 'energy' && (!op.t || c.t === op.t); if (op.what === 'Supporter' || op.what === 'Item') return c.kind === 'trainer' && c.s.trainer === op.what;
  if (op.what === 'Trainer') return c.kind === 'trainer'; if (op.what === 'enOrMon') return (c.kind === 'energy' && c.t === op.t) || (c.kind === 'mon' && isBasic(c.s) && c.s.types.includes(op.t));
  if (c.kind !== 'mon') return false; if (op.t && !c.s.types.includes(op.t)) return false;
  if (op.what === 'basic' && !isBasic(c.s)) return false; if (op.what === 'evo' && isBasic(c.s)) return false; if (op.hp && c.s.hp > op.hp) return false;
  if (op.what === 'norule' && prize(c.s) > 1) return false; if (op.what === 'mega' && !(/^Mega /.test(c.s.name) && prize(c.s) > 1)) return false;
  if (op.what === 'stage1' && c.s.stage !== 'Stage1') return false; if (op.what === 'stage2' && c.s.stage !== 'Stage2') return false; return true; }
// the Pokémon a Trainer may attach Energy to (Benched only, or of one type)
const enTargets = (p, op) => (op.bench ? p.bench : mons(p)).filter(m => !op.mt || m.s.types.includes(op.mt));
// what the computer looks for in a search: the evolution of something it has in play, else its strongest Basic, else Energy
function aiCardValue(p, c){ if (c.kind === 'energy') return p.hand.some(x => x.kind === 'energy') ? 5 : 30;
  if (c.kind === 'trainer') return 10; const inPlay = mons(p).some(m => c.s.from && m.s.name.toLowerCase() === c.s.from.toLowerCase());
  return (inPlay ? 80 : 0) + (isBasic(c.s) ? 20 : 0) + power(c.s) / 10; }
function aiDiscardOrder(p, cards){ const en = cards.filter(c => c.kind === 'energy').length;
  return cards.map((c, i) => [c.kind === 'energy' ? (en > 1 ? 1 : 30) : c.kind === 'trainer' ? (c.fx ? 20 : 0) : aiCardValue(p, c), i]).sort((a, b) => a[0] - b[0]).map(x => x[1]); }
async function playTrainer(who, i){
  const g = bt.g, p = g[who], o = g[foe(who)], c = p.hand[i], f = c.fx;
  p.hand.splice(i, 1); g.zoom = null;
  if (c.s.trainer === 'Supporter') p.supDone = true;
  log(who, `${who === 'me' ? 'You' : 'The Rival'} played ${c.s.name}.`);
  if (who === 'me') teach('tr-' + c.s.trainer, c.s.trainer === 'Supporter' ? 'Supporters are strong Trainer cards, so you can play only one each turn.' : 'Item cards: play as many as you like in a turn.');
  render(); if (who === 'ai') await wait(600);
  const W = who === 'me' ? 'You' : 'The Rival', Y = who === 'me' ? 'your' : 'its';
  for (const op of f.ops){
    if (op.k === 'discardDraw'){ p.discard.push(...p.hand); p.hand = []; const n = draw(p, op.n); log(who, `${W} discarded ${Y} hand and drew ${n} cards.`); }
    if (op.k === 'shuffleDraw'){ p.deck.push(...p.hand); p.hand = []; shuffle(p.deck); const n = draw(p, op.ifP && remaining(who) === op.ifP ? op.n2 : op.n); log(who, `${W} shuffled ${who === 'me' ? 'your hand into your' : 'its hand into its'} deck and drew ${n} cards.`); }
    if (op.k === 'draw'){ const n = draw(p, op.n); log(who, `${W} drew ${n} card${n === 1 ? '' : 's'}.`); }
    if (op.k === 'drawTo'){ const n = draw(p, Math.max(0, op.n - p.hand.length)); log(who, `${W} drew ${n} card${n === 1 ? '' : 's'}.`); }
    if (op.k === 'iono' || op.k === 'marnie'){ for (const s of [p, o]){ s.deck.push(...shuffle(s.hand)); s.hand = []; }
      const a = op.k === 'iono' ? remaining(who) : op.a, b = op.k === 'iono' ? remaining(foe(who)) : op.b; draw(p, a); draw(o, b);
      log(who, `Both players put their hands on the bottom of their decks. ${W} drew ${a}, ${who === 'me' ? 'the Rival' : 'you'} drew ${b}.`); }
    if (op.k === 'judge'){ for (const s of [p, o]){ s.deck.push(...s.hand); s.hand = []; shuffle(s.deck); draw(s, op.n); } log(who, `Both players shuffled their hands into their decks and drew ${op.n}.`); }
    if (op.k === 'gust'){ const m = await target(who, {k: 'effect', title: 'Pick one of the Rival’s Benched Pokémon to bring into the Active Spot.', list: o.bench.slice(), ai: l => aiGustPick(l)}); if (m){ swapActive(o, m); log(who, `${m.s.name} was switched into the Active Spot.`); } }
    if (op.k === 'switch'){ const m = await target(who, {k: 'effect', title: 'Pick a Benched Pokémon to switch in.', list: p.bench.slice(), ai: l => l.slice().sort((x, y) => ((bestAttack(who, y, o.active) || {d: 0}).d - (bestAttack(who, x, o.active) || {d: 0}).d) || (needOf(x).n - needOf(y).n))[0]}); if (m){ swapActive(p, m); log(who, `${m.s.name} switched in.`); } }
    if (op.k === 'heal'){ const list = (op.active ? [p.active] : mons(p)).filter(m => m && m.dmg > 0 && (!op.minEn || m.en.length >= op.minEn));
      const m = await target(who, {k: 'effect', title: `Pick one of your Pokémon to heal ${op.n} damage.`, list, ai: l => l.slice().sort((x, y) => y.dmg - x.dmg)[0]}); if (m){ const h = Math.min(m.dmg, op.n); m.dmg -= h; log(who, `${m.s.name} healed ${h} damage.`); } }
    if (op.k === 'cost'){ const cards = p.hand.slice(); const idx = await choose(who, {title: `Pick ${op.n} card${op.n > 1 ? 's' : ''} from your hand to discard.`, why: `${c.s.name} costs ${op.n} other card${op.n > 1 ? 's' : ''} from your hand.`, cards, min: op.n, max: op.n, ai: l => aiDiscardOrder(p, l)});
      for (const x of idx.map(k => cards[k])){ p.hand.splice(p.hand.indexOf(x), 1); p.discard.push(x); } log(who, `${W} discarded ${idx.map(k => cardName(cards[k])).join(' and ')}.`); }
    if (op.k === 'coinGate'){ const h = flip(); log(who, `${W} flipped a coin: ${h ? 'heads' : 'tails, so nothing happens'}.`); render(); if (who === 'ai') await wait(500); if (!h) break; }
    if (op.k === 'search' || op.k === 'look'){ const subs = op.what === 'dawn' ? [{...op, n: 1, what: 'basic'}, {...op, n: 1, what: 'stage1'}, {...op, n: 1, what: 'stage2'}] : [op]; let got = [];
      for (const sop of subs){ const pool = op.k === 'look' ? p.deck.slice(0, op.n) : p.deck, cands = pool.filter(x => searchable(x, sop) && !got.includes(x));
      const max = op.to === 'bench' ? Math.min(sop.n, g.R.bench - p.bench.length) : op.k === 'look' ? 1 : sop.n;
      const what = {dawn: '', stage1: ' Stage 1 Pokémon', stage2: ' Stage 2 Pokémon', basic: op.what === 'dawn' ? ' Basic Pokémon' : ''}[sop.what] || '';
      const idx = await choose(who, {title: `${op.k === 'look' ? `The top ${op.n} cards of your deck. ` : ''}Pick ${op.upTo || op.k === 'look' || op.what === 'dawn' ? 'up to ' : ''}${max}${what || ` card${max > 1 ? 's' : ''}`}${op.to === 'bench' ? ' to put on your Bench' : ' to put into your hand'}.`, cards: cands, min: 0, max, ai: l => l.map((x, k) => [aiCardValue(p, x), k]).sort((a, b) => b[0] - a[0]).map(x => x[1])});
      got = got.concat(idx.map(k => cands[k])); }
      for (const x of got){ p.deck.splice(p.deck.indexOf(x), 1); if (op.to === 'bench'){ x.inPlay = g.turn; p.bench.push(x); } else p.hand.push(x); }
      shuffle(p.deck);
      log(who, got.length ? `${W} ${op.to === 'bench' ? 'put' : 'took'} ${who === 'me' ? got.map(cardName).join(', ') : got.length + ' card' + (got.length > 1 ? 's' : '')}${op.to === 'bench' ? ' onto the Bench' : ' into ' + Y + ' hand'}.` : `${W} didn’t find anything to take.`); }
    if (op.k === 'retrieve' || op.k === 'stretch' || op.k === 'rod'){ const cands = p.discard.filter(x => op.k === 'retrieve' ? x.kind === 'energy' : x.kind === 'energy' || (x.kind === 'mon' && !x.gone));
      const max = op.k === 'stretch' ? 1 : op.n;
      const idx = await choose(who, {title: `Pick up to ${max} card${max > 1 ? 's' : ''} from your discard pile.`, cards: cands, min: 0, max, ai: l => l.map((x, k) => [aiCardValue(p, x), k]).sort((a, b) => b[0] - a[0]).map(x => x[1])});
      const got = idx.map(k => cands[k]);
      for (const x of got){ p.discard.splice(p.discard.indexOf(x), 1); if (x.kind === 'mon') Object.assign(x, {dmg: 0, en: [], under: [], cond: {}, lock: {}, noAtk: null, shield: null, protect: 0}); (op.k === 'rod' ? p.deck : p.hand).push(x); }
      if (op.k === 'rod') shuffle(p.deck);
      log(who, `${W} put ${got.length} card${got.length === 1 ? '' : 's'} from the discard pile ${op.k === 'rod' ? 'back into ' + Y + ' deck' : 'into ' + Y + ' hand'}.`); }
    if (op.k === 'foeEn'){ const m = op.any ? await target(who, {k: 'effect', title: 'Pick one of the Rival’s Pokémon to lose an Energy.', list: mons(o).filter(x => x.en.length), ai: l => l.includes(o.active) ? o.active : l.sort((x, y) => y.en.length - x.en.length)[0]}) : o.active;
      if (m && m.en.length){ const t = m.en.pop(); if (op.dest === 'deck') o.deck.unshift(newEnergy(t)); else o.discard.push(newEnergy(t)); log(who, `${m.s.name} lost a ${t} Energy${op.dest === 'deck' ? ', put on top of the deck' : ''}.`); } }
    if (op.k === 'healBoth'){ for (const m of [...mons(p), ...mons(o)]) m.dmg = Math.max(0, m.dmg - op.n); log(who, `Every Pokémon in play healed ${op.n} damage.`); }
    if (op.k === 'trEnDiscard' || op.k === 'lookAttach'){ const top = op.k === 'lookAttach' ? p.deck.splice(0, op.look) : null, src = top || p.discard;
      const found = src.filter(x => x.kind === 'energy' && (!op.t || x.t === op.t)).slice(0, op.n); let first = null;
      for (const x of found){ const list = enTargets(p, op); if (!list.length) break;
        const m = op.k === 'trEnDiscard' && first ? first : await target(who, {k: 'effect', title: `Pick which of your Pokémon gets a ${x.t} Energy.`, list, ai: l => energyTarget({...p, active: op.bench ? null : p.active, bench: l.filter(y => y !== p.active)}, x.t) || l[0]});
        if (!m) break; first = first || m; src.splice(src.indexOf(x), 1); m.en.push(x.t); log(who, `${m.s.name} got a ${x.t} Energy.`); }
      if (top){ p.deck.push(...top); shuffle(p.deck); } }
    if (op.k === 'palpad' || op.k === 'rodMon'){ const cands = p.discard.filter(x => op.k === 'palpad' ? x.kind === 'trainer' && x.s.trainer === 'Supporter' : x.kind === 'mon');
      const idx = await choose(who, {title: `Pick up to ${op.n} card${op.n > 1 ? 's' : ''} to shuffle back into your deck.`, cards: cands, min: 0, max: op.n, ai: l => l.map((x, k) => [x.kind === 'mon' ? aiCardValue(p, x) : 10, k]).sort((a, b) => b[0] - a[0]).map(x => x[1])});
      const got = idx.map(k => cands[k]); for (const x of got){ p.discard.splice(p.discard.indexOf(x), 1); if (x.kind === 'mon') Object.assign(x, {dmg: 0, en: [], under: [], cond: {}, lock: {}, noAtk: null, shield: null, protect: 0}); p.deck.push(x); } shuffle(p.deck);
      log(who, `${W} shuffled ${got.length} card${got.length === 1 ? '' : 's'} from the discard pile into ${Y} deck.`);
      if (op.k === 'rodMon' && got.length){ const n = draw(p, op.d); log(who, `${W} drew ${n} card${n === 1 ? '' : 's'}.`); } }
    if (op.k === 'peekDraw'){ const k = o.hand.filter(x => op.what === 'Supporter' ? x.kind === 'trainer' && x.s.trainer === 'Supporter' : x.kind === 'mon').length, n = draw(p, k * op.per);
      log(who, `${who === 'me' ? 'The Rival’s' : 'Your'} hand had ${k} ${op.what === 'Supporter' ? 'Supporter' : 'Pokémon'} card${k === 1 ? '' : 's'}, so ${W.toLowerCase() === 'you' ? 'you' : 'the Rival'} drew ${n}.`); }
    if (op.k === 'enMove'){ const from = await target(who, {k: 'effect', title: 'Energy Switch: pick the Pokémon to take an Energy from.', list: mons(p).filter(m => m.en.length), ai: l => l.filter(m => m !== p.active).sort((x, y) => y.en.length - x.en.length)[0] || l[0]});
      if (from){ const ty = from.en[from.en.length - 1], to = await target(who, {k: 'effect', title: `Now pick the Pokémon that gets the ${ty} Energy.`, list: mons(p).filter(m => m !== from), ai: l => l.includes(p.active) ? p.active : l[0]});
        if (to){ from.en.splice(from.en.lastIndexOf(ty), 1); to.en.push(ty); log(who, `${W} moved a ${ty} Energy from ${from.s.name} to ${to.s.name}.`); } } }
    if (op.k === 'candy'){ const pairs = candyPairs(p), basics = [...new Set(pairs.map(x => x.m))];
      const m = await target(who, {k: 'effect', title: 'Rare Candy: pick the Basic Pokémon to evolve.', list: basics, ai: l => l[0]}); if (!m) break;
      const opts = [...new Set(pairs.filter(x => x.m === m).map(x => x.c))];
      const idx = opts.length > 1 ? await choose(who, {title: 'Pick the Stage 2 card.', cards: opts, min: 1, max: 1, ai: l => l.map((x, k) => [power(x.s), k]).sort((a, b) => b[0] - a[0]).map(x => x[1])}) : [0];
      const s2 = opts[idx[0]], old = m.s.name, n = evolve(p, p.hand.indexOf(s2), m); log(who, `${W} used Rare Candy to evolve ${old} straight into ${n.s.name}.`); }
    render();
  }
  p.discard.push(c); render();
}
function aiGustPick(l){ const g = bt.g, a = g.ai.active; const ko = l.filter(m => { const b = bestAttack('ai', a, m); return b && b.d >= hpLeft(m); });
  return (ko.length ? ko.sort((x, y) => prize(y.s) - prize(x.s)) : l.slice().sort((x, y) => hpLeft(x) - hpLeft(y) || (x.en.length - y.en.length)))[0]; }
function abilityUse(who, m){ const g = bt.g; if (!g.R.full || g.who !== who || g.phase !== 'play') return null;
  for (const ab of m.s.abilities || []){ const f = abFx(ab); if (!f.ok) continue; const op = f.ops.find(o => ['draw', 'heal', 'accel'].includes(o.k)); if (!op) continue;
    const p = g[who], key = f.ops.some(o => o.k === 'one') ? 'n:' + ab.name : 'u:' + m.uid;
    let why = ''; if (p.abUsed[key]) why = 'Already used this turn'; else if (op.act && p.active !== m) why = 'Only from the Active Spot';
    else if (op.k === 'draw' && !p.deck.length) why = 'Your deck is empty'; else if (op.k === 'heal' && !(op.to === 'all' ? mons(p) : op.to === 'self' ? [m] : op.to === 'active' ? [p.active] : mons(p)).some(x => x && x.dmg > 0)) why = 'Nothing to heal';
    else if (op.k === 'accel' && !p.deck.some(c => c.kind === 'energy' && (!op.t || c.t === op.t))) why = 'No matching Energy left in your deck';
    return {ab, op, key, why}; }
  return null; }
async function useAbility(who, m){
  const g = bt.g, p = g[who], u = abilityUse(who, m); if (!u || u.why) return; const {ab, op, key} = u; p.abUsed[key] = 1; g.zoom = null;
  const W = who === 'me' ? 'You' : 'The Rival', Y = who === 'me' ? 'your' : 'its';
  log(who, `${whose(who)} ${m.s.name} used its Ability, ${ab.name}.`);
  if (op.k === 'draw'){ const n = draw(p, op.n); log(who, `${W} drew ${n} card${n === 1 ? '' : 's'}.`); }
  if (op.k === 'heal'){ const list = (op.to === 'all' ? mons(p) : op.to === 'self' ? [m] : op.to === 'active' ? [p.active] : mons(p)).filter(x => x && x.dmg > 0);
    if (op.to === 'all') for (const x of list) x.dmg = Math.max(0, x.dmg - op.n);
    else { const x = await target(who, {k: 'effect', title: `Pick a Pokémon to heal ${op.n} damage.`, list, ai: l => l.slice().sort((a, b) => b.dmg - a.dmg)[0]}); if (x) x.dmg = Math.max(0, x.dmg - op.n); } }
  if (op.k === 'accel'){ const found = p.deck.filter(c => c.kind === 'energy' && (!op.t || c.t === op.t)).slice(0, op.n); for (const c of found){ p.deck.splice(p.deck.indexOf(c), 1); m.en.push(c.t); } shuffle(p.deck); log(who, `${m.s.name} got ${found.length} Energy from the deck.`); }
  render();
}

/* ---------- the computer's turn ---------- */
function aiTrainerScore(c){
  const g = bt.g, p = g.ai, o = g.me, f = c.fx; if (!f || trainerProblem('ai', c)) return 0;
  const k = trKind(f), hand = p.hand.length - 1, a = p.active, canHit = a && bestAttack('ai', a, o.active), op0 = f.ops.find(x => x.k !== 'coinGate') || f.ops[0], L = lvl();
  // Easy: the Rival skips the clever plays (gusting, Rare Candy, switching) and only draws when nearly out of cards
  if (L === 'easy'){ if (k === 'gust' || k === 'candy' || k === 'switch' || k === 'find') return 0; if (k === 'draw' && hand > 2) return 0; }
  if (k === 'candy') return 90;
  if (k === 'gust'){ if (canHit && canHit.d >= hpLeft(o.active)) return 0; const t = aiGustPick(o.bench); const b = a && bestAttack('ai', a, t); return b && b.d >= hpLeft(t) ? 85 : 0; }
  if (k === 'draw'){ if (op0.k === 'iono' || op0.k === 'marnie' || op0.k === 'judge') return hand <= 3 || o.hand.length >= 7 ? 45 : 0; if (p.deck.length < 14 && hand > 1) return 0; // a small deck: drawing more risks losing by running out
    if (op0.k === 'discardDraw') return hand <= (L === 'hard' ? 4 : 3) && p.deck.length >= 20 ? 50 : 0; return hand <= 5 ? 48 - hand : 0; }
  if (k === 'bench') return p.bench.length < Math.min(4, g.R.bench) && p.deck.some(x => x.kind === 'mon' && isBasic(x.s)) ? 40 : 0;
  if (k === 'find'){ const wantEvo = mons(p).some(m => p.deck.some(x => x.kind === 'mon' && x.s.from && x.s.from.toLowerCase() === m.s.name.toLowerCase()) && !p.hand.some(x => x.kind === 'mon' && x.s.from && x.s.from.toLowerCase() === m.s.name.toLowerCase()));
    const cost = f.ops.find(x => x.k === 'cost'); if (cost && p.hand.filter(x => x !== c).length < cost.n + 1) return 0; return wantEvo ? 35 : 0; }
  if (k === 'disrupt') return L === 'easy' ? 0 : o.active && o.active.en.length ? 35 : 0;
  if (op0.k === 'trEnDiscard' || op0.k === 'lookAttach') return 32;
  if (op0.k === 'healBoth') return mons(p).reduce((n, m) => n + Math.min(m.dmg, op0.n), 0) > mons(o).reduce((n, m) => n + Math.min(m.dmg, op0.n), 0) + 20 ? 25 : 0;
  if (op0.k === 'enMove'){ if (!a || canHit) return 0; const src = p.bench.find(m => m.en.some(e => short(a.s.attacks[0] ? a.s.attacks.reduce((x, y) => short(y.cost, a.en) < short(x.cost, a.en) ? y : x).cost : [], [...a.en, e]) === 0)); return src ? 40 : 0; }
  if (k === 'energy') return p.hand.some(x => x.kind === 'energy') ? 0 : 30;
  if (k === 'heal'){ const amt = (f.ops.find(x => x.k === 'heal') || {n: 0}).n, m = mons(p).filter(x => x.dmg >= Math.min(amt, 30)).sort((x, y) => y.dmg - x.dmg)[0]; return m ? 25 : 0; }
  if (k === 'switch'){ const stuck = a && (!canHit || (a.cond.rot === 'slp' || a.cond.rot === 'par')); return stuck && p.bench.some(m => bestAttack('ai', m, o.active)) ? 50 : 0; }
  if (k === 'recover') return (op0.k === 'retrieve' && !p.hand.some(x => x.kind === 'energy')) || p.deck.length < 12 ? 20 : 0;
  return 0;
}
async function aiTurn(){
  const g = bt.g, p = g.ai, o = g.me, step = async () => { render(); await wait(650); };
  await wait(500); if (dead(g)) return;
  const R = g.R;
  for (let guard = 0; guard < 40 && !dead(g); guard++){
    let did = false;
    // evolve
    for (let i = p.hand.length - 1; i >= 0; i--){ const t = evoTargets(p, p.hand[i])[0]; if (t){ const name = t.s.name, n = evolve(p, i, t); log('ai', `The Rival evolved ${name} into ${n.s.name}.`); await step(); did = true; break; } }
    if (did) continue;
    // abilities
    for (const m of mons(p)){ const u = abilityUse('ai', m); if (u && !u.why && (u.op.k !== 'draw' || p.hand.length < 7)){ await useAbility('ai', m); await step(); did = true; break; } }
    if (did) continue;
    // Trainer cards, best first
    { const best = p.hand.map((c, i) => [c.kind === 'trainer' ? aiTrainerScore(c) : 0, i]).filter(x => x[0] > 0).sort((a, b) => b[0] - a[0])[0];
      if (best){ await playTrainer('ai', best[1]); await step(); did = true; continue; } }
    // Basic Pokémon to the Bench
    const bi = p.hand.findIndex(c => c.kind === 'mon' && isBasic(c.s));
    if (bi >= 0 && p.bench.length < (R.full ? R.bench : BT_LEARN_BENCH())){ const c = p.hand.splice(bi, 1)[0]; c.inPlay = g.turn; p.bench.push(c); log('ai', `The Rival put ${c.s.name} on its Bench.`); await step(); continue; }
    break;
  }
  if (dead(g)) return;
  const ei = p.hand.findIndex(c => c.kind === 'energy');
  if (ei >= 0 && !p.energyDone){ const m = energyTarget(p, p.hand[ei].t), t = attach(p, ei, m); log('ai', `The Rival attached a ${t} Energy to ${m.s.name}.`); await step(); }
  // retreat a doomed Active when a Benched Pokémon can fight now and survive longer
  if (!g.tut && lvl() !== 'easy' && canRetreat(p, p.active) && !bestAttack('ai', p.active, o.active)){
    const threat = bestAttack('me', o.active, p.active) || {d: 0};
    const bi = p.bench.findIndex(m => bestAttack('ai', m, o.active) && hpLeft(m) > hpLeft(p.active));
    if (bi >= 0 && (threat.d >= hpLeft(p.active) || R.full || lvl() === 'hard')){ const old = p.active.s.name; retreat(p, bi); log('ai', `The Rival retreated ${old} and sent in ${p.active.s.name}.`); await step(); }
  }
  if (dead(g)) return;
  if (g.turn > 1){ const best = bestAttack('ai', p.active, o.active, g.tut || lvl() === 'easy'); if (best){ await doAttack('ai', best.i); return; } }
  log('ai', g.turn === 1 ? 'The Rival ended its turn (no attacking on the first turn).' : 'The Rival ended its turn.');
  await endTurn();
}
const BT_LEARN_BENCH = () => LEARN.bench;

/* ---------- the coach: what to do next, and why ---------- */
function safeTip(){ try { return tip(); } catch (e){ report(e); return {t: 'Your move.', why: '', hl: {hand: new Set(), uid: new Set(), btn: new Set()}}; } }
function tip(){
  const g = bt.g, p = g.me, o = g.ai, R = g.R, hl = {hand: new Set(), uid: new Set(), btn: new Set()}, T = (t, why) => ({t, why: why || '', hl});
  const hand = p.hand.map((c, i) => [c, i]);
  if (g.over) return T(g.over.winner === 'me' ? 'You won! You’ve played a whole match.' : 'The Rival won this time. Every match teaches something: try powering up a Benched Pokémon early so it’s ready to step in.');
  if (g.pick) return T(g.pick.title, g.pick.why);
  if (g.need){ g.need.list.forEach(m => hl.uid.add(m.uid)); return T(g.need.title, g.need.why); }
  if (g.phase === 'setup'){
    const basics = hand.filter(([c]) => c.kind === 'mon' && isBasic(c.s));
    if (!p.active){ basics.forEach(([, i]) => hl.hand.add(i)); return T('Pick your Active Pokémon: tap Play under a Basic Pokémon (one that doesn’t evolve from anything). It goes into the Active spot, where it does the fighting.', 'Tap a card itself to read it big first. Basic Pokémon can be played straight from your hand; Stage 1 and Stage 2 Pokémon evolve from another Pokémon later.'); }
    if (basics.length && p.bench.length < R.bench){ basics.forEach(([, i]) => hl.hand.add(i)); hl.btn.add('ready'); return T('Play your other Basics onto your Bench, or tap Ready.', 'The Bench is your backup. If your Active Pokémon is Knocked Out and your Bench is empty, you lose.'); }
    hl.btn.add('ready'); return T('All set. Tap Ready to flip a coin for who goes first.');
  }
  if (g.who !== 'me') return T('Rival’s turn. It plays by the same rules as you.');
  if (g.sel){
    const c = p.hand[g.sel.i];
    if (g.sel.k === 'energy'){ const m = energyTarget(p, c.t); hl.uid.add(m.uid); return T(`Now tap ${m.s.name} (or any of your Pokémon) to give it the ${c.t} Energy. Tap Cancel to stop.`); }
    if (g.sel.k === 'evo'){ evoTargets(p, c).forEach(m => hl.uid.add(m.uid)); return T(`Now tap ${c.s.from} to evolve it into ${c.s.name}.`); }
    if (g.sel.k === 'retreat'){ p.bench.forEach(m => hl.uid.add(m.uid)); return T(`Tap the Benched Pokémon to swap in. ${p.active.s.name} discards ${p.active.s.retreat} Energy to retreat. Tap Retreat again to cancel.`); }
  }
  if (!p.active) return T('Your Active Pokémon was Knocked Out. Next you pick a Benched Pokémon to take its place.');
  if (!o.active) return T('Knocked Out! The Rival is sending in a new Active Pokémon.');
  const act = p.active, supOK = !p.supDone && g.turn > 1;
  const trs = hand.filter(([c]) => c.kind === 'trainer' && c.fx && !trainerProblem('me', c));
  const tr = kind => trs.find(([c]) => trKind(c.fx) === kind);
  const cp = candyPairs(p);
  if (R.full && cp.length){ const t = tr('candy'); if (t){ hl.hand.add(t[1]); hl.uid.add(cp[0].m.uid); return T(`Play Rare Candy to evolve ${cp[0].m.s.name} straight into ${cp[0].c.s.name}.`, 'Rare Candy skips the Stage 1, so a big Stage 2 attacker comes out a turn or two sooner.'); } }
  for (const [c, i] of hand){ const ts = evoTargets(p, c);
    if (ts.length){ hl.hand.add(i); ts.forEach(m => hl.uid.add(m.uid)); return T(`Evolve: tap Evolve under ${c.s.name}, then your ${c.s.from}.`, 'Evolving keeps the damage and Energy already on the Pokémon, adds HP and unlocks stronger attacks.'); } }
  if (R.full){ const ab = mons(p).map(m => [m, abilityUse('me', m)]).find(([, u]) => u && !u.why);
    if (ab){ hl.uid.add(ab[0].uid); return T(`Use ${ab[0].s.name}’s Ability, ${ab[1].ab.name}: tap ${ab[0].s.name}, then Use Ability.`, 'Abilities are free extras. Most can be used once each turn.'); } }
  const best = g.turn > 1 && bestAttack('me', act, o.active);
  if (supOK && !(best && best.ko)){ const d = tr('draw'), big = d && d[0].fx.ops.some(o => o.k === 'discardDraw' || (o.n || 0) >= 6);
    if (d && p.hand.length <= (p.deck.length < 14 ? 1 : 5) && p.deck.length >= (big ? 20 : 8)){ hl.hand.add(d[1]); return T(`Play ${d[0].s.name} to draw more cards.`, `Your hand is small. ${d[0].s.name} is a Supporter: the strongest kind of Trainer, so you get one each turn. Play it before you attach Energy, so you can choose from more cards.`); } }
  if (R.full){ const b = tr('bench'); if (b && p.bench.length < R.bench - 1){ hl.hand.add(b[1]); return T(`Play ${b[0].s.name} to fill your Bench.`, 'More Pokémon in play means backups ready when your Active is Knocked Out, and more chances to evolve next turn.'); }
    const f = tr('find'); if (f && mons(p).some(m => p.deck.some(x => x.kind === 'mon' && x.s.from && x.s.from.toLowerCase() === m.s.name.toLowerCase()))){ hl.hand.add(f[1]); return T(`Play ${f[0].s.name} to fetch the evolution for a Pokémon you have in play.`, 'Search cards are how real decks find the right Pokémon at the right time.'); } }
  const bh = hand.find(([c]) => c.kind === 'mon' && isBasic(c.s));
  if (bh && p.bench.length < R.bench){ hl.hand.add(bh[1]); return T(`Put ${bh[0].s.name} on your Bench: tap Play under it.`, 'More Pokémon in play means a backup ready when your Active is Knocked Out. You can also give them Energy ahead of time.'); }
  const eh = hand.find(([c]) => c.kind === 'energy');
  if (!p.energyDone && eh){ const m = energyTarget(p, eh[0].t), nd = needOf(m); hl.hand.add(eh[1]); hl.uid.add(m.uid);
    const why = nd.n <= 1 && nd.att ? `With it, ${m.s.name} will have the Energy for ${nd.att.name}.` : nd.att ? `${m.s.name} needs ${needText(nd.att, m)} for ${nd.att.name}.` : '';
    return T(`Attach an Energy: tap Attach under the ${eh[0].t} Energy, then ${m.s.name}.`, `${why} You can attach one Energy card per turn, so do it every turn.`); }
  if (R.full && !(best && best.ko)){ const gu = tr('gust'); if (gu && gu[0].s.trainer !== 'Supporter' || (gu && supOK)){ const t = aiGustPickFor('me', o.bench); if (t){ hl.hand.add(gu[1]); hl.uid.add(t.uid); return T(`Play ${gu[0].s.name} to pull ${t.s.name} into the Active Spot, then Knock it Out.`, `${act.s.name} can Knock Out ${t.s.name} but not ${o.active.s.name}. Picking the target you can finish is how Prize cards are won.`); } } }
  { const x = tr('disrupt'); if (x && o.active.en.length >= 2 && !(best && best.ko) && (x[0].s.trainer !== 'Supporter' || supOK)){ hl.hand.add(x[1]); return T(`Play ${x[0].s.name} to take an Energy off ${o.active.s.name}.`, `${o.active.s.name} has ${o.active.en.length} Energy. Losing one can stop its next attack, since attacks need their Energy.`); } }
  { const h = tr('heal'); if (h && act.dmg >= 30 && !(best && best.ko) && hpLeft(act) <= act.s.hp / 2){ hl.hand.add(h[1]); return T(`Play ${h[0].s.name} to heal ${act.s.name} before you attack.`, `${act.s.name} has taken ${act.dmg} damage. Healing it keeps it in the fight for another turn, so the Rival needs more attacks to Knock it Out.`); } }
  if (g.turn === 1){ hl.btn.add('end'); return T('That’s everything for now. The player who goes first can’t attack on their first turn, so tap End turn.'); }
  if (best){ hl.btn.add('attack:' + best.i);
    return T(`Attack! Tap the glowing ⚔ ${best.att.name} button beside ${act.s.name} to do ${best.d} damage${best.ko ? `. That Knocks Out ${o.active.s.name}!` : '.'}`, `${best.notes.includes('weak') ? `${o.active.s.name} is weak to ${act.s.types[0]}, so the damage is doubled. ` : ''}Attacking ends your turn, so it always comes last.`); }
  { const sw = tr('switch'); if (sw && p.bench.some(m => bestAttack('me', m, o.active))){ hl.hand.add(sw[1]); return T(`Play ${sw[0].s.name} to swap in a Pokémon that can attack now.`, `${act.s.name} can’t attack this turn. Switch moves it to the Bench for free, which also cures Special Conditions.`); } }
  if (canRetreat(p, act)){
    const bi = p.bench.findIndex(m => bestAttack('me', m, o.active));
    if (bi >= 0){ hl.btn.add('retreat'); hl.uid.add(p.bench[bi].uid); return T(`Retreat ${act.s.name} and send in ${p.bench[bi].s.name}, which can attack right now.`, `Retreating costs ${act.s.retreat || 0} Energy from ${act.s.name} (shown beside Retreat), once per turn.`); }
  }
  hl.btn.add('end'); const nd = needOf(act);
  const block = act && act.s.attacks.map(a => attackBlock('me', act, a)).find(x => /Asleep|Paralyzed|can’t/.test(x));
  return T('Nothing more to do this turn. Tap End turn.', block ? block + '.' : nd.att && nd.n < 99 ? `${act.s.name} still needs ${needText(nd.att, act)} for ${nd.att.name}. Keep attaching one each turn.` : '');
}
function aiGustPickFor(who, l){ const a = bt.g[who].active; const ko = l.filter(m => { const b = bestAttack(who, a, m); return b && b.ko; }); return ko.sort((x, y) => prize(y.s) - prize(x.s))[0] || null; }

/* ---------- drawing it ---------- */
const art = (c, small) => `<img src="${realArtUrl(c.code, c.num, small)}" alt="" loading="lazy" decoding="async" onerror="this.style.visibility='hidden'">`;
function monHtml(m, side, where, i, t){
  const g = bt.g, hp = hpLeft(m), pc = Math.round(hp / m.s.hp * 100), ty = m.s.types[0] || 'Colorless';
  const sel = side === 'me' && g.sel && g.who === 'me' ? g.sel : null;
  const tgt = (g.need && g.need.uids.has(m.uid)) || (!!sel && (sel.k === 'energy' || (sel.k === 'retreat' && where === 'bench') || (sel.k === 'evo' && evoTargets(g.me, g.me.hand[sel.i]).includes(m))));
  const conds = condText(m), cls = ['bt-mon', where, t.hl.uid.has(m.uid) && (bt.hints || g.tut || g.need) ? 'bt-glow' : '', g.look === m.uid ? 'looked' : '', tgt ? 'target' : ''].filter(Boolean).join(' ');
  return `<button class="${cls}" data-bt="mon" data-side="${side}" data-where="${where}" data-i="${i}" data-uid="${m.uid}" style="--tc:${color(ty)}" aria-label="${esc(m.s.name)}, ${hp} of ${m.s.hp} HP${m.en.length ? ', ' + m.en.length + ' Energy' : ''}${conds.length ? ', ' + conds.join(', ') : ''}">
    <span class="bt-art">${art(m, true)}${m.en.length ? `<span class="bt-en">${m.en.map(e => pip(e)).join('')}</span>` : ''}${conds.length ? `<span class="bt-cond">${Object.keys(COND).filter(k => m.cond[k] || m.cond.rot === k).map(k => `<i title="${COND[k][1]}">${COND[k][0]}</i>`).join('')}</span>` : ''}</span>
    <span class="bt-plate"><span class="bt-nm">${pip(ty)}<b>${esc(m.s.name)}</b></span><span class="bt-hp${pc <= 30 ? ' low' : ''}"><i style="width:${pc}%"></i></span><small>${hp}/${m.s.hp}${where === 'active' ? ' HP' : ''}</small></span></button>`;
}
const slots = (list, side, t) => Array.from({length: bt.g.R.bench}, (_, i) => list[i] ? monHtml(list[i], side, 'bench', i, t) : '<span class="bt-empty" aria-hidden="true">Bench</span>').join('');
// the Play button only works when the card can go somewhere now: Basics during setup, anything on your own turn
const canTry = c => { const g = bt.g; if (g.over) return false; if (g.phase === 'setup') return c.kind === 'mon' && isBasic(c.s); return g.who === 'me'; };
function playLabel(c){ const g = bt.g; if (c.kind === 'energy') return 'Attach'; if (c.kind === 'trainer') return 'Play'; if (g.phase === 'setup' || isBasic(c.s)) return 'Play'; return 'Evolve'; }
function handHtml(c, i, t){
  const g = bt.g, sel = g.sel && g.sel.i === i, glow = t.hl.hand.has(i) && (bt.hints || g.tut);
  const cls = `bt-card ${c.kind}${sel ? ' sel' : ''}${glow ? ' bt-glow' : ''}`;
  const face = c.kind === 'energy' ? `<span class="bt-ecard" style="--tc:${color(c.t)}"><span class="bt-esym">${sym(c.t)}</span><b class="bt-ename">${esc(c.t)}</b></span>`
    : `<span class="bt-art">${art(c, true)}${c.kind === 'trainer' && !c.fx ? '<span class="bt-nofx">not played yet</span>' : ''}</span>`;
  const label = sel ? 'Cancel' : playLabel(c);
  return `<div class="bt-hc${glow ? ' pick' : ''}"><button class="${cls}" data-bt="zoom" data-i="${i}" aria-label="Look at ${esc(cardName(c))}">${face}</button><button class="bt-play${sel ? ' on' : ''}" data-bt="play" data-i="${i}" ${sel || canTry(c) ? '' : 'disabled'} aria-label="${esc(label + ' ' + cardName(c))}">${label}</button></div>`;
}
function attLines(m, live){
  const g = bt.g, full = g && g.R.full;
  return m.s.attacks.map(a => { const f = full ? attFx(a) : null;
    const note = !a.effect && !/[+×x]$/.test(String(a.damage || '')) ? '' : full ? (f.ok ? '<em class="ok">✓ Played in full rules.</em>' : '<em>Part of this text isn’t played yet: only what the app understands happens.</em>') : '<em>Learner mode: only the damage number counts.</em>';
    return `<div class="bt-latt"><span class="bt-cost">${a.cost.length ? a.cost.map(c => pip(c)).join('') : '<small>free</small>'}</span><b>${esc(a.name)}</b><span class="bt-dmg">${esc(String(a.damage || ''))}</span>${a.effect ? `<small>${txt(a.effect)}</small>` : ''}${note}</div>`; }).join('')
    + (m.s.abilities || []).map(a => { const f = full && abFx(a); return `<div class="bt-latt abil"><b>Ability: ${esc(a.name)}</b><small>${txt(a.effect)}</small><em${f && f.ok ? ' class="ok"' : ''}>${f && f.ok ? '✓ Played in full rules.' : full ? 'This Ability isn’t played yet.' : 'Abilities are played in full rules only.'}</em></div>`; }).join('');
}
function monDetails(m, live){
  const s = m.s, wt = x => (x || []).map(w => `${pip(w.type)} ${esc(w.type)} ${esc(w.value)}`).join(', ') || 'none', conds = live ? condText(m) : [];
  return `<h3>${esc(s.name)}</h3><p class="hint">${esc(stageLbl(s))}${s.from ? ' · evolves from ' + esc(s.from) : ''} · ${(s.types || []).map(t => pip(t) + ' ' + esc(t)).join(' ')}</p>
    <p><b>${live ? hpLeft(m) + ' / ' : ''}${s.hp} HP</b>${live ? (m.en.length ? ` · Energy: ${m.en.map(e => pip(e)).join('')}` : ' · no Energy yet') : ''}${conds.length ? ` · <b class="bt-condt">${conds.join(', ')}</b>` : ''}</p>
    ${attLines(m, live)}
    <p class="bt-wrr"><span>Weakness: ${wt(s.weak)}</span><span>Resistance: ${wt(s.resist)}</span><span>Retreat: ${s.retreat ? Array.from({length: s.retreat}, () => pip('Colorless')).join('') : 'free'}</span></p>
    <p class="hint">${bt.g && bt.g.R.full ? 'Prize cards' : 'Points'} if Knocked Out: ${prize(s)}</p>`;
}
function lookHtml(){
  const g = bt.g, f = g.look && findMon(g.look), m = f ? f.m : g.me.active; if (!m) return '<p class="hint">Tap any card to read it.</p>';
  return `<div class="bt-lookcard">${art(m, false).replace('<img ', `<img data-bt="zoomuid" data-uid="${m.uid}" `)}<div>${monDetails(m, true)}</div></div>`;
}
function zoomHtml(t){
  const g = bt.g, z = g.zoom; if (!z) return '';
  let c, live = false, actions = '', coach = '';
  if (z.uid){ const f = findMon(z.uid); if (!f){ g.zoom = null; return ''; } c = f.m; live = true;
    const u = f.w === 'me' ? abilityUse('me', c) : null;
    if (u) actions = `<button class="btn big" data-bt="ability" data-uid="${c.uid}" ${u.why ? 'disabled' : ''}>✨ Use Ability: ${esc(u.ab.name)}</button>${u.why ? `<p class="hint">${esc(u.why)}.</p>` : ''}`;
    if (f.w === 'me' && g.me.active === c && g.who === 'me' && g.phase === 'play') coach = `<p class="bt-zcoach">To attack, close this and tap one of the ⚔ attack buttons beside ${esc(c.s.name)}.</p>`;
    if (t.hl.uid.has(c.uid) && (bt.hints || g.tut)) coach = `<p class="bt-zcoach">🎓 Coach: ${esc(t.t)}${t.why ? ' ' + esc(t.why) : ''}</p>` + coach;
  } else { c = g.me.hand[z.i]; if (!c){ g.zoom = null; return ''; }
    const label = playLabel(c);
    actions = canTry(c) ? `<button class="btn big" data-bt="play" data-i="${z.i}">${label === 'Attach' ? 'Attach this Energy' : label === 'Evolve' ? 'Evolve with this card' : 'Play this card'}</button>` : `<p class="hint">${g.phase === 'setup' ? 'During setup only Basic Pokémon can be played. Everything else waits for your turn.' : 'You can play this on your turn.'}</p>`;
    if (t.hl.hand.has(z.i) && (bt.hints || g.tut)) coach = `<p class="bt-zcoach">🎓 Coach’s pick: ${esc(t.t)}${t.why ? ' ' + esc(t.why) : ''}</p>`;
  }
  const img = bigImg(c), body = cardText(c, live);
  return `<div class="bt-zoom" data-bt="zclose" role="dialog" aria-modal="true" aria-label="${esc(cardName(c))}"><div class="bt-zbox" data-stop="1"><div class="bt-zpic">${img}</div><div class="bt-ztext">${body}${coach}<div class="bt-zacts">${actions}<button class="btn ghost" data-bt="zclose">Close</button></div></div></div></div>`;
}
// a card's big picture and its words, for the card view and the picker's card view
const bigImg = c => c.kind === 'energy' ? `<span class="bt-ecard big" style="--tc:${color(c.t)}"><span class="bt-esym">${sym(c.t)}</span></span>` : `<img class="bt-zimg" src="${realArtUrl(c.code, c.num, false)}" alt="${esc(c.s.name)} card" onerror="this.style.visibility='hidden'">`;
const cardText = (c, live) => c.kind === 'energy' ? `<h3>Basic ${esc(c.t)} Energy</h3><p>Attach one Energy card to one of your Pokémon each turn. Attacks need the Energy symbols shown beside them; a ⭐ can be paid with any type.</p>`
    : c.kind === 'trainer' ? `<h3>${esc(c.s.name)}</h3><p class="hint">Trainer · ${esc(c.s.trainer || '')}</p><p>${txt(c.s.text || '')}</p>${c.fx ? '<p class="ok">✓ This card is played in full rules.</p>' : '<p class="hint">This card’s text isn’t played yet, so it does nothing here.</p>'}<p class="hint">${c.s.trainer === 'Supporter' ? 'Supporter: one per turn, and not on the very first turn of the game.' : 'Item: play as many as you like each turn.'}</p>`
    : monDetails(c, live);
const pickName = c => c.kind === 'energy' ? c.t + ' Energy' : c.s.name;
// v22.5: the picker's cards are sized to the window: the column count that gives the largest cards with every row on screen
function pickFit(n){
  const vw = innerWidth, vh = innerHeight, phone = vw <= 640, gap = 12, below = 70, minW = phone ? 120 : 130;
  const boxW = Math.min(1860, vw - 24) - (phone ? 30 : 42), avH = vh * .96 - (phone ? 26 : 36) - 160;
  let best = {w: 0, cols: 1};
  for (let cols = 1; cols <= n; cols++){ const rows = Math.ceil(n / cols);
    const w = Math.min((boxW - gap * (cols - 1)) / cols, ((avH - gap * (rows - 1)) / rows - below) * 63 / 88, 330);
    if (w > best.w) best = {w, cols}; }
  if (best.w < minW){ const cols = Math.max(1, Math.min(n, Math.floor((boxW + gap) / (minW + gap)))); best = {cols, w: Math.min(330, (boxW - gap * (cols - 1)) / cols)}; }
  return {cols: best.cols, w: Math.floor(best.w)};
}
function pickHtml(){
  const g = bt.g, k = g.pick; if (!k) return '';
  const ok = k.sel.size >= k.min && k.sel.size <= k.max, full = k.sel.size >= k.max && k.max > 1, fit = pickFit(k.cards.length);
  const label = k.sel.size < k.min ? `Pick ${k.min - k.sel.size}${k.sel.size ? ' more' : ''}` : k.sel.size ? `Take ${k.sel.size}` : 'Take none';
  return `<div class="bt-zoom" role="dialog" aria-modal="true" aria-label="${esc(k.title)}"><div class="bt-zbox pick" data-stop="1"><h3>${esc(k.title)}</h3>${k.why ? `<p class="hint">${esc(k.why)}</p>` : ''}<p class="hint">Tap a card to see it big and read it.</p>
    ${k.cards.length ? `<div class="bt-pgrid" style="--pw:${fit.w}px;--pc:${fit.cols}">${k.cards.map((c, i) => { const on = k.sel.has(i);
      return `<div class="bt-pcard${on ? ' on' : ''}"><button class="bt-pimg" data-bt="pkz" data-i="${i}" aria-label="Look at ${esc(pickName(c))}">${c.kind === 'energy' ? `<span class="bt-ecard" style="--tc:${color(c.t)}"><span class="bt-esym">${sym(c.t)}</span></span>` : `<span class="bt-art">${art(c, false)}</span>`}<span class="bt-pmag" aria-hidden="true">🔍</span>${on ? '<span class="bt-ptick" aria-hidden="true">✓</span>' : ''}</button>
        <b>${esc(pickName(c))}</b><button class="btn ${on ? '' : 'ghost'} bt-psel" data-bt="pk" data-i="${i}" aria-pressed="${on}" ${!on && full ? 'disabled' : ''}>${on ? '✓ Picked' : 'Pick'}</button></div>`; }).join('')}</div>` : '<p>There’s nothing that fits.</p>'}
    <div class="bt-zacts"><button class="btn big" data-bt="pkok" ${ok ? '' : 'disabled'}>${label}</button></div></div></div>${pickZoomHtml()}`;
}
// the picker's own card view: the card large, its words, and Pick from there
function pickZoomHtml(){
  const k = bt.g.pick; if (!k || k.zi == null) return ''; const i = k.zi, c = k.cards[i]; if (!c){ k.zi = null; return ''; }
  const on = k.sel.has(i), full = k.sel.size >= k.max && k.max > 1, n = k.cards.length;
  const nav = n > 1 ? `<button class="btn ghost" data-bt="pkzn" data-d="-1" aria-label="Previous card">‹ Previous</button><button class="btn ghost" data-bt="pkzn" data-d="1" aria-label="Next card">Next ›</button>` : '';
  return `<div class="bt-zoom over" data-bt="pkzclose" role="dialog" aria-modal="true" aria-label="${esc(pickName(c))}"><div class="bt-zbox big" data-stop="1"><div class="bt-zpic">${bigImg(c)}</div><div class="bt-ztext"><p class="hint">Card ${i + 1} of ${n}</p>${cardText(c, false)}
    <div class="bt-zacts"><button class="btn big" data-bt="pk" data-i="${i}" data-back="1" ${!on && full ? 'disabled' : ''}>${on ? '✓ Picked: tap to put it back' : 'Pick this card'}</button>${!on && full ? `<p class="hint">You’ve picked ${k.max} already. Put one back first.</p>` : ''}</div>
    <div class="bt-zacts">${nav}<button class="btn ghost" data-bt="pkzclose">Back to the cards</button></div></div></div></div>`;
}
const balls = n => Array.from({length: LEARN.win}, (_, i) => `<i class="bt-ball${i < n ? ' on' : ''}" aria-hidden="true"></i>`).join('');
const prizesHtml = p => `<span class="bt-prz" title="${p.prizes.length} Prize cards left">${p.prizes.map(() => '<i></i>').join('')}<small>${p.prizes.length} Prize${p.prizes.length === 1 ? '' : 's'}</small></span>`;
const RULES_LEARN = () => `<details class="bt-rules tile"><summary>How to play: Learner (2-minute read)</summary><ul>
    <li><b>Goal:</b> Knock Out the Rival’s Pokémon. Each Knock Out scores 1 point, 2 for a Pokémon ex, EX, GX or V, and 3 for a Mega ex, a TAG TEAM or a VMAX. First to ${LEARN.win} points wins. You also win if the Rival has no Pokémon left to send in.</li>
    <li><b>Your Pokémon:</b> one <b>Active</b> Pokémon does the fighting; up to ${LEARN.bench} wait on your <b>Bench</b>.</li>
    <li><b>Each turn</b> you draw a card, then in any order: put Basic Pokémon on your Bench, evolve, attach <b>one</b> Energy card, and retreat once. Then attack. <b>Attacking ends your turn.</b></li>
    <li><b>Evolving:</b> put a Stage 1 card on the Pokémon it evolves from (Stage 2 on the Stage 1). Not on a Pokémon that came into play this turn, and not on either player’s first turn. Damage and Energy stay on.</li>
    <li><b>Attacks</b> need the Energy shown beside them. A ⭐ (Colorless) can be paid with any type. <b>Weakness</b> doubles the damage; <b>Resistance</b> takes 30 off.</li>
    <li><b>Retreat:</b> discard Energy equal to the Retreat cost to swap your Active with a Benched Pokémon, once a turn. The player who goes first can’t attack on their first turn.</li>
    <li><b>Trainers:</b> a Learner deck has a few simple ones. <b>Potion</b> heals, <b>Switch</b> swaps your Active Pokémon with a Benched one for free, and a draw card gives you more cards. Items: as many as you like a turn. Supporters: one a turn.</li>
    <li><b>Left out of Learner:</b> Abilities, the extra text on attacks, Special Conditions and Prize cards. Full rules has them.</li></ul></details>`;
const RULES_FULL = `<details class="bt-rules tile"><summary>How to play: Full rules (3-minute read)</summary><ul>
    <li><b>Goal:</b> take all 6 of your Prize cards. You take 1 for each Knock Out, 2 for a Pokémon ex or V, 3 for a Mega Evolution ex or VMAX. You also win if the Rival has no Pokémon in play, or can’t draw at the start of their turn.</li>
    <li><b>Setup:</b> 60-card decks, 7-card hands. Put a Basic Pokémon in the Active Spot and up to 5 on the Bench. No Basic means a mulligan: reshuffle and redraw, and the other player may draw a card for each one. Then 6 Prize cards go aside face down.</li>
    <li><b>Each turn:</b> draw a card, then in any order: Basics to the Bench, evolve, attach <b>one</b> Energy, play any number of <b>Items</b> and <b>one Supporter</b>, use Abilities, retreat once. Then attack, which ends your turn.</li>
    <li><b>First turn:</b> the player who goes first can’t attack or play a Supporter. Nobody can evolve on their own first turn, or evolve a Pokémon the turn it was played.</li>
    <li><b>Weakness</b> doubles damage to the Active Pokémon; <b>Resistance</b> takes 30 off. Neither applies to Benched Pokémon.</li>
    <li><b>Special Conditions</b> (only on the Active Pokémon): <b>Asleep</b> can’t attack or retreat, flip each checkup to wake. <b>Paralyzed</b> can’t attack or retreat, wears off after its owner’s next turn. <b>Confused</b>: flip before attacking, tails means the attack fails and it takes 30. <b>Poisoned</b>: 10 damage each checkup. <b>Burned</b>: 20 damage each checkup, then flip to recover. Going to the Bench or evolving cures them all.</li>
    <li><b>What this app plays:</b> card text is read from the real card. Attack effects such as coin flips, Special Conditions, Bench damage, healing, drawing, searching and switching are played. Text it doesn’t understand yet is marked on the card, and Trainer cards it can’t play stay out of decks. Pokémon Tools, Stadiums and Special Energy aren’t used yet.</li></ul></details>`;
const LVDESC = {easy: 'a weaker Rival deck, and it plays gently', normal: 'a fair Rival deck, and it plays well', hard: 'the Rival’s strongest deck, and it plays its best'};
function gaugeHtml(){ const i = Math.max(0, LEVELS.findIndex(l => l[0] === bt.level));
  return `<div class="bt-gauge" role="group" aria-label="Difficulty"><span class="bt-glab">Rival</span><span class="bt-gbars">${LEVELS.map(([k, n], j) => `<button data-bt="level" data-l="${k}" class="lv${j}${j <= i ? ' on' : ''}" aria-pressed="${j === i}" title="${n}: ${LVDESC[k]}" aria-label="${n}: ${LVDESC[k]}"><i></i></button>`).join('')}</span><b>${LEVELS[i][1]}</b></div>`; }
const titleHtml = tools => `<div class="bt-top"><div class="bt-tl">${gaugeHtml()}</div><h1 class="bt-title">Battle</h1><div class="bt-tr">${tools || ''}</div></div>`;
const WHY = {prizes: 'Prize cards', bench: 'no Pokémon left', deckout: 'deck ran out'};
function resultsHtml(){
  const list = Array.isArray(prefs.btResults) ? prefs.btResults : []; if (!list.length) return '';
  const tally = f => { const l = list.filter(f), w = l.filter(r => r.w === 'me').length; return [w, l.length - w]; };
  const parts = [['guided', 'Guided'], ...LEVELS].map(([k, n]) => [n, tally(r => r.l === k)]).filter(([, [w, l]]) => w + l);
  const [W, Lo] = tally(() => true);
  const when = d => new Date(d).toLocaleString(undefined, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
  const why = r => r.m === 'learn' && r.why === 'prizes' ? `${LEARN.win} points` : WHY[r.why] || r.why;
  return `<section class="tile bt-results"><div class="bt-dhead"><h2>Your matches</h2><span class="hint">${list.length} played</span></div>
    <p class="bt-rsum"><b>${W} won</b> · ${Lo} lost${parts.length ? ' · ' + parts.map(([n, [w, l]]) => `${n} ${w}–${l}`).join(' · ') : ''}</p>
    <div class="bt-rtab"><table><thead><tr><th>When</th><th>Mode</th><th>Level</th><th>Decks</th><th>Result</th><th>Turns</th></tr></thead><tbody>
    ${list.slice(0, 12).map(r => `<tr class="${r.w === 'me' ? 'win' : 'loss'}"><td>${esc(when(r.d))}</td><td>${r.m === 'full' ? 'Full rules' : 'Learner'}</td><td>${esc(r.l === 'guided' ? 'Guided' : (LEVELS.find(l => l[0] === r.l) || ['', r.l])[1])}</td><td>${r.me ? pip(r.me) : ''} ${esc(typeName(r.me || 'auto'))} vs ${r.ai ? pip(r.ai) : ''} ${esc(typeName(r.ai || 'auto'))}</td><td><b>${r.w === 'me' ? 'Won' : 'Lost'}</b> <small>(${esc(why(r))})</small></td><td>${r.t || ''}</td></tr>`).join('')}
    </tbody></table></div></section>`;
}
function renderDeck(){
  restoreDecks();
  const full = bt.mode === 'full';
  if (!full && !bt.deck && !bt.loading && !bt.err && !bt.auto && (bt.src === 'any' || Object.keys(owned).length)){ bt.auto = true; makeLearn(bt.src === 'any'); return; }
  const modeBar = `<div class="bt-modes" role="group" aria-label="Game mode"><button data-bt="mode" data-m="learn" aria-pressed="${!full}"><b>Learner</b><small>20 cards · first to 3 points · coach</small></button><button data-bt="mode" data-m="full" aria-pressed="${full}"><b>Full rules</b><small>60 cards · 6 Prize cards · Trainers and effects</small></button></div>`;
  const head = `${titleHtml()}<p class="sub bt-intro">Pokémon TCG matches against the computer. A coach tells you what to do next and why, so you learn the real rules as you play. Tap any card to read it big.</p>${modeBar}`;
  const loadErr = `${bt.loading ? `<p class="bt-load"><span class="spin"></span> ${esc(bt.loading)}</p>` : ''}${bt.err ? `<p class="bt-err">${esc(bt.err)}</p><p><button class="btn" data-bt="build">Try again</button>${full ? '' : ' <button class="btn ghost" data-bt="src" data-s="any">Use any cards</button>'}</p>` : ''}`;
  const tile = x => `<button class="bt-dcard" data-view="${esc(x.key)}" title="${esc(x.s.name)}"><span class="bt-art">${art(x, true)}${x.n > 1 ? `<span class="bt-x">×${x.n}</span>` : ''}</span><b>${isMon(x.s) ? pip(x.s.types[0] || 'Colorless') : ''}${esc(x.s.name)}</b><small>${isMon(x.s) ? x.s.hp + ' HP' : esc(x.s.trainer)}</small></button>`;
  const trTiles = trs => { const gr = {}; for (const x of trs){ const q = gr[x.key] || (gr[x.key] = {...x, n: 0}); q.n++; } return Object.values(gr).map(tile).join(''); };
  const enTile = energy => { const en = {}; for (const t of energy) en[t] = (en[t] || 0) + 1; return `<div class="bt-dcard en"><span class="bt-elist">${Object.entries(en).map(([t, n]) => `<span>${pip(t, true)} ×${n}</span>`).join('')}</span><b>${energy.length} Energy</b><small>${Object.keys(en).map(esc).join(' and ')}</small></div>`; };
  if (!full){
    const d = bt.deck, counts = typeCounts(bt.src === 'any' ? poolMons() : ownedMons().filter(x => bt.stats[x.key] && isMon(bt.stats[x.key])).map(x => ({...x, s: bt.stats[x.key]})));
    const types = Object.entries(counts).sort((a, b) => b[1] - a[1]), tutDone = !!prefs.btTut;
    const worth = d && !d.borrowed ? d.mons.reduce((n, x) => n + ((cardOf(x.code, x.num) || {}).reg || 0), 0) : 0;
    $('#main').innerHTML = `${head}
      <ol class="bt-how tile"><li><b>Build a deck</b>: 10 Pokémon, 3 Trainers and 7 Energy.</li><li><b>Take turns:</b> draw, play Pokémon, attach Energy, attack.</li><li><b>Score ${LEARN.win} points</b> of Knock Outs to win.</li></ol>
      <section class="bt-deckbox tile">
        <div class="bt-dhead"><h2>Your deck${d ? `: ${esc(typeName(d.type))}` : ''}</h2>${d && !d.borrowed ? `<span class="hint">Your cards are worth ${money(worth)}</span>` : ''}</div>
        <div class="bt-types" role="group" aria-label="Cards to use"><button data-bt="src" data-s="mine" aria-pressed="${bt.src === 'mine'}">📒 My binder</button><button data-bt="src" data-s="any" aria-pressed="${bt.src === 'any'}">🌐 Any cards</button></div>
        ${types.length ? `<div class="bt-types" role="group" aria-label="Deck type"><button data-bt="type" data-t="auto" aria-pressed="${bt.type === 'auto'}">Surprise me</button>${types.map(([t, n]) => `<button data-bt="type" data-t="${esc(t)}" aria-pressed="${bt.type === t}" style="--tc:${color(t)}">${pip(t)} ${esc(t)} <small>${n}</small></button>`).join('')}</div>` : ''}
        ${loadErr}
        ${d && !bt.loading ? `<div class="bt-decklist">${d.mons.map(x => tile(x)).join('')}${trTiles(d.trs || [])}${enTile(d.energy)}</div>
          <p class="hint">${d.mons.length} Pokémon + ${(d.trs || []).length} Trainers + ${d.energy.length} Energy = ${d.mons.length + (d.trs || []).length + d.energy.length} cards${d.borrowed ? ', picked from any English cards' : ', from your binder'}. Tap a card to see it big.</p>
          <div class="bt-go">${!tutDone ? '<button class="btn big" data-bt="start" data-tut="1">▶ Start the guided first match</button><button class="btn ghost" data-bt="start" data-tut="0">Quick match</button>' : '<button class="btn big" data-bt="start" data-tut="0">▶ Play a match</button><button class="btn ghost" data-bt="start" data-tut="1">Guided match again</button>'}<button class="btn ghost" data-bt="build">🔀 New deck</button></div>` : ''}
        ${!d && !bt.loading && !bt.err ? '<p><button class="btn" data-bt="build">Build my deck</button></p>' : ''}
      </section>${resultsHtml()}${RULES_LEARN()}
      <p class="hint">Card details come from TCGdex. Only English cards are used. Nothing here changes your collection.</p>`;
    return;
  }
  const d = bt.full, groups = {};
  if (d) for (const x of d.list){ const g = groups[x.key] || (groups[x.key] = {...x, n: 0}); g.n++; }
  const g2 = Object.values(groups), pm = g2.filter(x => isMon(x.s)), tr = g2.filter(x => !isMon(x.s));
  const nM = d ? d.list.filter(x => isMon(x.s)).length : 0, nT = d ? d.list.length - nM : 0;
  const lineTypes = {}; for (const l of lines(poolMons())) if (l.type !== 'Colorless') lineTypes[l.type] = (lineTypes[l.type] || 0) + 1;
  $('#main').innerHTML = `${head}
    <section class="bt-deckbox tile">
      <div class="bt-dhead"><h2>Your 60-card deck${d ? `: ${esc(typeName(d.type))}` : ''}</h2><span class="hint">Built from any English cards</span></div>
      ${Object.keys(lineTypes).length ? `<div class="bt-types" role="group" aria-label="Deck type"><button data-bt="ftype" data-t="auto" aria-pressed="${bt.ftype === 'auto'}">Surprise me</button>${Object.entries(lineTypes).sort((a, b) => b[1] - a[1]).map(([t, n]) => `<button data-bt="ftype" data-t="${esc(t)}" aria-pressed="${bt.ftype === t}" style="--tc:${color(t)}">${pip(t)} ${esc(t)} <small>${n}</small></button>`).join('')}</div>` : ''}
      ${loadErr}
      ${d && !bt.loading ? `<h3 class="bt-gh">Pokémon (${nM})</h3><div class="bt-decklist">${pm.map(tile).join('')}</div>
        <h3 class="bt-gh">Trainers (${nT})</h3><div class="bt-decklist">${tr.map(tile).join('')}</div>
        <h3 class="bt-gh">Energy (${d.energy.length})</h3><div class="bt-decklist">${enTile(d.energy)}</div>
        <p class="hint">${nM} Pokémon + ${nT} Trainers + ${d.energy.length} Energy = ${nM + nT + d.energy.length} cards. Tap a card to see it big. Each “New deck” may read one more set, so the card pool grows.</p>
        <div class="bt-go"><button class="btn big" data-bt="start" data-tut="0">▶ Play a full match</button><button class="btn ghost" data-bt="build">🔀 New deck</button></div>` : ''}
      ${!d && !bt.loading && !bt.err ? '<p><button class="btn big" data-bt="build">Build a 60-card deck</button></p><p class="hint">The first time, this reads two whole sets of English cards (Pokémon and Trainers), which takes a minute.</p>' : ''}
    </section>${resultsHtml()}${RULES_FULL}
    <p class="hint">Card details come from TCGdex. Only English cards are used. Nothing here changes your collection.</p>`;
}
function render(){
  if (P.view.name !== 'battle') return;
  injectCss();
  const g = bt.g;
  if (!g) return renderDeck();
  const p = g.me, o = g.ai, R = g.R, t = safeTip(), myTurn = g.who === 'me' && g.phase === 'play' && !g.need && !g.pick && !g.over && !g.busy;
  const act = p.active, coach = bt.hints || g.tut;
  const attacks = act && g.phase === 'play' ? act.s.attacks.map((a, i) => { const block = attackBlock('me', act, a), r = estimate('me', act, a, o.active), ok = myTurn && !block;
    return `<button class="bt-att${ok ? ' ready' : ''}${t.hl.btn.has('attack:' + i) && coach ? ' bt-glow' : ''}" data-bt="attack" data-i="${i}" ${ok ? '' : 'disabled'} aria-label="${esc((ok ? 'Attack with ' : '') + a.name + (r.d ? ', about ' + r.d + ' damage' : '') + (block ? '. ' + block : ''))}" title="${esc(block || a.effect || '')}"><span class="bt-cost">${a.cost.length ? a.cost.map(c => pip(c)).join('') : '<small>free</small>'}</span><b>${esc(a.name)}</b><span class="bt-dmg">${r.d ? r.d + (r.notes.includes('weak') ? '<small>×2</small>' : r.notes.includes('resist') ? '<small>−30</small>' : '') : '–'}</span>${ok ? '<span class="bt-go-pill" aria-hidden="true">⚔ Attack</span>' : ''}${block && block !== 'No attacking on the first turn' || (block && g.turn === 1) ? `<small class="bt-why">${esc(block)}</small>` : R.full && a.effect ? `<small class="bt-why">${txt(a.effect.length > 90 ? a.effect.slice(0, 88) + '…' : a.effect)}</small>` : ''}</button>`; }).join('') : '';
  const attHead = act && g.phase === 'play' && !g.over ? `<p class="bt-atthead">${esc(act.s.name)}’s attacks${myTurn && act.s.attacks.some(a => !attackBlock('me', act, a)) ? ': <b>tap one to attack</b>' : ''}</p>` : '';
  const retreatOK = myTurn && canRetreat(p, act);
  const flash = g.flash ? `<p class="bt-flash${g.flashWarn ? ' warn' : ''}">${g.flashWarn ? '' : '💡 '}${esc(g.flash)}</p>` : '';
  const score = w => R.full ? prizesHtml(g[w]) : `<span class="bt-balls" title="${g[w].pts} of ${R.win} points">${balls(g[w].pts)}</span>`;
  const status = R.full ? `<span class="bt-count">${p.supDone ? '✓ Supporter played' : g.who === 'me' && g.phase === 'play' && g.turn > 1 ? 'Supporter: not yet' : ''}</span>` : '';
  const needBar = g.need && g.need.cancel ? `<button class="btn ghost" data-bt="ncancel">Cancel</button>` : '';
  const coachBox = inMat => `<div class="bt-coach${inMat ? ' inmat' : ' aside'}${coach || g.need || g.pick ? '' : ' quiet'}" role="status" aria-live="polite">
        ${coach || g.need ? `<span class="bt-prof" aria-hidden="true">🎓</span><div><b class="bt-ttl">${g.over ? 'Match over' : g.need ? 'Your choice' : g.phase === 'setup' ? 'Setting up' : g.who === 'me' ? 'Your turn' : 'Rival’s turn'}</b>${flash}<p>${esc(t.t)}</p>${t.why ? `<p class="bt-whyline">${esc(t.why)}</p>` : ''}${needBar}</div>`
          : `<div>${flash}<p><b>${g.over ? 'Match over.' : g.phase === 'setup' ? 'Set up: play Basics, then Ready.' : g.who === 'me' ? 'Your turn.' : 'Rival’s turn…'}</b></p></div>`}
      </div>`;
  const tools = `<div class="bt-tools"><span class="bt-mode">${R.full ? 'Full rules' : 'Learner'}</span><button class="iconbtn" data-bt="hints" aria-pressed="${bt.hints}">💡 Coach ${bt.hints ? 'on' : 'off'}</button><button class="iconbtn" data-bt="quit">${g.over ? 'Back to deck' : 'Leave match'}</button></div>`;
  $('#main').innerHTML = `<div class="bt-wrap">
    <aside class="bt-side">
      ${coachBox(false)}
      <section class="tile bt-log"><h2>What happened</h2><ol>${g.log.slice(0, 30).map(l => `<li class="${l.who}">${esc(l.t)}</li>`).join('')}</ol></section>
      ${R.full ? RULES_FULL : RULES_LEARN()}
    </aside>
    <div class="bt-main">${titleHtml(tools)}
    <div class="bt-mat${R.full ? ' full' : ''}${g.who === 'ai' ? ' ai-turn' : ''}">
      <div class="bt-bar ai"><b>Rival</b>${score('ai')}<span class="bt-count">Deck ${o.deck.length}</span><span class="bt-backs" title="Cards in the Rival’s hand">${o.hand.slice(0, 12).map(() => '<i></i>').join('')}<small>${o.hand.length} in hand</small></span>${R.full ? `<span class="bt-count">Discard ${o.discard.length}</span>` : ''}</div>
      <div class="bt-row ai"><div class="bt-cell l"></div>
      <div class="bt-act ai">${o.active ? monHtml(o.active, 'ai', 'active', 0, t) : '<span class="bt-empty big">Active</span>'}</div>
      <div class="bt-bench ai">${slots(o.bench, 'ai', t)}</div></div>
      ${coachBox(true)}
      <div class="bt-row me"><div class="bt-cell l">
        ${g.phase === 'setup' ? `<div class="bt-acts"><button class="btn big${t.hl.btn.has('ready') && coach ? ' bt-glow' : ''}" data-bt="ready" ${act ? '' : 'disabled'}>Ready</button></div>`
          : g.over ? `<div class="bt-acts bt-result"><p class="bt-big">${g.over.winner === 'me' ? '🏆 You win!' : 'The Rival wins'}</p><p class="hint">${g.over.why === 'bench' ? (g.over.winner === 'me' ? 'The Rival had no Pokémon left in play.' : 'You had no Pokémon left in play.') : g.over.why === 'deckout' ? (g.over.winner === 'me' ? 'The Rival couldn’t draw a card at the start of its turn.' : 'You couldn’t draw a card at the start of your turn.') : R.full ? `${g.over.winner === 'me' ? 'You' : 'The Rival'} took all 6 Prize cards.` : `${g.over.winner === 'me' ? 'You' : 'The Rival'} reached ${R.win} points.`}</p><button class="btn big" data-bt="start" data-tut="0">Rematch</button><button class="btn ghost" data-bt="quit">Change deck</button></div>`
          : act ? `<div class="bt-acts">${attHead}${attacks}<div class="bt-row2"><button class="iconbtn${(t.hl.btn.has('retreat') && coach) || (g.sel && g.sel.k === 'retreat') ? ' bt-glow' : ''}" data-bt="retreat" ${retreatOK || (g.sel && g.sel.k === 'retreat') ? '' : 'disabled'} aria-pressed="${!!(g.sel && g.sel.k === 'retreat')}" title="Discard ${act.s.retreat || 0} Energy to swap with a Benched Pokémon">↩ Retreat ${act.s.retreat ? Array.from({length: act.s.retreat}, () => pip('Colorless')).join('') : '(free)'}</button><button class="btn${t.hl.btn.has('end') && coach ? ' bt-glow' : ''}" data-bt="end" ${myTurn ? '' : 'disabled'}>End turn</button></div></div>` : ''}
      </div>
      <div class="bt-act me">${act ? monHtml(act, 'me', 'active', 0, t) : '<span class="bt-empty big">Active</span>'}</div>
      <div class="bt-bench me">${slots(p.bench, 'me', t)}</div></div>
      <div class="bt-hand" aria-label="Your hand" style="--hn:${Math.max(p.hand.length, 1)}">${p.hand.map((c, i) => handHtml(c, i, t)).join('') || '<span class="hint">Your hand is empty.</span>'}</div>
      <div class="bt-bar me"><b>You</b>${score('me')}<span class="bt-count">Deck ${p.deck.length}</span>${R.full ? `<span class="bt-count">Discard ${p.discard.length}</span>` : ''}<span class="bt-count">${p.energyDone ? '✓ Energy attached' : g.phase === 'play' && g.who === 'me' ? 'Energy: not yet this turn' : ''}</span>${status}</div>
    </div>
    </div>
  </div>${pickHtml() || zoomHtml(t)}`;
  for (const f of g.fx){ const el = document.querySelector(`.bt-mon[data-uid="${f.uid}"]`); if (!el) continue; el.classList.add('hit'); const s = document.createElement('span'); s.className = 'bt-float'; s.textContent = f.t; el.appendChild(s); }
  g.fx = [];
}

/* ---------- taps ---------- */
document.addEventListener('click', e => {
  if (P.view.name !== 'battle') return;
  const g = bt.g;
  if (e.target.closest('[data-stop]') && !e.target.closest('[data-bt]')) return;
  const el = e.target.closest('[data-bt]'); if (!el || el.disabled) return;
  const a = el.dataset.bt;
  if (a === 'mode'){ bt.mode = el.dataset.m; prefs.btMode = bt.mode; P.savePrefs(); bt.err = ''; render(); if (bt.mode === 'full' && !bt.full && !prefs.btFull && !bt.loading) makeFull(); return; }
  if (a === 'src'){ bt.src = el.dataset.s; prefs.btSrc = bt.src; P.savePrefs(); bt.err = ''; makeLearn(bt.src === 'any'); return; }
  if (a === 'type'){ bt.type = el.dataset.t; prefs.btType = bt.type; P.savePrefs(); makeLearn(bt.src === 'any'); return; }
  if (a === 'ftype'){ bt.ftype = el.dataset.t; prefs.btFType = bt.ftype; P.savePrefs(); makeFull(); return; }
  if (a === 'build'){ if (bt.mode === 'full') makeFull(); else makeLearn(bt.src === 'any'); return; }
  if (a === 'start'){ beginMatch(el.dataset.tut === '1'); return; }
  if (a === 'level'){ const k = el.dataset.l, n = (LEVELS.find(l => l[0] === k) || [k, k])[1]; if (k === bt.level) return; bt.level = k; prefs.btLevel = k; P.savePrefs();
    if (g && !g.over) log('sys', `Difficulty: ${n}. The Rival plays that way from now on; its deck changes from the next match.`); render(); return; }
  if (a === 'hints'){ bt.hints = !bt.hints; prefs.btHints = bt.hints; P.savePrefs(); render(); return; }
  if (a === 'quit'){ if (g && !g.over && !confirm('Leave this match? It won’t be saved.')) return; bt.g = null; render(); return; }
  if (!g) return;
  if (a === 'zclose'){ if (e.target.closest('[data-stop]') && el.closest('[data-stop]') === null) return; g.zoom = null; render(); return; }
  if (a === 'pk'){ const k = g.pick, i = +el.dataset.i; if (k.sel.has(i)) k.sel.delete(i); else { if (k.max === 1) k.sel.clear(); if (k.sel.size < k.max) k.sel.add(i); } if (el.dataset.back) k.zi = null; render(); return; }
  if (a === 'pkz'){ g.pick.zi = +el.dataset.i; render(); return; }
  if (a === 'pkzn'){ const k = g.pick, n = k.cards.length; k.zi = (k.zi + +el.dataset.d + n) % n; render(); return; }
  if (a === 'pkzclose'){ if (e.target.closest('[data-stop]') && el.closest('[data-stop]') === null) return; g.pick.zi = null; render(); return; }
  if (a === 'pkok'){ const k = g.pick; if (k.sel.size < k.min || k.sel.size > k.max) return; g.pick = null; const r = k.res; render(); r([...k.sel].sort((x, y) => x - y)); return; }
  if (a === 'ncancel'){ const n = g.need; g.need = null; render(); n.res(null); return; }
  if (a === 'zoom'){ g.zoom = {i: +el.dataset.i}; render(); return; }
  if (a === 'zoomuid'){ g.zoom = {uid: +el.dataset.uid}; render(); return; }
  if (a === 'mon') return tapMon(el);
  if (g.over || g.pick) return;
  if (a === 'ability'){ const f = findMon(+el.dataset.uid); if (f && f.w === 'me' && g.who === 'me' && !g.busy && !g.need) useAbility('me', f.m); return; }
  if (g.need) return say('First make the choice the coach is asking for.');
  if (g.busy) return;
  g.flash = '';
  if (g.phase === 'setup'){
    if (a === 'play'){ g.zoom = null; return setupPlay(+el.dataset.i); }
    if (a === 'ready' && g.me.active){ ready(); return; }
    return;
  }
  if (g.who !== 'me') return say('Hang on, it’s the Rival’s turn.');
  if (a === 'play'){ g.zoom = null; return play(+el.dataset.i); }
  if (a === 'attack'){ g.sel = null; doAttack('me', +el.dataset.i); return; }
  if (a === 'retreat'){ g.sel = g.sel && g.sel.k === 'retreat' ? null : {k: 'retreat', i: -1}; render(); return; }
  if (a === 'end'){ log('me', 'You ended your turn.'); endTurn(); return; }
});
// a safety net for the player's own moves: if one hits an error, unlock the buttons so the match can go on
window.addEventListener('unhandledrejection', e => { const g = bt.g; if (!g || g.over || P.view.name !== 'battle') return; report(e.reason);
  if (g.who === 'me') recover(g, 'That move hit a problem in the app, so the match picked up from where it stopped.'); });
document.addEventListener('keydown', e => { const g = bt.g; if (!g || P.view.name !== 'battle') return;
  const k = g.pick; if (k && k.zi != null){ const n = k.cards.length;
    if (e.key === 'Escape'){ k.zi = null; render(); } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft'){ k.zi = (k.zi + (e.key === 'ArrowRight' ? 1 : -1) + n) % n; render(); } return; }
  if (e.key === 'Escape' && g.zoom){ g.zoom = null; render(); } });
// the picker refits its cards when the window changes size
let pickRT = 0; addEventListener('resize', () => { clearTimeout(pickRT); pickRT = setTimeout(() => { const g = bt.g; if (g && g.pick && P.view.name === 'battle') render(); }, 150); });
function setupPlay(i){
  const g = bt.g, p = g.me, c = p.hand[i];
  if (!c || c.kind !== 'mon' || !isBasic(c.s)) return say(!c ? '' : c.kind === 'energy' ? 'Energy cards wait until the match starts. During setup you only place Basic Pokémon.' : c.kind === 'trainer' ? 'Trainer cards wait until the match starts. During setup you only place Basic Pokémon.' : `${c.s.name} is an Evolution card, so it can’t start in play. It has to evolve from ${c.s.from || 'another Pokémon'} later.`);
  if (!p.active) p.active = c; else if (p.bench.length < g.R.bench) p.bench.push(c); else return say(`Your Bench is full (${g.R.bench} spots).`);
  p.hand.splice(i, 1); c.inPlay = 0; render();
}
async function play(i){
  const g = bt.g, p = g.me, c = p.hand[i]; if (!c) return;
  if (g.sel && g.sel.i === i){ g.sel = null; return render(); }
  if (c.kind === 'energy'){ if (p.energyDone) return say('You’ve already attached an Energy this turn (one per turn).'); g.sel = {k: 'energy', i}; return render(); }
  if (c.kind === 'trainer'){ const why = trainerProblem('me', c); if (why) return say(why); g.sel = null; g.busy = true; await playTrainer('me', i); g.busy = false; return render(); }
  if (isBasic(c.s)){ if (p.bench.length >= g.R.bench) return say(`Your Bench is full (${g.R.bench} spots).`);
    p.hand.splice(i, 1); c.inPlay = g.turn; p.bench.push(c); g.sel = null; log('me', `You put ${c.s.name} on your Bench.`); return render(); }
  if (g.turn <= 2) return say('No evolving on either player’s first turn. Keep it for your next turn.');
  const ts = evoTargets(p, c);
  if (!ts.length){ const there = mons(p).some(m => m.s.name.toLowerCase() === String(c.s.from).toLowerCase());
    return say(there ? `${c.s.from} only just came into play or already evolved this turn. Evolve it next turn.` : `${c.s.name} evolves from ${c.s.from}. You need ${c.s.from} in play first.`); }
  if (ts.length === 1){ const old = ts[0].s.name, n = evolve(p, i, ts[0]); log('me', `You evolved ${old} into ${n.s.name}.`); teach('evolve', `${old} evolved into ${n.s.name}: ${n.s.hp} HP now, with its damage and Energy kept.`); return render(); }
  g.sel = {k: 'evo', i}; render();
}
function tapMon(el){
  const g = bt.g, side = el.dataset.side, where = el.dataset.where, i = +el.dataset.i, p = g[side], m = where === 'active' ? p.active : p.bench[i];
  if (!m) return;
  if (g.need){ if (g.need.uids.has(m.uid)){ const n = g.need; g.need = null; g.flash = ''; render(); n.res(m); } else say('Tap one of the glowing Pokémon.'); return; }
  if (side === 'me' && g.sel && g.who === 'me' && !g.busy){
    const sel = g.sel; g.flash = '';
    if (sel.k === 'energy'){ const ty = attach(p, sel.i, m); g.sel = null; log('me', `You attached a ${ty} Energy to ${m.s.name}.`);
      teach('energy', `Energy powers attacks. ${m.s.name} now has ${m.en.length} Energy. Check the symbols beside each attack to see what it needs.`); return render(); }
    if (sel.k === 'evo'){ const c = p.hand[sel.i];
      if (!evoTargets(p, c).includes(m)) return say(`${c.s.name} evolves from ${c.s.from}, not ${m.s.name}.`);
      const old = m.s.name, n = evolve(p, sel.i, m); g.sel = null; log('me', `You evolved ${old} into ${n.s.name}.`);
      teach('evolve', `${old} evolved into ${n.s.name}: ${n.s.hp} HP now, with its damage and Energy kept.`); return render(); }
    if (sel.k === 'retreat'){
      if (where !== 'bench') return say('Tap one of your Benched Pokémon to swap in.');
      const old = p.active.s.name; retreat(p, i); g.sel = null; log('me', `You retreated ${old} and sent in ${p.active.s.name}.`); return render(); }
  }
  g.look = m.uid; g.zoom = {uid: m.uid}; render();
}

/* ---------- styles for v21 (the v18 styles stay in app.html) ---------- */
let cssDone = false;
function injectCss(){ if (cssDone) return; cssDone = true; const s = document.createElement('style'); s.textContent = `
.bt-modes{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:0 0 12px}
.bt-modes button{display:flex;flex-direction:column;align-items:flex-start;gap:2px;border:1px solid var(--line);background:var(--page);border-radius:14px;padding:10px 14px;text-align:left;color:var(--ink)}
.bt-modes button b{font:700 16px var(--f-display)}.bt-modes button small{color:var(--muted);font-size:12.5px}
.bt-modes button[aria-pressed="true"]{border-color:var(--accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 35%,transparent);background:color-mix(in srgb,var(--accent) 8%,var(--page))}
.bt-gh{font-size:15px;margin:14px 0 8px}.bt-tag.tr{color:#1f5fa8}
.bt-x{position:absolute;right:4px;bottom:4px;background:rgba(10,16,30,.78);color:#fff;font:800 12px var(--f-mono);padding:2px 6px;border-radius:7px}
.bt-mode{font:600 12px var(--f-body);color:var(--accent);vertical-align:middle;margin-left:6px;border:1px solid currentColor;border-radius:99px;padding:2px 8px}
.bt-hand{align-items:flex-end}
.bt-hc{flex:none;display:flex;flex-direction:column;gap:5px;width:var(--hw,84px);scroll-snap-align:start}
.bt-hc .bt-card{width:100%}
.bt-play{border:0;border-radius:9px;background:var(--accent);color:var(--accent-ink);font-weight:800;font-size:12.5px;letter-spacing:.03em;padding:6px 0;box-shadow:0 2px 6px rgba(0,0,0,.18)}
.bt-play.on{background:var(--ink);color:var(--page)}
.bt-play:disabled{opacity:.35;box-shadow:none}
.bt-hc.pick .bt-card{transform:translateY(-12px) scale(1.04)}
.bt-hc.pick .bt-play{box-shadow:0 0 0 2px #ffd23f,0 0 12px 2px rgba(255,200,40,.7)}
.bt-cond{position:absolute;right:3px;top:3px;display:flex;gap:2px}.bt-cond i{font-style:normal;background:rgba(255,255,255,.92);border-radius:99px;font-size:12px;line-height:1;padding:2px 3px;box-shadow:0 1px 3px rgba(0,0,0,.3)}
.bt-condt{color:#b3261e}
.bt-prz{display:inline-flex;align-items:center;gap:2px}.bt-prz i{width:11px;height:15px;border-radius:2px;background:linear-gradient(135deg,#e8344e,#9a1430);border:1px solid #fff;box-shadow:0 1px 2px rgba(0,0,0,.25)}.bt-prz small{margin-left:5px;color:var(--muted);font-weight:700}
.bt-mat.full{--bw:clamp(50px,12.5vw,78px)}
@media (max-width:899px){.bt-mat.full .bt-row{grid-template-columns:1fr}.bt-mat.full .bt-row .bt-act{grid-column:1;grid-row:1;justify-self:center}.bt-mat.full .bt-row .bt-bench{grid-column:1;grid-row:2;justify-self:center;gap:5px}.bt-mat.full .bt-row .bt-cell.l{grid-row:3}.bt-mat.full .bt-row.ai .bt-act{grid-row:2}.bt-mat.full .bt-row.ai .bt-bench{grid-row:1}}
.bt-zoom{position:fixed;inset:0;z-index:90;background:rgba(8,12,24,.62);display:grid;place-items:center;padding:12px;backdrop-filter:blur(3px)}
.bt-zbox{background:var(--page);color:var(--ink);border-radius:20px;width:min(860px,100%);max-height:94dvh;overflow:auto;display:grid;grid-template-columns:minmax(0,340px) 1fr;gap:16px;padding:16px;box-shadow:0 20px 60px rgba(0,0,0,.4)}
.bt-zbox.pick{grid-template-columns:1fr;width:min(720px,100%)}
.bt-zbox h3{margin:0 0 4px;font-size:20px}.bt-zbox p{margin:6px 0}
.bt-zpic{display:flex;justify-content:center;align-items:flex-start}
.bt-zimg{width:100%;max-width:340px;border-radius:14px;box-shadow:0 8px 24px rgba(0,0,0,.35)}
.bt-ecard.big{width:220px;max-width:100%}.bt-ecard.big .bt-esym{font-size:80px}
.bt-zacts{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}
.bt-zcoach{background:#fff6d6;color:#5a4300;border-radius:12px;padding:8px 10px;font-weight:600}
html[data-theme="dark"] .bt-zcoach{background:#3a3214;color:#ffe7a0}
.ok{color:#1e7d3a;font-weight:600}html[data-theme="dark"] .ok{color:#7ddc93}
.bt-latt em.ok{font-style:normal}
.bt-zbox .bt-latt b{font-size:15px}.bt-zbox .bt-latt small{font-size:13.5px;color:var(--ink)}
.bt-pgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:10px;margin:10px 0}
.bt-pcard{border:2px solid transparent;background:none;border-radius:10px;padding:4px;display:flex;flex-direction:column;gap:3px;color:var(--ink);text-align:left}
.bt-pcard b{font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.bt-pcard.on{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 12%,transparent)}
.bt-lookcard img{cursor:zoom-in}
@media (max-width:640px){.bt-zbox{grid-template-columns:1fr;padding:12px}.bt-zimg{max-width:min(300px,70vw);max-height:52dvh;width:auto}.bt-modes{grid-template-columns:1fr}}
@media (prefers-reduced-motion:no-preference){.bt-hc .bt-card{transition:transform .2s}}
/* ===== v22: title and tools, difficulty gauge, coach on the left, a mat sized to the screen ===== */
.bt-top{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:8px 14px;margin:0 0 6px}
.bt-tl{justify-self:end;min-width:0}.bt-tr{justify-self:end;min-width:0}
.bt-top h1.bt-title{font:400 clamp(32px,3.4vw,46px)/1.05 "Luckiest Guy","Fredoka",var(--f-display);color:#ffd23f;-webkit-text-stroke:2.5px #24489c;paint-order:stroke fill;
  letter-spacing:.05em;text-shadow:0 4px 0 #1b3577,0 7px 14px rgba(0,0,0,.25);margin:0;padding-top:5px;text-align:center;white-space:nowrap}
.bt-tools,.bt-gauge{display:flex;align-items:center;gap:5px;padding:5px;border-radius:16px;background:color-mix(in srgb,var(--ink) 8%,var(--page));border:1px solid color-mix(in srgb,var(--ink) 18%,transparent);box-shadow:0 3px 10px rgba(0,0,0,.12)}
.bt-tools .iconbtn{white-space:nowrap}
.bt-top .bt-mode{margin:0 2px 0 4px;white-space:nowrap;font-size:12.5px;padding:4px 9px}
.bt-gauge{padding:5px 10px 5px 9px;gap:7px}
.bt-glab{font:800 10.5px var(--f-body);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.bt-gauge b{font:800 13.5px var(--f-body);color:var(--ink);min-width:48px}
.bt-gbars{display:inline-flex;align-items:flex-end;height:26px}
.bt-gbars button{border:0;background:none;padding:0 2px;width:20px;height:100%;display:flex;align-items:flex-end;justify-content:center;cursor:pointer;border-radius:6px}
.bt-gbars button:hover i{filter:brightness(1.12)}
.bt-gbars i{display:block;width:12px;border-radius:3px;background:color-mix(in srgb,var(--ink) 20%,transparent)}
.bt-gbars .lv0 i{height:9px}.bt-gbars .lv1 i{height:16px}.bt-gbars .lv2 i{height:24px}
.bt-gbars .on.lv0 i{background:#36b25a}.bt-gbars .on.lv1 i{background:#e7a812}.bt-gbars .on.lv2 i{background:#e04646}
.bt-intro{text-align:center;max-width:720px;margin:4px auto 12px}
.bt-wrap{display:grid;gap:14px;align-items:start}
.bt-main{min-width:0;display:grid;gap:6px}
.bt-side{order:2}
aside.bt-side{background:none!important;border:0!important;box-shadow:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;border-radius:0!important}
.bt-side .bt-coach{display:none}
.bt-coach.aside{max-width:none;min-height:110px;background:var(--glass,var(--page));border:1px solid var(--gline,var(--line));box-shadow:0 6px 20px rgba(0,0,0,.1);border-radius:20px;padding:12px 14px}
.bt-coach.aside p{font-size:14.5px}.bt-coach.aside .bt-prof{font-size:30px}
.bt-log ol{max-height:none}
@media (min-width:1100px){
  .bt-wrap{grid-template-columns:300px minmax(0,1fr)}
  .bt-side{order:0;position:sticky;top:calc(var(--hh,60px) + 10px);max-height:calc(100dvh - var(--hh,60px) - 20px);overflow:auto;padding:4px;margin:-4px;scrollbar-width:thin}
  .bt-side .bt-coach{display:flex}
  .bt-mat .bt-coach.inmat{display:none}
  .bt-log ol{max-height:calc(100dvh - 430px);min-height:120px}
}
/* the mat: one card unit from the screen height (and width), so the whole board and the hand fit without scrolling */
@media (min-width:900px){
  .bt-mat{--u:clamp(78px,min(calc((100dvh - var(--hh,60px) - 345px) / 3.95),calc((100vw - 420px) / 4.7)),152px);--aw:var(--u);--bw:calc(var(--u) * .8);--hw:calc(var(--u) * .8);gap:6px;padding:8px clamp(8px,1.6vw,16px)}
  .bt-mat.full{--bw:calc(var(--u) * .72)}
  .bt-row{grid-template-columns:minmax(0,1fr) auto minmax(max-content,1fr)!important;gap:clamp(10px,1.6vw,22px)!important}
  .bt-row .bt-bench{gap:8px!important}
}
@media (min-width:1100px){.bt-mat{--u:clamp(78px,min(calc((100dvh - var(--hh,60px) - 345px) / 3.95),calc((100vw - 740px) / 4.7)),152px)}}
@media (max-width:899px){.bt-mat{--aw:clamp(92px,27vw,132px);--bw:clamp(60px,17.5vw,92px);--hw:clamp(68px,20vw,92px)}.bt-mat.full{--bw:clamp(55px,13.8vw,86px)}}
.bt-hand{width:100%;padding:30px 16px 16px;margin:-18px 0 -6px;box-sizing:border-box}
.bt-hand .bt-hc{width:max(66px,min(var(--hw),calc((100% - (var(--hn,7) - 1) * 8px) / var(--hn,7))))}
.bt-acts{max-width:330px}
.bt-nofx{position:absolute;left:4px;right:4px;bottom:4px;background:rgba(10,16,30,.8);color:#fff;font:700 10px/1.2 var(--f-body);border-radius:6px;padding:3px 4px;text-align:center}
.bt-ecard{position:relative}.bt-ename{position:absolute;left:0;right:0;bottom:8%;text-align:center;font:800 11.5px var(--f-body);color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.55)}
.bt-decklist{grid-template-columns:repeat(auto-fill,minmax(106px,1fr))}
@media (max-width:760px){.bt-decklist{grid-template-columns:repeat(auto-fill,minmax(86px,1fr))}}
.bt-pgrid{grid-template-columns:repeat(auto-fill,minmax(106px,1fr))}
/* v22.5: a big card picker, and a card view inside it */
.bt-zbox.pick{width:auto;max-width:min(1860px,100%);min-width:min(520px,100%);max-height:96dvh;padding:18px}
.bt-zbox.pick h3{font-size:22px}
.bt-zbox.pick .bt-pgrid{grid-template-columns:repeat(var(--pc),var(--pw));justify-content:center;gap:12px;margin:12px 0}
.bt-pcard{display:flex;flex-direction:column;gap:6px;border:3px solid transparent;border-radius:14px;padding:5px;background:none;min-width:0}
.bt-pcard.on{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 14%,transparent)}
.bt-pcard b{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--ink)}
.bt-pimg{position:relative;display:block;padding:0;border:0;background:none;border-radius:10px;cursor:zoom-in;width:100%}
.bt-pimg .bt-art,.bt-pimg .bt-ecard{border-radius:10px;width:100%}
.bt-pimg:hover .bt-art,.bt-pimg:focus-visible .bt-art{box-shadow:0 0 0 3px var(--accent),0 6px 18px rgba(0,0,0,.35)}
.bt-pmag{position:absolute;right:6px;bottom:6px;width:30px;height:30px;border-radius:50%;display:grid;place-items:center;background:rgba(10,16,30,.72);font-size:15px}
.bt-ptick{position:absolute;left:6px;top:6px;width:34px;height:34px;border-radius:50%;display:grid;place-items:center;background:var(--accent);color:#fff;font:900 20px var(--f-body);box-shadow:0 2px 8px rgba(0,0,0,.4)}
.bt-psel{width:100%;justify-content:center}
.bt-zoom.over{z-index:95;background:rgba(4,8,12,.78)}
.bt-zbox.big{width:min(1280px,100%);grid-template-columns:auto minmax(260px,1fr);align-items:start}
.bt-zbox.big .bt-zimg{width:auto;max-width:min(600px,58vw);height:min(84dvh,838px)}
.bt-zbox.big .bt-ztext{font-size:16px}.bt-zbox.big h3{font-size:24px}
@media (max-width:640px){.bt-zbox.pick{padding:12px;min-width:0}.bt-zbox.big{grid-template-columns:1fr}.bt-zbox.big .bt-zimg{height:auto;width:auto;max-width:100%;max-height:70dvh}.bt-pcard b{font-size:12.5px}}
.bt-results{margin:14px 0}.bt-rsum{margin:0 0 8px}.bt-results .bt-rsum b{font:inherit;font-weight:800;color:var(--accent)}.bt-rtab{overflow-x:auto}
.bt-results table{width:100%;border-collapse:collapse;font-size:13.5px}
.bt-results th{text-align:left;font-size:12px;font-weight:800;padding:5px 8px;border-bottom:1px solid var(--line)}
.bt-results td{padding:6px 8px;border-bottom:1px solid var(--line);white-space:nowrap}
.bt-results td b{font-size:inherit;font-family:inherit}
.bt-results tr.win td b{color:#1e7d3a}.bt-results tr.loss td b{color:#b3261e}
html[data-theme="dark"] .bt-results tr.win td b{color:#7ddc93}html[data-theme="dark"] .bt-results tr.loss td b{color:#ff9a8a}
@media (max-width:760px){
  .bt-top{grid-template-columns:1fr auto}
  .bt-top h1.bt-title{grid-column:1/-1;grid-row:1;font-size:34px}
  .bt-tl{justify-self:start}.bt-tr{justify-self:end}
  .bt-top .bt-mode{display:none}
  .bt-tools .iconbtn{padding:6px 9px;font-size:13px}
}
@media (max-width:420px){.bt-glab{display:none}.bt-gauge b{min-width:0}}
`; document.body.appendChild(s); } // after the page's own styles (they sit in <body>), so these win

window.PPBBattle = {render, _test: {trFx, attFx, abFx, choose, get bt(){ return bt; }}};
if (P.view && P.view.name === 'battle') render();
})();
