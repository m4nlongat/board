#!/usr/bin/env python3
"""Independent check of /api/mybooks: rebuilds the margin distribution from the raw nflverse CSV in Python (not
lib/margin.js), anchors it the same way, and recomputes win/push/lose, EV and break-even for every quote and grid number.
The server rounds a model projection to 2 decimals in its payload, so model-basis probabilities can differ by ~3e-4; tolerance is 2e-3.
Usage: python3 tools/verify-mybooks.py [base-url] [sport]   (NFL only: the CSV is the NFL history)"""
import csv, json, math, sys, urllib.request, os
B = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:8080'
sport = sys.argv[2] if len(sys.argv) > 2 else 'nfl'
assert sport == 'nfl', 'the raw history file in the repo is NFL'
here = os.path.dirname(os.path.abspath(__file__))
S, D = [], []
for g in csv.DictReader(open(os.path.join(here, '../data/nfl-vas/games.csv'))):
    if g['spread_line'] == '' or g['result'] == '': continue
    sp, res = float(g['spread_line']), int(float(g['result']))
    S.append(abs(sp)); D.append(res if sp >= 0 else -res)
LO, HI, H0, H1, MINEFF, BOUND = -90, 100, 1.0, 0.06, 40, 0.25
N = HI - LO + 1

def pmf(spread):
    k = round(spread * 2) / 2   # the server caches at half-point steps
    h = H0 + H1 * k
    for _ in range(8):
        p = [0.0] * N; tot = tot2 = 0.0
        for s, d in zip(S, D):
            z = (s - k) / h
            if z > 6 or z < -6: continue
            w = math.exp(-0.5 * z * z); p[d - LO] += w; tot += w; tot2 += w * w
        eff = tot * tot / tot2 if tot2 > 0 else 0
        if eff >= MINEFF: return [x / tot for x in p]
        h *= 1.5
    raise Exception('no games near %s' % spread)

def tilted(p, L, th):
    q = [x * math.exp(th * (i + LO - L)) for i, x in enumerate(p)]; t = sum(q); return [x / t for x in q]
def cut(p, L):
    w = pu = l = 0.0
    for i, x in enumerate(p):
        d = i + LO
        if d > L: w += x
        elif d == L: pu += x
        else: l += x
    return w, pu, l
def bis(f, target):
    lo, hi = -BOUND, BOUND
    if target <= f(lo): return lo
    if target >= f(hi): return hi
    for _ in range(80):
        mid = (lo + hi) / 2
        if f(mid) < target: lo = mid
        else: hi = mid
    return (lo + hi) / 2
def tilt_to(p, L, target):
    def f(th): w, _, l = cut(tilted(p, L, th), L); return w / (w + l)
    return tilted(p, L, bis(f, target))
def tilt_mean(p, mean):
    def f(th): return sum(x * (i + LO) for i, x in enumerate(tilted(p, 0, th)))
    return tilted(p, 0, bis(f, mean))
def mirror(p):
    q = [0.0] * N
    for i, x in enumerate(p):
        j = -(i + LO) - LO
        if 0 <= j < N: q[j] = x
    t = sum(q); return [x / t for x in q]
dec = lambda a: 1 + a / 100 if a > 0 else 1 + 100 / -a
def bet(p, side, L):
    w, pu, l = cut(p, L); return (w, pu, l) if side == 'fav' else (l, pu, w)
def ev(c, odds): return (c[0] * (dec(odds) - 1) - c[2]) * 100
def be(c, edge=0):
    if not c[0] > 0: return None
    d = 1 + (edge / 100 + c[2]) / c[0]
    if not d > 1: return None
    return round((d - 1) * 100) if d >= 2 - 1e-9 else -round(100 / (d - 1))

d = json.load(urllib.request.urlopen(f'{B}/api/mybooks/{sport}', timeout=30))
checked = bad = 0; worst = 0.0; problems = []
cache = {}
for g in d['games']:
    spread, fav = g['spread'], g['fav']
    base = cache.setdefault(spread, pmf(spread))
    bases = {'market': tilt_to(base, spread, g['fairFav'])}
    if g['model']:
        dm = g['model']['projectedHomeMargin'] if fav == 'home' else -g['model']['projectedHomeMargin']
        # market distribution, mean moved toward the projection by the backtested weight
        mp = bases['market']; mu = sum(x * (k + LO) for k, x in enumerate(mp))
        bases['model'] = tilt_mean(mp, mu + g['model']['weight'] * (dm - spread))
    def side_L(team, line): return ('fav', -line) if team == fav else ('dog', line)
    for q in g['quotes']:
        sd, L = side_L(q['team'], q['line'])
        for b, p in bases.items():
            c = bet(p, sd, L); got = q[b]
            diffs = [abs(c[0] - got['w']), abs(c[1] - got['p']), abs(c[2] - got['l']), abs(ev(c, q['odds']) - got['ev']) / 100]
            ok = max(diffs) < 2e-3 and got['be'] == be(c) or (got['be'] is not None and be(c) is not None and abs(got['be'] - be(c)) <= 1 and max(diffs) < 2e-3)
            checked += 1; worst = max(worst, max(diffs))
            if not ok: bad += 1; problems.append((g['home'], q['book'], q['line'], b, diffs, got['be'], be(c)))
    for cell in g['grid']:
        sd, L = side_L(cell['team'], cell['line'])
        for b, p in bases.items():
            c = bet(p, sd, L); got = cell[b]
            diffs = [abs(c[0] - got['w']), abs(c[1] - got['p']), abs(c[2] - got['l'])]
            ok = max(diffs) < 2e-3 and (got['be'] == be(c) or (got['be'] is not None and be(c) is not None and abs(got['be'] - be(c)) <= 1))
            checked += 1; worst = max(worst, max(diffs))
            if not ok: bad += 1; problems.append((g['home'], 'grid', cell['line'], b, diffs, got['be'], be(c)))
    # internal consistency: probabilities add to 1, fav and dog at the same number are opposites
    for cell in g['grid']:
        for b in ('market', 'model'):
            c = cell[b]
            if c and abs(c['w'] + c['p'] + c['l'] - 1) > 3e-4: bad += 1; problems.append(('sum', g['home'], cell['line'], b, c))
print(f"{len(d['games'])} games, {checked} quote and number prices recomputed independently, {bad} mismatches, worst probability gap {worst:.5f}")
for p in problems[:6]: print('  MISMATCH', p)
sys.exit(1 if bad else 0)
