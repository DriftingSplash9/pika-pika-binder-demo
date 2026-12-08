# v17.1: builds public/setinfo.json (release date, series and each card's rarity per set) from the Pokémon TCG API.
# The live Worker could not get rarities from that API (3 Dec 2026), so they are stored with the site instead.
# Run again when sets are added:  python tools/build-setinfo.py
# The API often answers 500, so every call is retried.
import json, os, re, sys, time, urllib.parse, urllib.request
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = json.load(open(os.path.join(ROOT, 'public', 'sets.json'), encoding='utf8'))['sets']
W = open(os.path.join(ROOT, 'src', 'worker.js'), encoding='utf8').read()
PTCG = dict(re.findall(r"(\w+): '([\w.]+)'", re.search(r'const PTCG_IMG = \{(.*?)\};', W, re.S).group(1)))
norm = lambda s: re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9 ]', '', s.lower().replace('&', ' '))).strip()

CACHE = os.path.join(ROOT, 'tools', '.dex-cache', 'ptcg')  # answers kept between runs, so a failed run resumes
os.makedirs(CACHE, exist_ok=True)
def get(u):
    import hashlib
    f = os.path.join(CACHE, hashlib.sha1(u.encode()).hexdigest() + '.json')
    if os.path.exists(f): return json.load(open(f, encoding='utf8'))
    for i in range(12):
        try:
            with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent': 'binder-build/1.0'}), timeout=60) as r: j = json.load(r)
            json.dump(j, open(f, 'w', encoding='utf8')); return j
        except Exception as e: err = e; time.sleep(1 + i)
    raise RuntimeError(f'{u}: {err}')

sets = get('https://api.pokemontcg.io/v2/sets?select=id,name,ptcgoCode,series,releaseDate&pageSize=250')['data']
out, missing = {}, []
for code, ours in S.items():
    n = norm(ours['name'])
    st = (next((x for x in sets if x['id'] == PTCG.get(code)), None) or next((x for x in sets if x.get('ptcgoCode') == code and norm(x['name']) == n), None)
          or next((x for x in sets if norm(x['name']) == n), None))
    if not st: missing.append(f"{code} {ours['name']}"); continue
    rar, page = {}, 1
    while True:
        j = get('https://api.pokemontcg.io/v2/cards?q=' + urllib.parse.quote('set.id:' + st['id']) + f'&select=number,rarity&pageSize=250&page={page}')
        for c in j['data']:
            if c['number'].isdigit() and c.get('rarity'): rar.setdefault(str(int(c['number'])), c['rarity'])
        if page * 250 >= j.get('totalCount', 0): break
        page += 1
    out[code] = {'released': st['releaseDate'].replace('/', '-'), 'series': st['series'], 'ptcg': st['id'], 'rar': rar or None}
    print(code, st['id'], len(rar), 'of', len(ours['cards']), flush=True)
# v18.2: sets the Pokémon TCG API doesn't have (Japanese, McDonald's, the trainer kit) get their release date and series
# from TCGdex instead, with no rarities. Same ids the Worker uses (JA_IDS, TCGDEX_EN), then a name match.
JA = {k: v for k, v in re.findall(r"(\w+): \['(\w+)'", re.search(r'const JA_IDS = \{(.*?)\};', W, re.S).group(1))}
EN = dict(re.findall(r"(\w+): '([\w.]+)'", re.search(r'const TCGDEX_EN = \{(.*?)\};', W, re.S).group(1)))
def tcgdex_pick(name, lst):
    n = norm(name).replace('japanese ', '', 1); toks = n.split()
    ex = [x for x in lst if norm(x['name']) == n]
    if ex: return ex[0]['id']
    sup = sorted([x for x in lst if all(w in norm(x['name']).split() for w in toks)], key=lambda x: len(x['name']))
    return sup[0]['id'] if sup else None
dex_missing = []
for code in [c for c in S if c not in out]:
    ours = S[code]; tries = []
    if code in JA: tries.append(('ja', JA[code]))
    if code in EN: tries.append(('en', EN[code]))
    for lang in ('en', 'ja'):
        try:
            i = tcgdex_pick(ours['name'], get(f'https://api.tcgdex.net/v2/{lang}/sets'))
            if i: tries.append((lang, i))
        except Exception: pass
    got = None
    for lang, i in tries:
        try:
            d = get(f'https://api.tcgdex.net/v2/{lang}/sets/' + urllib.parse.quote(i))
            if d.get('releaseDate'): got = (lang, d); break
        except Exception: pass
    if not got: dex_missing.append(f"{code} {ours['name']}"); continue
    lang, d = got
    out[code] = {'released': d['releaseDate'], 'series': (d.get('serie') or {}).get('name'), 'tcgdex': lang + ':' + d['id'], 'rar': None}
    print(code, 'tcgdex', lang, d['id'], d['releaseDate'], flush=True)
print('no release date found:', ', '.join(dex_missing) or 'none')
json.dump({'_source': 'api.pokemontcg.io (+ api.tcgdex.net for release dates of sets it lacks), built ' + time.strftime('%Y-%m-%d'), 'sets': out}, open(os.path.join(ROOT, 'public', 'setinfo.json'), 'w', encoding='utf8'), separators=(',', ':'))
print('not on the Pokémon TCG API:', ', '.join(missing) or 'none')
