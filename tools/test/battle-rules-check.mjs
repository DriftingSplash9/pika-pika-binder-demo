import fs from 'fs';
// Run: node tools/test/battle-rules-check.mjs public/battle.js   (exit 2 = a rule reads a group it does not have)
// Checks that each text rule in battle.js reads only capture groups its regex has.
// (In String.replace callbacks, m[groups+1] is the match offset, a number, not a group.)
const src = fs.readFileSync(process.argv[2], 'utf8');
const NOOP = () => ({k: 'noop'});
const pre = src.slice(src.indexOf('const SYMT'), src.indexOf('const PK ='));
const body = src.slice(src.indexOf('const PK ='), src.indexOf('/* ---------- deck building'));
const names = [...body.matchAll(/^const ([A-Z_]+_RULES) =/gm)].map(m => m[1]);
const cut = body;
let tables;
try { tables = new Function(pre + cut + `; return {${names.join(',')}};`)(); }
catch (e) { console.log('eval failed:', e.message); process.exit(1); }
let bad = 0, total = 0;
for (const [name, rules] of Object.entries(tables)) rules.forEach(([re, f], i) => {
  total++;
  const groups = new RegExp(re + '|').exec('').length - 1;
  const used = [...String(f).matchAll(/m\[(\d+)\]/g)].map(x => +x[1]);
  const max = used.length ? Math.max(...used) : 0;
  if (max > groups){ bad++; console.log(name, i, 'groups', groups, 'uses m[' + max + ']', re.slice(0, 90)); }
});
console.log('tables', names.join(' '), '| checked', total, 'rules, bad', bad);
process.exit(bad ? 2 : 0);
