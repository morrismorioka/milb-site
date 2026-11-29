#!/usr/bin/env python3
"""CSV (Output_v2 export) -> data/data.json + data/games/<team>.json

  python3 scripts/build_data.py --input raw/Output_v2.csv [--caps raw/Input.csv]
  python3 scripts/build_data.py --input raw/sample --caps raw/sample/sample_caps.csv --sample
"""
import argparse, csv, glob, json, os, re, datetime as dt, sys

LV = {'AAA': 'AAA', 'AA': 'AA', 'A+': 'High-A', 'HIGH-A': 'High-A', 'A': 'Single-A', 'SINGLE-A': 'Single-A'}
LEVELS = ['AAA', 'AA', 'High-A', 'Single-A']

# Same franchise, renamed over the years -> one team (newest name is shown)
RENAMES = {
    'Oklahoma City Dodgers': 'Oklahoma City Comets', 'Oklahoma City Baseball Club': 'Oklahoma City Comets',
    'Bowie Baysox': 'Chesapeake Baysox', 'Rome Braves': 'Rome Emperors', 'Salem Red Sox': 'Salem RidgeYaks', 'Tennessee Smokies': 'Knoxville Smokies', 'Mississippi Braves': 'Columbus Clingstones',
    'Lynchburg Hillcats': 'Hill City Howlers', 'Carolina Mudcats': 'Wilson Warbirds',
}
def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')

def to_iso(s):
    s = str(s).strip()
    m = re.match(r'^(\d{1,2})/(\d{1,2})/(\d{4})$', s)
    if m: return f"{m.group(3)}-{int(m.group(1)):02d}-{int(m.group(2)):02d}"
    m = re.match(r'^(\d{4})-(\d{2})-(\d{2})', s)
    return m.group(0) if m else ''

def num(x):
    try: return float(str(x).replace(',', ''))
    except ValueError: return None

def read_rows(path):
    files = [path] if os.path.isfile(path) else sorted(glob.glob(os.path.join(path, '**', '*.csv'), recursive=True))
    for f in files:
        if 'caps' in os.path.basename(f): continue
        with open(f, newline='', encoding='utf-8-sig') as fh:
            for r in csv.DictReader(fh): yield r

def read_caps(path):
    caps = {}
    if not path: return caps
    with open(path, newline='', encoding='utf-8-sig') as fh:
        rows = list(csv.reader(fh))
    h = next((i for i, r in enumerate(rows) if 'Name' in r and any(c.startswith('Cap') for c in r)), None)
    if h is None: return caps
    ni = rows[h].index('Name'); ci = next(i for i, c in enumerate(rows[h]) if c.startswith('Cap'))
    for r in rows[h + 1:]:
        if len(r) > ci and (n := num(r[ci])): caps[r[ni].strip()] = int(n)
    return caps

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--input', required=True); ap.add_argument('--caps'); ap.add_argument('--sample', action='store_true')
    ap.add_argument('--out', default=os.path.join(os.path.dirname(__file__), '..', 'data'))
    a = ap.parse_args()
    caps = read_caps(a.caps)

    games = {}
    for r in read_rows(a.input):
        lv = LV.get(str(r.get('Level', '')).strip().upper())
        iso = to_iso(r.get('Date', ''))
        if not lv or not iso: continue
        st = str(r.get('Status', '')).strip()
        if st not in ('Played', 'Postponed'): continue
        team = r['Team'].strip()
        season = int(iso[:4])
        key = (team, iso, str(r.get('GameNumber') or 1), season)
        att = num(r.get('Attendance')) or 0
        old = games.get(key)
        if old and (old['st'] == 'Played' and old['att'] > 0): continue
        games[key] = dict(team=team, lv=lv, lg=r['League'].strip(), iso=iso, season=season, st=st, att=int(att),
                          away=r.get('AwayTeam', ''), hs=num(r.get('HomeScore')), as_=num(r.get('AwayScore')),
                          dn=1 if str(r.get('DayNight', '')).lower() == 'night' else 0,
                          pk=int(num(r.get('GamePk')) or 0), venue=r.get('Venue', ''))
    if not games: sys.exit('No rows found')

    teams, leagues, S, G = {}, {}, {}, {}
    last = {}
    for g in games.values():
        g['team'] = RENAMES.get(g['team'], g['team'])
        tid = slug(g['team']); lid = slug(g['lg'])
        t = teams.setdefault(tid, dict(n=g['team'], lv=g['lv'], lg={}, v=g['venue']))
        t['lv'] = g['lv']; t.setdefault('lvy', {})[str(g['season'])] = g['lv']; t['lg'][str(g['season'])] = lid
        leagues.setdefault(lid, dict(n=g['lg'], lv=g['lv']))
        ys = S.setdefault(tid, {}).setdefault(str(g['season']), dict(
            g=0, t=0, min=None, max=None, sch=0, pp=0, w=0, l=0,
            dow=[[0, 0] for _ in range(7)], mo=[[0, 0] for _ in range(12)], dn=[[0, 0], [0, 0]]))
        if g['st'] == 'Postponed':
            ys['pp'] += 1; ys['sch'] += 1; continue
        ys['sch'] += 1
        last[g['season']] = max(last.get(g['season'], ''), g['iso'])
        if g['hs'] is not None and g['as_'] is not None and g['hs'] != g['as_']:
            ys['w' if g['hs'] > g['as_'] else 'l'] += 1
        if g['att'] < 100: continue   # 0 or 1 = placeholder, not a real crowd
        d = dt.date.fromisoformat(g['iso']); wd = (d.weekday() + 1) % 7
        ys['g'] += 1; ys['t'] += g['att']
        ys['min'] = g['att'] if ys['min'] is None else min(ys['min'], g['att'])
        ys['max'] = g['att'] if ys['max'] is None else max(ys['max'], g['att'])
        for arr, i in ((ys['dow'], wd), (ys['mo'], d.month - 1), (ys['dn'], g['dn'])):
            arr[i][0] += g['att']; arr[i][1] += 1
        G.setdefault(tid, []).append([g['iso'], g['att'], g['away'], g['hs'] if g['hs'] is None else int(g['hs']),
                                      g['as_'] if g['as_'] is None else int(g['as_']), g['dn'], g['pk']])
    for tid, t in teams.items():
        if t['n'] in caps: t['cap'] = caps[t['n']]
    seasons = sorted({int(y) for ys in S.values() for y in ys})
    meta = dict(generated=dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%d'), sample=a.sample, seasons=seasons, levels=LEVELS,
                seasonEnd={str(y): last.get(y, '') for y in seasons},
                partial={str(y): (last.get(y, '9') < f"{y}-09-01") for y in seasons})
    os.makedirs(os.path.join(a.out, 'games'), exist_ok=True)
    for f in glob.glob(os.path.join(a.out, 'games', '*.json')): os.remove(f)
    for tid, rows in G.items():
        rows.sort()
        with open(os.path.join(a.out, 'games', tid + '.json'), 'w') as fh: json.dump(rows, fh, separators=(',', ':'))
    with open(os.path.join(a.out, 'data.json'), 'w') as fh:
        json.dump(dict(meta=meta, teams=teams, leagues=leagues, s=S), fh, separators=(',', ':'))
    print(f"teams {len(teams)}  leagues {len(leagues)}  seasons {seasons}  games {sum(len(v) for v in G.values())}")

main()
