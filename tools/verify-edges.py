#!/usr/bin/env python3
"""Recomputes every price on /edges with independent code (Python, not lib/devig.js) and compares.
For each qualified price: take Pinnacle's two prices from /api/board, remove the margin four ways, and check
  fair probability (central method), EV, and the lowest/highest EV across methods against /api/opportunities.
Also checks: every method sums to 1, every listed price is above zero under every method, page totals add up.
Usage: python3 tools/verify-edges.py [base-url]"""
import json, re, sys, urllib.request
B = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080'
get = lambda p: json.load(urllib.request.urlopen(B + p, timeout=30))
html = urllib.request.urlopen(B + '/edges', timeout=30).read().decode()
opp = get('/api/opportunities'); rows = opp['rows']
boards = {s: get('/api/board/' + s) for s in ['nfl', 'ncaaf', 'mlb', 'nhl']}

imp = lambda a: 100 / (a + 100) if a > 0 else -a / (-a + 100)
dec = lambda a: 1 + a / 100 if a > 0 else 1 + 100 / -a
def bisect(f, lo, hi):
    flo = f(lo)
    for _ in range(200):
        mid = (lo + hi) / 2; fm = f(mid)
        if (fm > 0) == (flo > 0): lo, flo = mid, fm
        else: hi = mid
    return (lo + hi) / 2
def devig(a, b, method):
    q = [imp(a), imp(b)]; T = sum(q)
    if method == 'multiplicative': return [x / T for x in q]
    if method == 'power':
        k = bisect(lambda k: sum(x ** k for x in q) - 1, 1, 8); return [x ** k for x in q]
    if method == 'shin':
        at = lambda z: [((z * z + 4 * (1 - z) * x * x / T) ** .5 - z) / (2 * (1 - z)) for x in q]
        z = bisect(lambda z: sum(at(z)) - 1, 0, .5); return at(z)
    if method == 'odds-ratio':
        c = bisect(lambda c: sum(x / (x + c * (1 - x)) for x in q) - 1, 1, 50); return [x / (x + c * (1 - x)) for x in q]
METHODS = ['multiplicative', 'power', 'shin', 'odds-ratio']
ev = lambda p, odds: (p * dec(odds) - 1) * 100

# NHL totals these books settle on 60 minutes must never be listed (lib/bookrules.js).
REG = {'1xbet', 'tabtouch', 'unibet', 'virginbet', 'livescorebet', 'grosvenor', 'coolbet', 'casumo'}
checked = bad = skipped = two = 0; problems = []
for r in rows:
    g = next((x for x in boards[r['sport']]['games'] if str(x['id']) == r['gameId']), None)
    m = g and g['markets'].get('s' if r['market'] == 'rl' else r['market'])
    if not m or r['live']: skipped += 1; continue
    pin = m['quotes'].get(r['references'][0]['book'])
    side = next((s for s in m['sides'] if s in r['id'].split('-')), None); other = next(s for s in m['sides'] if s != side)
    if not pin or not side or pin[side]['odds'] != r['references'][0]['odds']: skipped += 1; continue   # price moved between the two fetches
    q = m['quotes'].get(r['book'])
    if not q or q[side]['odds'] != r['odds']: skipped += 1; continue
    pair = (pin[side]['odds'], pin[other]['odds'])
    P = {k: devig(*pair, k)[0] for k in METHODS}
    for k in METHODS:
        both = devig(*pair, k); assert abs(sum(both) - 1) < 1e-9, (k, both)
    E = {k: ev(P[k], r['odds']) for k in METHODS}
    ok = (abs(P['shin'] - r['probability']) < 6e-5 and abs(E['shin'] - r['evPct']) < 0.011
          and abs(min(E.values()) - r['evLow']) < 0.011 and abs(max(E.values()) - r['evHigh']) < 0.011 and min(E.values()) > 0)
    # Reference is Pinnacle whenever it prices the market; Circa is a second check when it has the same number.
    for ref in ('pin', 'circa'):
        c = m['quotes'].get(ref)
        if ref == r['book'] or not c or any(c.get(s, {}).get('fresh') not in ('FRESH', 'AGING') for s in m['sides']) or c[side]['line'] != q[side]['line']: continue
        lows = min(ev(devig(c[side]['odds'], c[other]['odds'], k)[0], r['odds']) for k in METHODS)
        x = next((y for y in r['references'] if y['book'] == ref), None)
        if x is None or lows <= 0 or (x['odds'] == c[side]['odds'] and abs(x['evLow'] - lows) > 0.011): ok = False
    two += len(r['references']) == 2
    if r['sport'] == 'nhl' and r['market'] == 't' and r['book'] in REG: ok = False
    checked += 1
    if not ok: bad += 1; problems.append((r['id'], {k: round(v, 2) for k, v in E.items()}, r['evPct'], r['evLow'], r['evHigh']))
print(f"{len(rows)} rows: {checked} recomputed independently, {bad} mismatches, {skipped} skipped (price moved between fetches or live)")
print(f"{two} cleared both Pinnacle and Circa, {checked - two} had one sharp price at the number, {opp.get('heldBack')} held back because the two disagree")
for p in problems[:5]: print('  MISMATCH', p)
seed = json.loads(re.search(r'id="seed">(.*?)</script>', html, re.S).group(1))
live = [x for x in seed['rows'] if x['expiresAt'] > seed['serverAt']]
tile = int(re.search(r'id="s-total"[^>]*>(\d+)', html).group(1))
counts = sum(int(c) for _, c in re.findall(r'data-count="(\w+)">(\d+)', html))
print(f"page total {tile} = rows {len(live)} = sum of board counts {counts}: {tile == len(live) == counts}")
print(f"books {len({x['book'] for x in live})}, best EV {max(x['evPct'] for x in live)}, lowest EV across methods among all rows {min(x['evLow'] for x in live)} (must be > 0)")
print(f"longest price listed: +{max(x['odds'] for x in live)}; moneyline rows {sum(x['market']=='ml' for x in live)} of {len(live)}")
sys.exit(1 if bad or not (tile == len(live) == counts) else 0)
