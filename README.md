# MiLB Attendance Trends

Phone-first, no dependencies (plain JS + SVG). Works on GitHub Pages.

## Use your real data
1. In the Google Sheet, open the Output_v2 tab: File > Download > CSV. Save as `raw/Output_v2.csv`.
2. (Optional, for "capacity filled") Download the Input tab as CSV, save as `raw/Input.csv`.
3. Build:  `python3 scripts/build_data.py --input raw/Output_v2.csv --caps raw/Input.csv`
4. Preview: `python3 -m http.server 8000` then open http://localhost:8000
5. Publish: push the folder to GitHub, Settings > Pages > deploy from the main branch (root).

Sample data (fake) is included so you can try it now:
`python3 scripts/make_sample_data.py && python3 scripts/build_data.py --input raw/sample --caps raw/sample/sample_caps.csv --sample`

## Notes
- Game links use `GAME_LINK_BASE` at the top of `js/app.js`.
- Pages: Trends (grid / trend), Compare, Attendance vs wins, Day of week & month, Map (placeholder), Data notes.
