// Pack simulator (v11). Reads the live pack config straight out of public/app.html (the block between
// PACK-CONFIG START and END), so the table it prints always matches what the site will do.
// Usage: node tools/test/pack-sim.js [packs per tier, default 200000]
// Prices: sets.json stores CAD (×1.43); like the page, this divides back to US dollars.
// v11: slots can ask for a kind of card (plain, rev, holo, any), the same way the page's drawSlots() does.
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', '..');
const d = require(path.join(root, 'public', 'sets.json'));
const html = fs.readFileSync(path.join(root, 'public', 'app.html'), 'utf8');
const m = html.match(/\/\* PACK-CONFIG START[^\n]*\n([\s\S]*?)\/\* PACK-CONFIG END \*\//);
if (!m) throw new Error('PACK-CONFIG block not found in app.html');
const {FP_BANDS, FP_GOD, FP_TIERS, GEM_MULT, GRADING, gradeMult, RARE_RX, fpKind, slotSpec, FP_SETS} =
  new Function(m[1] + '\nreturn {FP_BANDS, FP_GOD, FP_TIERS, GEM_MULT, GRADING, gradeMult, RARE_RX, fpKind, slotSpec, FP_SETS: typeof FP_SETS === "undefined" ? null : FP_SETS};')();

// every rolled slot's odds must add up to exactly 1, or the last bands silently never come up
const KINDS = ['plain', 'rev', 'holo', 'any'];
for (const t of [...FP_TIERS, {name:'killer', slots:[FP_GOD]}]) for (const s0 of [...t.slots, t.godSlot].filter(x => x != null)){
  const s = slotSpec(s0); if (!KINDS.includes(s.k)) throw new Error(`${t.name}: unknown slot kind ${s.k}`);
  if (typeof s.b === 'number') continue;
  const sum = s.b.reduce((n,[,p]) => n + p, 0); if (Math.abs(sum - 1) > 1e-9) throw new Error(`${t.name}: slot odds add up to ${sum}, not 1`); }

// the same pool as fpPool() on the page: R and H share one price, so each card appears once
// (as Holo if it's in a set with no reverse holos or has a rare-looking name, else Regular)
const finsOf = c => { const f = ['R']; if (c.rh != null) f.push('RH'); if (c.x) for (const k in c.x) f.push(k); return f; };
const priceOf = (c,f) => f === 'R' ? c.reg : f === 'RH' ? c.rh : (c.x ? c.x[f] : null);
const pools = Object.fromEntries(KINDS.map(k => [k, FP_BANDS.map(() => [])]));
// v16: only the sets in FP_SETS, like fpPool() on the page
for (const code in d.sets) if (!FP_SETS || FP_SETS.includes(code)) for (const c of d.sets[code].cards) for (const f of finsOf(c)){
  let v = priceOf(c,f); if (v == null) continue; v = +(v / 1.43).toFixed(2);
  const ff = f === 'R' && (c.rh == null || RARE_RX.test(c.name)) ? 'H' : f;
  const b = FP_BANDS.findIndex(([lo,hi]) => v >= lo && v < hi); if (b < 0) continue;
  pools[fpKind(ff)][b].push(v); pools.any[b].push(v);
}
const mean = a => a.length ? a.reduce((x,y) => x + y, 0) / a.length : 0;
for (const k of KINDS) console.log(k.padEnd(5), '| band sizes', pools[k].map(b => b.length).join(' / '), '| means $', pools[k].map(b => mean(b).toFixed(2)).join(' / '));

const pick = s => { if (typeof s === 'number') return s; let r = Math.random(); for (const [b,p] of s){ if (r < p) return b; r -= p; } return s[s.length-1][0]; };
// same fallback as the page: an empty band steps down; a kind with nothing at all uses every card
const draw = s0 => { const s = slotSpec(s0); let L = pools[s.k], b = pick(s.b);
  while (b > 0 && !L[b].length) b--; if (!L[b].length){ L = pools.any; } return L[b][Math.floor(Math.random() * L[b].length)]; };
const N = +process.argv[2] || 200000;
const pct = x => (x * 100 < 0.1 ? (x * 100).toFixed(3) : (x * 100).toFixed(1)) + '%';
const oneIn = x => x ? '1 in ' + Math.round(1 / x).toLocaleString('en-US') : 'never';
console.log('\n| Pack | Avg return | Median pack | ≥ price | ≥ 2× | ≥ 3× | ≥ 10× | ≥ 100× | Best of ' + N.toLocaleString('en-US') + ' |');
console.log('|---|---|---|---|---|---|---|---|---|');
const hist = {};
for (const t of FP_TIERS){
  const vals = new Float64Array(N);
  for (let i = 0; i < N; i++){
    const god = Math.random() < (t.god || 0);
    const cards = (god ? t.slots.map(() => t.godSlot || FP_GOD) : t.slots).map(draw);
    if (Math.random() < (t.gem || 0)){ let bi = -1; cards.forEach((v,k) => { if (v >= 20 && (bi < 0 || v > cards[bi])) bi = k; }); if (bi >= 0) cards[bi] *= GEM_MULT(cards[bi]); }
    vals[i] = cards.reduce((a,b) => a + b, 0);
  }
  vals.sort(); let sum = 0; for (const v of vals) sum += v;
  const over = x => { let n = 0; for (const v of vals) if (v >= x * t.price) n++; return n / N; };
  hist[t.id] = vals;
  console.log(`| ${t.name} $${t.price} | ${Math.round(sum / N / t.price * 100)}% | ${Math.round(vals[N >> 1] / t.price * 100)}% | ${pct(over(1))} | ${pct(over(2))} | ${pct(over(3))} | ${pct(over(10))} (${oneIn(over(10))}) | ${pct(over(100))} (${oneIn(over(100))}) | ${(vals[N-1] / t.price).toFixed(1)}× |`);
}
// how a run of Lucky Packs feels: share of packs in each money range
if (hist.lucky){ const v = hist.lucky, cuts = [0, 2, 3, 4, 5, 7.5, 10, 15, 25, 50, 100, 500, 1e9];
  console.log('\nLucky Pack spread:', cuts.slice(0, -1).map((lo, i) => { let n = 0; for (const x of v) if (x >= lo && x < cuts[i+1]) n++; return `$${lo}${cuts[i+1] < 1e9 ? '–' + cuts[i+1] : '+'}: ${(n / v.length * 100).toFixed(1)}%`; }).join(' | ')); }

// grading (v19.6: odds and values by era): each era's odds must add to 1; print the average grade and what grading is worth
console.log('\nGrading: fee from $' + GRADING.fee);
for (const e of GRADING.eras){ const sum = e.odds.reduce((n,[,p]) => n + p, 0); if (Math.abs(sum - 1) > 1e-9) throw new Error(e.name + ': grading odds add up to ' + sum);
  const yr = e.from || 1999, mean = e.odds.reduce((n,[g,p]) => n + g * p, 0);
  console.log(`  ${e.name}: average grade ${mean.toFixed(2)} | ` + e.odds.map(([g,p]) => 'PSA ' + g + ': ' + (p*100).toFixed(0) + '%').join(', '));
  console.log('    ' + [20, 50, 100, 300, 1000].map(raw => { const ev = e.odds.reduce((n,[g,p]) => n + p * raw * gradeMult(g, raw, yr), 0); return `raw $${raw} → $${ev.toFixed(0)} (net $${(ev - GRADING.fee).toFixed(0)})`; }).join(' | ')); }
