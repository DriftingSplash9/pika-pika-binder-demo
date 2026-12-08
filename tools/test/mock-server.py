# local test server: serves the page and a fake in-memory /api so the game can be tried without the real database
import http.server, json, sys, os, re, time, urllib.parse, urllib.request
ROOT = sys.argv[1]; DB = {}
# a few cards owned so the pack pool and virtual binder have something to show
S = json.load(open(os.path.join(ROOT,'sets.json'),encoding='utf8'))['sets']
DB['owned'] = {code: {'c': {str(c['num']): {'R': 1} for c in v['cards'][:3]}} for code, v in S.items()}
first = list(S)[:2]
DB['vbinder'] = {code: {'c': {str(c['num']): {'R': 2 if i == 0 else 1} for i, c in enumerate(S[code]['cards'][:7])}} for code in first}
DB['buylist'] = {'a': {'set': first[0], 'num': S[first[0]]['cards'][0]['num'], 'name': S[first[0]]['cards'][0]['name'], 'phase':'Phase 1', 'market': 1.77, 'shopPrice': 2.99, 'shop':'Shop', 'stock':'Yes', 'rarity':'', 'got': False, 'finish':'R'}}
DB['vgame'] = {'state': {'wallet': 5000, 'day': '', 'opened': 3, 'spent': 0, 'won': 0, 'sold': 0, 'streakDay': 2, 'lastClaim': os.environ.get('YDAY', '')}}
# v18: the Battle page's /api/battle, done the Worker's way: our set code -> TCGdex English set id (the Worker's TCGDEX_EN list, else by name)
TCGDEX_EN = {'SVI':'sv01','PAL':'sv02','OBF':'sv03','MEW':'sv03.5','PAR':'sv04','PAF':'sv04.5','TEF':'sv05','TWM':'sv06','SCR':'sv07','SSP':'sv08','PRE':'sv08.5','JTG':'sv09','DRI':'sv10','WHT':'sv10.5w','MEG':'me01','PFL':'me02',
  'SSH':'swsh1','RCL':'swsh2','DAA':'swsh3','VIV':'swsh4','BST':'swsh5','CRE':'swsh6','EVS':'swsh7','FST':'swsh8','ASR':'swsh10','PGO':'swsh10.5','LOR':'swsh11','SIT':'swsh12','CEL':'cel25',
  'BUS':'sm3','SLG':'sm3.5','CIN':'sm4','UPR':'sm5','CES':'sm7','DRM':'sm7.5','LOT':'sm8','TEU':'sm9','UNB':'sm10','UNM':'sm11','HIF':'sm115','XY':'xy1','FLF':'xy2','FFI':'xy3','PHF':'xy4','PRC':'xy5','FCO':'xy10','EVO':'xy12','LTR':'bw11','TR':'base5'}
BT_SETS, BT_CACHE = {}, {}
def tget(path):
    if path in BT_CACHE: return BT_CACHE[path]
    for i in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request('https://api.tcgdex.net/v2/en/' + path, headers={'User-Agent':'local-test'}), timeout=20) as r: BT_CACHE[path] = json.load(r); return BT_CACHE[path]
        except Exception: time.sleep(.3 * (i + 1))
    return None
def bnorm(x): return re.sub(r'\s+', ' ', re.sub(r'[^a-z0-9 ]', '', (x or '').lower().replace('&', ' '))).strip()
def battle_set(code):
    if S[code]['name'].startswith('Japanese '): return None
    ids = [TCGDEX_EN[code]] if code in TCGDEX_EN else []
    lst = tget('sets') or []
    n = bnorm(S[code]['name']); ex = next((x['id'] for x in lst if bnorm(x['name']) == n), None)
    if ex: ids.append(ex)
    for sid in ids:
        if sid in BT_SETS: return sid
        st = tget('sets/' + urllib.parse.quote(sid))
        if st and st.get('cards'):
            BT_SETS[sid] = {}
            for c in st['cards']:
                m = re.match(r'\d+', c['localId'])
                if m and int(m.group()) not in BT_SETS[sid]: BT_SETS[sid][int(m.group())] = c['localId']
            return sid
    return None
def trim_battle(c):
    ty = lambda a: [{'type': x.get('type'), 'value': str(x.get('value') or '')} for x in (a or [])]
    return {'cat': c.get('category', ''), 'name': c.get('name', ''), 'hp': int(c.get('hp') or 0), 'types': c.get('types') or [], 'stage': c.get('stage', ''), 'from': c.get('evolveFrom', ''), 'suffix': c.get('suffix', ''),
            'trainer': c.get('trainerType', ''), 'energy': c.get('energyType', ''), 'text': str(c.get('effect') or '')[:400],
            'attacks': [{'name': a.get('name', ''), 'cost': a.get('cost') or [], 'damage': a.get('damage', ''), 'effect': str(a.get('effect') or '')[:400]} for a in (c.get('attacks') or [])[:4]],
            'abilities': [{'name': a.get('name', ''), 'effect': str(a.get('effect') or '')[:400]} for a in (c.get('abilities') or [])[:2]],
            'weak': ty(c.get('weaknesses')), 'resist': ty(c.get('resistances')), 'retreat': int(c.get('retreat') or 0)}
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(s, *a, **k): super().__init__(*a, directory=ROOT, **k)
    def j(s, o, code=200):
        b = json.dumps(o).encode(); s.send_response(code); s.send_header('Content-Type','application/json'); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b)
    def do_GET(s):
        p = urllib.parse.urlparse(s.path).path
        if p.startswith('/api/c/'):
            coll = p.split('/')[3]; return s.j({'docs': [{'id': k, 'data': v} for k, v in DB.get(coll, {}).items()]})
        if p.startswith('/tcg/'):

            try:
                with urllib.request.urlopen(urllib.request.Request('https://api.tcgdex.net/v2/' + p[5:], headers={'User-Agent':'local-test'}), timeout=20) as r: b = r.read()
                s.send_response(200); s.send_header('Content-Type','application/json'); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b); return
            except Exception as e: return s.j({'error': str(e)}, 502)
        # v11: card pictures, so the image preloading can be tested. ART_DELAY (seconds) slows them down like a bad connection.
        if p.startswith('/timg/') or p.startswith('/art/'):
            time.sleep(float(os.environ.get('ART_DELAY', '0')))
            if p.startswith('/timg/'):
                try:
                    with urllib.request.urlopen(urllib.request.Request('https://assets.tcgdex.net/' + p[6:], headers={'User-Agent':'local-test'}), timeout=20) as r: b = r.read()
                    s.send_response(200); s.send_header('Content-Type','image/webp'); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b); return
                except Exception as e: return s.j({'error': str(e)}, 404)
            # /art/<set>/<num>: a stand-in picture (the real one needs the live worker)
            parts = p.split('/'); label = (parts[2] if len(parts) > 2 else '?') + ' #' + (parts[3] if len(parts) > 3 else '?')
            b = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 63 88"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe08a"/><stop offset="1" stop-color="#7fc8ff"/></linearGradient></defs>'
                 '<rect width="63" height="88" rx="3" fill="#f3d23c"/><rect x="3" y="3" width="57" height="82" rx="2" fill="url(#g)"/><rect x="7" y="12" width="49" height="34" fill="#fff" opacity=".55"/>'
                 '<text x="31.5" y="60" font-size="6" text-anchor="middle" font-family="sans-serif">STAND-IN SCAN</text><text x="31.5" y="70" font-size="6" text-anchor="middle" font-family="sans-serif">' + label + '</text></svg>').encode()
            s.send_response(200); s.send_header('Content-Type','image/svg+xml'); s.send_header('Content-Length', str(len(b))); s.end_headers(); s.wfile.write(b); return
        # v13: the exchange rate and sealed prices, fetched live like the Worker does (FAKE_PC=1 fails every price, to test errors)
        if p == '/api/fx':
            try:
                with urllib.request.urlopen(urllib.request.Request('https://www.bankofcanada.ca/valet/observations/FXUSDCAD/json?recent=1', headers={'User-Agent':'local-test'}), timeout=20) as r: o = json.load(r)['observations'][0]
                return s.j({'rate': float(o['FXUSDCAD']['v']), 'date': o['d'], 'source': 'Bank of Canada daily rate (FXUSDCAD)'})
            except Exception as e: return s.j({'error': str(e)}, 502)
        if p == '/api/pc':
            path = urllib.parse.parse_qs(urllib.parse.urlparse(s.path).query).get('p', [''])[0]
            if os.environ.get('FAKE_PC') or not re.match(r'^pokemon-[a-z0-9-]{1,60}/[a-z0-9&;%-]{1,80}$', path): return s.j({'error': 'pc_fail'}, 502)
            try:
                with urllib.request.urlopen(urllib.request.Request('https://www.pricecharting.com/game/' + path, headers={'User-Agent':'Mozilla/5.0'}), timeout=20) as r: html = r.read().decode('utf8', 'replace')
                m = re.search(r'id="used_price">\s*<span class="price js-price">\s*\$([0-9,]+\.[0-9]{2})', html)
                return s.j({'usd': float(m.group(1).replace(',', '')), 'path': path}) if m else s.j({'error': 'pc_noprice'}, 502)
            except Exception as e: return s.j({'error': str(e)}, 502)
        # v17: set details for the dashboard, read from the Pokémon TCG API like the Worker does (FAKE_SI=1: nothing found, to test the fallback)
        if p == '/api/setinfo':
            code = urllib.parse.parse_qs(urllib.parse.urlparse(s.path).query).get('code', [''])[0]
            if code not in S: return s.j({'error': 'no_set'}, 404)
            out = {'code': code, 'released': '', 'series': '', 'rar': None, 'src': ''}
            if os.environ.get('FAKE_SI'): time.sleep(1.5); return s.j(out)
            def get(u):
                for i in range(4):
                    try:
                        with urllib.request.urlopen(urllib.request.Request(u, headers={'User-Agent':'local-test'}), timeout=30) as r: return json.load(r)
                    except Exception: time.sleep(.4 * (i + 1))
                raise RuntimeError('ptcg')
            try:
                sets = get('https://api.pokemontcg.io/v2/sets?select=id,name,ptcgoCode,series,releaseDate&pageSize=250')['data']
                st = next((x for x in sets if x.get('ptcgoCode') == code and x['name'] == S[code]['name']), None) or next((x for x in sets if x['name'] == S[code]['name']), None)
                if st:
                    out.update(released=st['releaseDate'].replace('/', '-'), series=st['series'], src='pokemontcg.io')
                    d = get('https://api.pokemontcg.io/v2/cards?q=' + urllib.parse.quote('set.id:' + st['id']) + '&select=number,rarity&pageSize=250')['data']
                    out['rar'] = {c['number']: c['rarity'] for c in d if c['number'].isdigit() and c.get('rarity')} or None
            except Exception: pass
            return s.j(out)
        # v18: Battle page card data, read from TCGdex like the Worker does (FAKE_BT=1: TCGdex down, to test the error)
        if p == '/api/battle':
            qs = urllib.parse.parse_qs(urllib.parse.urlparse(s.path).query)
            code = qs.get('code', [''])[0]; nums = [int(n) for n in qs.get('nums', [''])[0].split(',') if n.isdigit()][:30]
            if code not in S: return s.j({'error': 'no_set'}, 404)
            if os.environ.get('FAKE_BT'): return s.j({'error': 'upstream'}, 502)
            sid = battle_set(code)
            if not sid: return s.j({'code': code, 'lang': None, 'cards': {}})
            out = {}
            def one(n):
                lid = BT_SETS[sid].get(n)
                if not lid: return
                c = tget('cards/' + urllib.parse.quote(sid + '-' + lid))
                if c: out[str(n)] = trim_battle(c)
            from concurrent.futures import ThreadPoolExecutor
            with ThreadPoolExecutor(8) as ex: list(ex.map(one, nums))
            return s.j({'code': code, 'lang': 'en', 'cards': out})
        if p.startswith('/api/') or p.startswith('/_blob/'): return s.j({'error':'nf'}, 404)
        if p == '/': s.path = '/index.html'
        return super().do_GET()
    def do_PUT(s):
        n = int(s.headers.get('Content-Length', 0)); body = json.loads(s.rfile.read(n) or b'{}')
        _, _, _, coll, did = s.path.split('/', 4); DB.setdefault(coll, {})[urllib.parse.unquote(did)] = body; s.j({'ok': True})
    def do_PATCH(s):  # v13: merge like the Worker does
        n = int(s.headers.get('Content-Length', 0)); body = json.loads(s.rfile.read(n) or b'{}')
        _, _, _, coll, did = s.path.split('/', 4); d = DB.setdefault(coll, {}).setdefault(urllib.parse.unquote(did), {}); d.update(body); s.j({'ok': True})
    def do_DELETE(s):
        try: _, _, _, coll, did = s.path.split('/', 4); DB.get(coll, {}).pop(urllib.parse.unquote(did), None)
        except ValueError: pass
        s.j({'ok': True})
    def log_message(s, *a): pass
http.server.ThreadingHTTPServer(('127.0.0.1', int(os.environ.get('PORT', '8765'))), H).serve_forever()
