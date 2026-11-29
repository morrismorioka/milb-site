#!/usr/bin/env python3
"""Fake data in the real Output_v2 column format (names are obviously fake)."""
import csv, random, math, datetime as dt, os
random.seed(7)
OUT = os.path.join(os.path.dirname(__file__), '..', 'raw', 'sample')
os.makedirs(OUT, exist_ok=True)
LEVELS = [('AAA', 'AAA', 2, 10, 7500), ('AA', 'AA', 3, 10, 4800),
          ('A+', 'High-A', 3, 10, 3300), ('A', 'Single-A', 3, 10, 2300)]
DOW = [1.12, 0.78, 0.82, 0.86, 0.95, 1.15, 1.25]  # Mon..Sun? index by Python weekday (Mon=0)
DOW = [0.80, 0.78, 0.84, 0.90, 1.12, 1.22, 1.15]
teams = []
for code, tag, nlg, per, base in LEVELS:
    for l in range(nlg):
        lg = f"Sample {tag} League {chr(65+l)}"
        for k in range(per):
            n = f"Sample {tag} {chr(65+l)}{k+1:02d}"
            b = base * random.lognormvariate(0, .28)
            teams.append(dict(code=code, tag=tag, lg=lg, name=n, base=b,
                              trend=random.uniform(-.03, .09), str=random.gauss(0, 1),
                              cap=int(b * random.uniform(1.5, 2.6)), gm=random.choice([0, 0, 1]), ),)
rows = []
pk = 700000
YEARS = {2022: ('04-05', '09-25'), 2023: ('03-30', '09-24'), 2024: ('03-29', '09-22'),
         2025: ('03-28', '09-21'), 2026: ('03-27', '09-27')}
covid = {2022: .72, 2023: .92, 2024: 1.0, 2025: 1.04, 2026: 1.07}
for t in teams:
    for y, (a, b) in YEARS.items():
        d0 = dt.date.fromisoformat(f"{y}-{a}"); d1 = dt.date.fromisoformat(f"{y}-{b}")
        days = [d0 + dt.timedelta(i) for i in range((d1 - d0).days + 1) if (d0 + dt.timedelta(i)).weekday() != 0]
        random.shuffle(days)
        days = sorted(days[:66])
        scale = covid[y] * (1 + t['trend']) ** (y - 2022) * (1 + .03 * t['str'])
        for i, d in enumerate(days):
            pk += 1
            r = random.random()
            if r < .06:
                st, att, hs, as_ = 'Postponed', '', '', ''
            else:
                st = 'Played'
                m = DOW[d.weekday()] * (1.12 if d.month in (6, 7) else .93 if d.month in (4, 9) else 1)
                att = int(t['base'] * scale * m * random.lognormvariate(0, .17))
                if random.random() < .03: att = int(att * random.uniform(1.5, 2.2))
                att = min(att, int(t['cap'] * 1.05))
                p = 1 / (1 + math.exp(-(t['str'] * .35)))
                hs, as_ = (random.randint(2, 11), random.randint(0, 8))
                if random.random() < p and hs <= as_: hs, as_ = as_ + 1, hs
                if random.random() > p and hs > as_: hs, as_ = as_, hs + 1
            night = random.random() < .75
            tm = '19:05' if night else '13:05'
            rows.append([t['code'], t['lg'], t['name'], 'Sample City', 'Sample Park', '',
                         f"{d.month}/{d.day}/{d.year}", tm, 'night' if night else 'day', att, st, hs, as_,
                         'Sample Opponent', 150 if st == 'Played' else '', 'Clear', 75, '5 mph', 1, y,
                         tm, 'ET', '', '', pk, f"https://www.mlb.com/milb/gameday/{pk}"])
hdr = ['Level', 'League', 'Team', 'City', 'Venue', 'Capacity', 'Date', 'GameTime', 'DayNight', 'Attendance', 'Status',
       'HomeScore', 'AwayScore', 'AwayTeam', 'Duration', 'Weather', 'Temperature', 'Wind_Speed', 'GameNumber', 'Season',
       'LocalTime', 'LocalTZ', 'Deviation_Rate_v2', 'Is_Excluded', 'GamePk', 'GameLink']
with open(os.path.join(OUT, 'sample_games.csv'), 'w', newline='') as f:
    w = csv.writer(f); w.writerow(hdr); w.writerows(rows)
with open(os.path.join(OUT, 'sample_caps.csv'), 'w', newline='') as f:
    w = csv.writer(f); w.writerow(['', '', '', '']); w.writerow(['', 'LV', 'Name', 'Cap.'])
    for t in teams: w.writerow(['', t['tag'], t['name'], f"{t['cap']:,}"])
print(len(teams), 'teams', len(rows), 'rows')
