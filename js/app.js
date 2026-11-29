/* MiLB Attendance Trends — vanilla JS, SVG charts, no dependencies. */
(function () {
'use strict';

// ---------- config ----------
var GAME_LINK_BASE = 'https://www.milb.com/gameday/', GAME_LINK_END = '/final/box';   // MiLB box score page
var PALETTE = ['#1f5fbf', '#d9730d', '#0f8f7d', '#8a4fbf'];
var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---------- tiny helpers ----------
var D = null;
var app = document.getElementById('app');
function $(s, r) { return (r || document).querySelector(s); }
function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
function el(tag, attrs) {
  var e = document.createElement(tag);
  Object.keys(attrs || {}).forEach(function (k) {
    var v = attrs[k];
    if (k === 'class') e.className = v;
    else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
    else if (k === 'html') e.innerHTML = v;
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  });
  (function add(list) {
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (c == null || c === false) continue;
      if (Array.isArray(c)) add(c);
      else e.append(c.nodeType ? c : document.createTextNode(c));
    }
  })(Array.prototype.slice.call(arguments, 2));
  return e;
}
function fromHTML(s) { var d = document.createElement('div'); d.innerHTML = s.trim(); return d.firstChild; }
function fmt(n) { return n == null || isNaN(n) ? '–' : Math.round(n).toLocaleString('en-US'); }
function fmtK(v) { return v >= 10000 ? Math.round(v / 1000) + 'k' : v >= 1000 ? (Math.round(v / 100) / 10) + 'k' : String(Math.round(v)); }
function pct(x, d) { return x == null || isNaN(x) ? '–' : (x * 100).toFixed(d == null ? 1 : d) + '%'; }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
var store = {
  get: function (k, d) { try { var v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
  set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
};
function delta(a, b) {
  if (a == null || b == null || !b) return { txt: '', cls: 'flat', r: null };
  var r = a / b - 1, s = Math.abs(r) < 0.0005 ? '' : r > 0 ? '▲' : '▼';
  return { txt: (s ? s + ' ' : '') + (r > 0 ? '+' : '') + (r * 100).toFixed(1) + '%', cls: r > 0.0005 ? 'up' : r < -0.0005 ? 'down' : 'flat', r: r };
}
function niceStep(raw) {
  var m = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / m;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * m;
}
function fmtDate(iso) { var p = iso.split('-'); return MON[+p[1] - 1] + ' ' + (+p[2]) + ', ' + p[0]; }

// ---------- settings / theme ----------
var settings = { theme: store.get('theme', 'auto'), metric: store.get('metric', 'avg') };
function resolvedTheme() {
  if (settings.theme === 'auto') return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  return settings.theme;
}
function applyTheme() { document.documentElement.dataset.theme = resolvedTheme(); }
function theme() {
  var cs = getComputedStyle(document.documentElement);
  function g(n) { return cs.getPropertyValue(n).trim(); }
  return { bg: g('--bg'), text: g('--text'), muted: g('--muted'), line: g('--line'), accent: g('--accent'), band: g('--band'), card: g('--card'), accent2: g('--accent2') };
}

// ---------- data model ----------
var cache = {};
function parseEnt(s) { var p = (s || '').split(':'); return { k: p[0], id: p.slice(1).join(':') }; }
function entKey(e) { return e.k + ':' + e.id; }
function entName(e) {
  if (e.k === 'team') return D.teams[e.id] ? D.teams[e.id].n : e.id;
  if (e.k === 'league') return D.leagues[e.id] ? D.leagues[e.id].n : e.id;
  return 'All ' + e.id;
}
function entLevel(e) {
  if (e.k === 'team') return D.teams[e.id].lv;
  if (e.k === 'league') return D.leagues[e.id].lv;
  return e.id;
}
function tl(t, y) { return (t.lvy && t.lvy[y]) || t.lv; }
function members(e, y) {
  var out = [], id;
  if (e.k === 'team') return [e.id];
  for (id in D.teams) {
    var t = D.teams[id];
    if (e.k === 'level' ? tl(t, y) === e.id : t.lg[y] === e.id) out.push(id);
  }
  return out;
}
function blank() {
  return { g: 0, t: 0, min: null, max: null, sch: 0, pp: 0, w: 0, l: 0,
    dow: [0, 1, 2, 3, 4, 5, 6].map(function () { return [0, 0]; }),
    mo: MON.map(function () { return [0, 0]; }), dn: [[0, 0], [0, 0]] };
}
function addTo(o, s) {
  o.g += s.g; o.t += s.t; o.sch += s.sch; o.pp += s.pp; o.w += s.w; o.l += s.l;
  if (s.min != null) o.min = o.min == null ? s.min : Math.min(o.min, s.min);
  if (s.max != null) o.max = o.max == null ? s.max : Math.max(o.max, s.max);
  s.dow.forEach(function (p, i) { o.dow[i][0] += p[0]; o.dow[i][1] += p[1]; });
  s.mo.forEach(function (p, i) { o.mo[i][0] += p[0]; o.mo[i][1] += p[1]; });
  s.dn.forEach(function (p, i) { o.dn[i][0] += p[0]; o.dn[i][1] += p[1]; });
}
function agg(e, y) {
  var key = entKey(e) + '|' + y;
  if (cache[key]) return cache[key];
  var o = blank();
  members(e, y).forEach(function (id) { var s = D.s[id] && D.s[id][y]; if (s) addTo(o, s); });
  return (cache[key] = o);
}
function combine(e, years) { var o = blank(); years.forEach(function (y) { addTo(o, agg(e, y)); }); return o; }
function avg(a) { return a && a.g ? a.t / a.g : null; }
function metricVal(a, m) { return !a || !a.g ? null : (m || settings.metric) === 'total' ? a.t : a.t / a.g; }
function years(per) { var Y = D.meta.seasons; return per === '3' ? Y.slice(-3) : Y; }
function levelTeams(lv, y) {
  return Object.keys(D.teams).filter(function (id) {
    var t = D.teams[id];
    return y ? tl(t, y) === lv && D.s[id] && D.s[id][y] : (t.lv === lv || Object.keys(t.lvy || {}).some(function (k) { return t.lvy[k] === lv; }));
  });
}
function rankIn(id, y) {
  var lv = tl(D.teams[id], y);
  var list = levelTeams(lv, y).map(function (t) { return { t: t, v: avg(agg({ k: 'team', id: t }, y)) }; })
    .filter(function (x) { return x.v != null; }).sort(function (a, b) { return b.v - a.v; });
  var i = list.findIndex(function (x) { return x.t === id; });
  return i < 0 ? null : { r: i + 1, n: list.length };
}
function optionsFor(lv) {
  var o = [{ v: 'level:' + lv, t: 'All ' + lv, g: 'Level' }];
  Object.keys(D.leagues).filter(function (id) { return D.leagues[id].lv === lv; })
    .sort(function (a, b) { return D.leagues[a].n.localeCompare(D.leagues[b].n); })
    .forEach(function (id) { o.push({ v: 'league:' + id, t: D.leagues[id].n, g: 'Leagues' }); });
  levelTeams(lv).sort(function (a, b) { return D.teams[a].n.localeCompare(D.teams[b].n); })
    .forEach(function (id) { o.push({ v: 'team:' + id, t: D.teams[id].n, g: 'Teams' }); });
  return o;
}

// ---------- UI atoms ----------
function seg(opts, cur, onPick, label) {
  var d = el('div', { class: 'seg', role: 'group', 'aria-label': label || '' });
  opts.forEach(function (o) {
    d.append(el('button', { type: 'button', 'aria-pressed': String(o.v === cur), onclick: function () { onPick(o.v); } }, o.t));
  });
  return d;
}
function selectEl(opts, cur, onPick, label) {
  var s = el('select', { 'aria-label': label || '', onchange: function () { onPick(s.value); } });
  var g = null, lastG = null;
  opts.forEach(function (o) {
    if (o.g !== lastG) { g = o.g ? el('optgroup', { label: o.g }) : s; if (o.g) s.append(g); lastG = o.g; }
    var op = el('option', { value: o.v }, o.t); if (o.v === cur) op.selected = true; g.append(op);
  });
  return s;
}
function row(k, v) { return el('div', { class: 'row' }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, v)); }

// ---------- charts (SVG strings; explicit colors so they can be exported) ----------
function lineChart(o) {
  var th = theme(), W = 360, H = o.h || 230, L = 42, R = 12, T = 10, B = 28, n = o.years.length;
  var vals = []; o.series.forEach(function (s) { s.vals.forEach(function (v) { if (v != null) vals.push(v); }); });
  var maxLine = Math.max.apply(null, vals.concat([1])), minLine = Math.min.apply(null, vals.concat([maxLine]));
  var top = maxLine;
  if (o.band) {
    var bh = Math.max.apply(null, o.band.hi.filter(function (v) { return v != null; }).concat([0]));
    top = Math.max(maxLine, Math.min(bh, maxLine * 1.45));
  }
  top *= 1.05;
  var lo = 0;
  if (o.zero === false) lo = Math.max(0, Math.floor(minLine * 0.9 / niceStep((top - minLine) / 4)) * niceStep((top - minLine) / 4));
  var step = niceStep((top - lo) / 4), ymax = lo + Math.ceil((top - lo) / step) * step;
  var pw = W - L - R - 24;
  function x(i) { return L + 12 + (n === 1 ? pw / 2 : i * pw / (n - 1)); }
  function y(v) { return T + (1 - (v - lo) / (ymax - lo)) * (H - T - B); }
  var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" role="img" aria-label="' + esc(o.aria || 'Line chart') + '">';
  s += '<defs><clipPath id="cp"><rect x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (H - T - B) + '"/></clipPath></defs>';
  s += '<rect width="' + W + '" height="' + H + '" fill="' + th.bg + '"/>';
  for (var v = lo; v <= ymax + 1e-6; v += step) {
    s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" stroke="' + th.line + '" stroke-width="1"/>';
    s += '<text x="' + (L - 6) + '" y="' + (y(v) + 3.5) + '" text-anchor="end" font-size="10.5" fill="' + th.muted + '">' + (o.yFmt ? o.yFmt(v) : fmtK(v)) + '</text>';
  }
  o.years.forEach(function (yr, i) {
    s += '<text x="' + x(i) + '" y="' + (H - 9) + '" text-anchor="middle" font-size="11" fill="' + th.muted + '">' + yr + (o.partial && o.partial[yr] ? '*' : '') + '</text>';
  });
  if (o.band) {
    var up = [], dn = [];
    for (var i = 0; i < n; i++) if (o.band.hi[i] != null) { up.push(x(i) + ',' + y(Math.min(o.band.hi[i], ymax * 1.5))); dn.unshift(x(i) + ',' + y(o.band.lo[i])); }
    if (up.length > 1) s += '<polygon clip-path="url(#cp)" points="' + up.concat(dn).join(' ') + '" fill="' + th.band + '"/>';
    else if (up.length === 1) { var i1 = o.band.hi.findIndex(function (q) { return q != null; }); s += '<line clip-path="url(#cp)" x1="' + x(i1) + '" x2="' + x(i1) + '" y1="' + y(Math.min(o.band.hi[i1], ymax)) + '" y2="' + y(o.band.lo[i1]) + '" stroke="' + th.band + '" stroke-width="14"/>'; }
  }
  o.series.forEach(function (sr) {
    var d = '', pen = false;
    sr.vals.forEach(function (val, i) { if (val == null) { pen = false; return; } d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(val).toFixed(1); pen = true; });
    s += '<path d="' + d + '" fill="none" stroke="' + sr.color + '" stroke-width="' + (sr.w || 2.6) + '"' + (sr.dash ? ' stroke-dasharray="5 4"' : '') + ' stroke-linejoin="round" stroke-linecap="round"/>';
    if (!sr.dash) sr.vals.forEach(function (val, i) { if (val != null) s += '<circle cx="' + x(i) + '" cy="' + y(val) + '" r="3.4" fill="' + sr.color + '"/>'; });
  });
  s += '<line class="guide" x1="0" x2="0" y1="' + T + '" y2="' + (H - B) + '" stroke="' + th.muted + '" stroke-width="1" style="visibility:hidden"/><g class="dots"></g>';
  s += '<rect class="hit" x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (H - T - B) + '" fill="transparent"/></svg>';
  var wrap = el('div', { class: 'chart' }); wrap.innerHTML = s;
  var svg = wrap.firstChild, hit = $('.hit', svg), guide = $('.guide', svg), dots = $('.dots', svg);
  function at(cx) {
    var r = svg.getBoundingClientRect(), px = (cx - r.left) / r.width * W;
    return clamp(Math.round((px - (L + 12)) / (n === 1 ? 1 : pw / (n - 1))), 0, n - 1);
  }
  function show(i) {
    guide.setAttribute('x1', x(i)); guide.setAttribute('x2', x(i)); guide.style.visibility = 'visible';
    dots.innerHTML = o.series.map(function (sr) { return sr.vals[i] == null ? '' : '<circle cx="' + x(i) + '" cy="' + y(sr.vals[i]) + '" r="5.5" fill="' + sr.color + '" stroke="' + th.bg + '" stroke-width="2"/>'; }).join('');
    if (o.onScrub) o.onScrub(i);
  }
  function hide() { guide.style.visibility = 'hidden'; dots.innerHTML = ''; if (o.onScrub) o.onScrub(null); }
  hit.addEventListener('pointerdown', function (e) { show(at(e.clientX)); });
  hit.addEventListener('pointermove', function (e) { show(at(e.clientX)); });
  hit.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') hide(); });
  wrap.svg = svg; wrap.show = show; wrap.hide = hide;
  return wrap;
}

function barChart(o) {
  var th = theme(), W = 360, H = o.h || 150, L = 6, R = 6, T = 20, B = 22, n = o.labels.length;
  var max = Math.max.apply(null, o.vals.concat(o.ref || []).filter(function (v) { return v != null; }).concat([1])) * 1.08;
  var slot = (W - L - R) / n, bw = Math.min(slot * 0.62, 38);
  function y(v) { return T + (1 - v / max) * (H - T - B); }
  var best = o.vals.indexOf(Math.max.apply(null, o.vals.filter(function (v) { return v != null; })));
  var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" role="img" aria-label="' + esc(o.aria || 'Bar chart') + '"><rect width="' + W + '" height="' + H + '" fill="' + th.bg + '"/>';
  s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0) + '" y2="' + y(0) + '" stroke="' + th.line + '"/>';
  o.vals.forEach(function (v, i) {
    var cx = L + slot * i + slot / 2;
    if (v != null) {
      s += '<rect x="' + (cx - bw / 2) + '" y="' + y(v) + '" width="' + bw + '" height="' + (y(0) - y(v)) + '" rx="3" fill="' + (i === best ? th.accent : th.accent) + '" opacity="' + (i === best ? 1 : .55) + '"/>';
      s += '<text x="' + cx + '" y="' + (y(v) - 5) + '" text-anchor="middle" font-size="10.5" font-weight="' + (i === best ? 700 : 400) + '" fill="' + th.text + '">' + (o.fmt ? o.fmt(v) : fmtK(v)) + '</text>';
    }
    if (o.ref && o.ref[i] != null) s += '<line x1="' + (cx - bw / 2 - 3) + '" x2="' + (cx + bw / 2 + 3) + '" y1="' + y(o.ref[i]) + '" y2="' + y(o.ref[i]) + '" stroke="' + th.accent2 + '" stroke-width="2.2"/>';
    s += '<text x="' + cx + '" y="' + (H - 7) + '" text-anchor="middle" font-size="11" fill="' + th.muted + '">' + o.labels[i] + '</text>';
  });
  s += '</svg>';
  var w = el('div', { class: 'chart' }); w.innerHTML = s; return w;
}

function spark(vals, color) {
  var W = 100, H = 36, p = 3, n = vals.length, ok = vals.filter(function (v) { return v != null; });
  if (ok.length < 1) return '';
  var mn = Math.min.apply(null, ok), mx = Math.max.apply(null, ok), rg = mx - mn || 1;
  var pts = [];
  vals.forEach(function (v, i) { if (v != null) pts.push([p + i * (W - 2 * p) / Math.max(n - 1, 1), H - p - (v - mn) / rg * (H - 2 * p - 2)]); });
  var last = pts[pts.length - 1];
  return '<svg viewBox="0 0 ' + W + ' ' + H + '" aria-hidden="true"><polyline fill="none" stroke="' + color + '" stroke-width="2" stroke-linejoin="round" points="' + pts.map(function (q) { return q.join(','); }).join(' ') + '"/><circle cx="' + last[0] + '" cy="' + last[1] + '" r="2.8" fill="' + color + '"/></svg>';
}

// ---------- save as image ----------
function saveImage(svgEl, title, sub, name) {
  var th = theme(), clone = svgEl.cloneNode(true);
  var g = clone.querySelector('.guide'); if (g) g.remove();
  var d = clone.querySelector('.dots'); if (d) d.remove();
  var vb = clone.getAttribute('viewBox').split(' ').map(Number), w = 1200, ch = Math.round(w * vb[3] / vb[2]);
  clone.setAttribute('width', w); clone.setAttribute('height', ch);
  var img = new Image();
  img.onload = function () {
    var padTop = 150, footer = 70, c = document.createElement('canvas');
    c.width = w; c.height = padTop + ch + footer;
    var x = c.getContext('2d');
    x.fillStyle = th.bg; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = th.text; x.font = '700 46px system-ui,-apple-system,Segoe UI,Roboto,sans-serif'; x.fillText(title, 40, 70);
    x.fillStyle = th.muted; x.font = '28px system-ui,-apple-system,Segoe UI,Roboto,sans-serif'; x.fillText(sub, 40, 118);
    x.drawImage(img, 0, padTop, w, ch);
    x.fillStyle = th.muted; x.font = '24px system-ui,-apple-system,Segoe UI,Roboto,sans-serif';
    x.fillText('Source: MLB Stats API, regular-season games  ·  MiLB Attendance Trends', 40, padTop + ch + 44);
    c.toBlob(function (b) {
      var a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name + '.png';
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    });
  };
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(clone));
}
function slugify(s) { return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

// ---------- routing ----------
var timer = null;
function stopPlay() { if (timer) { clearInterval(timer); timer = null; } }
function parseHash() {
  var s = location.hash.slice(1) || '/', i = s.indexOf('?'), p = i < 0 ? s : s.slice(0, i), q = {};
  (i < 0 ? '' : s.slice(i + 1)).split('&').filter(Boolean).forEach(function (kv) {
    var a = kv.split('='); q[decodeURIComponent(a[0])] = decodeURIComponent(a[1] || '');
  });
  return { p: p, q: q };
}
function setQ(patch, rerender) {
  var h = parseHash(), q = h.q;
  Object.keys(patch).forEach(function (k) { q[k] = patch[k]; });
  Object.keys(q).forEach(function (k) { if (q[k] === '' || q[k] == null) delete q[k]; });
  var qs = Object.keys(q).map(function (k) { return encodeURIComponent(k) + '=' + encodeURIComponent(q[k]); }).join('&');
  history.replaceState(null, '', '#' + h.p + (qs ? '?' + qs : ''));
  if (rerender !== false) render(true);
}
var PAGES = [
  { p: '/', t: 'Trends', s: 'by level, league, team' },
  { p: '/compare', t: 'Compare', s: 'team · league · level' },
  { p: '/wins', t: 'Attendance vs wins', s: '' },
  { p: '/breakdown', t: 'Day of week & month', s: '' },
  { p: '/map', t: 'Ballpark map', s: 'coming next' },
  { p: '/about', t: 'Data notes', s: '' }
];
function render(keep) {
  var y0 = window.scrollY, h = parseHash();
  if (h.p !== '/') stopPlay();
  var page = { '/': pageHome, '/compare': pageCompare, '/wins': pageWins, '/breakdown': pageBreakdown, '/map': pageMap, '/about': pageAbout }[h.p] || pageHome;
  app.innerHTML = '';
  app.append(page(h.q));
  var links = $('#drawerLinks'); links.innerHTML = '';
  PAGES.forEach(function (pg) {
    links.append(el('a', { href: '#' + pg.p, class: pg.p === h.p ? 'on' : '', onclick: closeMenu }, el('span', {}, pg.t), el('small', {}, pg.s)));
  });
  var cur = PAGES.find(function (pg) { return pg.p === h.p; });
  document.title = (cur && cur.p !== '/' ? cur.t + ' · ' : '') + 'MiLB Attendance Trends';
  window.scrollTo(0, keep ? y0 : 0);
}
function openMenu() { $('#drawer').hidden = false; $('#scrim').hidden = false; $('#menuBtn').setAttribute('aria-expanded', 'true'); $('#closeBtn').focus(); }
function closeMenu() { $('#drawer').hidden = true; $('#scrim').hidden = true; $('#menuBtn').setAttribute('aria-expanded', 'false'); }
function buildSettings() {
  var t = $('#setTheme'), m = $('#setMetric'); t.innerHTML = ''; m.innerHTML = '';
  t.append(seg([{ v: 'auto', t: 'Auto' }, { v: 'light', t: 'Light' }, { v: 'dark', t: 'Dark' }], settings.theme, function (v) { settings.theme = v; store.set('theme', v); applyTheme(); buildSettings(); render(true); }, 'Dark mode'));
  m.append(seg([{ v: 'avg', t: 'Per game' }, { v: 'total', t: 'Season total' }], settings.metric, function (v) { settings.metric = v; store.set('metric', v); buildSettings(); render(true); }, 'Number shown'));
}

// ---------- shared sections ----------
function dayBars(a, refA) {
  function av(p) { return p[1] ? p[0] / p[1] : null; }
  return barChart({ labels: DOW, vals: a.dow.map(av), ref: refA ? refA.dow.map(av) : null, aria: 'Average attendance by day of week' });
}
function monthBars(a, refA) {
  function av(p) { return p[1] ? p[0] / p[1] : null; }
  var idx = []; a.mo.forEach(function (p, i) { if (p[1] > 0) idx.push(i); });
  return barChart({ labels: idx.map(function (i) { return MON[i]; }), vals: idx.map(function (i) { return av(a.mo[i]); }), ref: refA ? idx.map(function (i) { return av(refA.mo[i]); }) : null, aria: 'Average attendance by month' });
}
function dnBars(a) {
  function av(p) { return p[1] ? p[0] / p[1] : null; }
  return barChart({ labels: ['Day games', 'Night games'], vals: a.dn.map(av), h: 130, aria: 'Average attendance, day versus night' });
}
function kpi(n, t) { return el('div', { class: 'kpi' }, el('div', { class: 'n' }, n), el('div', { class: 't' }, t)); }
function bestDay(a) {
  var b = -1, bv = -1; a.dow.forEach(function (p, i) { if (p[1] && p[0] / p[1] > bv) { bv = p[0] / p[1]; b = i; } });
  return b < 0 ? '' : DOW[b];
}

// ---------- PAGE: Trends (home) ----------
function pageHome(q) {
  var lv = q.lv && D.meta.levels.indexOf(q.lv) >= 0 ? q.lv : 'AAA';
  var view = q.v === 'grid' ? 'grid' : 'trend';
  var per = q.p === '3' ? '3' : 'all';
  var opts = optionsFor(lv);
  var e = parseEnt(q.e && opts.some(function (o) { return o.v === q.e; }) ? q.e : 'level:' + lv);
  var Y = years(per), m = settings.metric;
  var root = el('div');

  var panel = el('div', { class: 'panel' });
  panel.append(row('View', seg([{ v: 'grid', t: 'Grid' }, { v: 'trend', t: 'Trend' }], view, function (v) { setQ({ v: v }); }, 'View')));
  panel.append(row('Period', seg([{ v: 'all', t: 'All ' + D.meta.seasons.length + ' seasons' }, { v: '3', t: 'Last 3' }], per, function (v) { setQ({ p: v === 'all' ? '' : v }); }, 'Period')));
  panel.append(row('Level', seg(D.meta.levels.map(function (l) { return { v: l, t: l }; }), lv, function (v) { setQ({ lv: v, e: '' }); }, 'Level')));
  if (view === 'trend') {
    var idx = opts.findIndex(function (o) { return o.v === entKey(e); });
    function go(d) { setQ({ e: opts[(idx + d + opts.length) % opts.length].v }); }
    var playBtn = el('button', { class: 'btn', type: 'button', 'aria-label': timer ? 'Stop autoplay' : 'Play through teams', onclick: function () {
      if (timer) { stopPlay(); render(true); return; }
      timer = setInterval(function () { var h = parseHash(), o2 = optionsFor(h.q.lv || 'AAA'), c = h.q.e || 'level:' + (h.q.lv || 'AAA'), i2 = o2.findIndex(function (x) { return x.v === c; }); setQ({ e: o2[(i2 + 1) % o2.length].v }); }, 1800);
      render(true);
    } }, timer ? '■' : '▶');
    panel.append(row('Show', [selectEl(opts, entKey(e), function (v) { setQ({ e: v }); }, 'Level, league or team'),
      el('button', { class: 'btn', type: 'button', 'aria-label': 'Previous', onclick: function () { go(-1); } }, '‹'),
      el('button', { class: 'btn', type: 'button', 'aria-label': 'Next', onclick: function () { go(1); } }, '›'), playBtn]));
  }
  root.append(panel);
  if (view === 'grid') { root.append(homeGrid(lv, per, Y)); return root; }

  // ----- trend view -----
  var all = combine(e, Y);
  root.append(el('div', { class: 'titlebar' }, el('span', { class: 'tag' }, lv), el('h2', {}, entName(e))));
  root.append(el('div', { class: 'stats' },
    el('span', {}, 'Home games ', el('b', {}, fmt(all.g))),
    el('span', {}, 'Total attendance ', el('b', {}, fmt(all.t))),
    el('span', {}, 'Average ', el('b', {}, fmt(all.g ? all.t / all.g : null)))));

  var showBand = store.get('band', '1') === '1', showAvg = store.get('lvavg', '0') === '1';
  var readout = el('div', { class: 'readout', 'aria-live': 'polite' });
  var line = Y.map(function (y) { return metricVal(agg(e, y), m); });
  function setReadout(i) {
    var j = i == null ? (function () { for (var k = Y.length - 1; k >= 0; k--) if (line[k] != null) return k; return -1; })() : i;
    readout.innerHTML = '';
    if (j < 0 || line[j] == null) { readout.append(el('div', { class: 'sub' }, 'No data')); return; }
    var prev = j > 0 ? line[j - 1] : null, d = delta(line[j], prev), a = agg(e, Y[j]);
    readout.append(el('div', { class: 'big' }, fmt(line[j]), el('span', { class: 'sub' }, m === 'total' ? ' total' : ' per game')));
    readout.append(el('div', { class: 'sub' }, Y[j] + (D.meta.partial[Y[j]] ? '* (season in progress)' : ''), ' · ', fmt(a.g), ' games',
      d.txt ? [' · ', el('span', { class: d.cls }, d.txt), ' vs ' + Y[j - 1]] : '',
      a.max != null ? ' · biggest crowd ' + fmt(a.max) + ', smallest ' + fmt(a.min) : '',
      e.k === 'team' ? (function () { var r = rankIn(e.id, Y[j]); return r ? ' · #' + r.r + ' of ' + r.n + ' in ' + lv : ''; })() : ''));
  }
  root.append(readout);

  var series = [{ vals: line, color: theme().accent }];
  if (showAvg && e.k !== 'level') series.push({ vals: Y.map(function (y) { return metricVal(agg({ k: 'level', id: lv }, y), m); }), color: theme().accent2, dash: true, w: 2 });
  var band = null;
  if (showBand) band = { lo: Y.map(function (y) { return agg(e, y).min; }), hi: Y.map(function (y) { return agg(e, y).max; }) };
  if (m === 'total') band = null;
  var chart = lineChart({ years: Y, series: series, band: band, partial: D.meta.partial, onScrub: setReadout, aria: entName(e) + ' attendance by season' });
  setReadout(null);
  root.append(chart);

  if (e.k === 'team') {
    var segs = [], t = D.teams[e.id];
    Y.forEach(function (y) { var l = t.lg[y] ? D.leagues[t.lg[y]].n : ''; if (segs.length && segs[segs.length - 1].l === l) segs[segs.length - 1].n++; else segs.push({ l: l, n: 1 }); });
    var era = el('div', { class: 'era' });
    segs.forEach(function (s2) { era.append(el('span', { style: 'flex:' + s2.n, title: s2.l }, s2.l.replace(/ League$/, ''))); });
    root.append(era);
  }
  root.append(el('div', { class: 'cap' }, Y.length + ' seasons (' + Y[0] + '–' + Y[Y.length - 1] + ')' + (Y.some(function (y) { return D.meta.partial[y]; }) ? '  ·  * season in progress' : '')));

  var o2 = el('div', { class: 'opts' });
  if (m !== 'total') o2.append(chk('Min–max', showBand, function (v) { store.set('band', v ? '1' : '0'); render(true); }));
  if (e.k !== 'level') o2.append(chk('Level average', showAvg, function (v) { store.set('lvavg', v ? '1' : '0'); render(true); }));
  o2.append(el('button', { class: 'btn', type: 'button', onclick: function () { saveImage(chart.svg, entName(e) + ' · attendance', (m === 'total' ? 'Season total' : 'Average per game') + ', ' + Y[0] + '–' + Y[Y.length - 1], 'milb-' + slugify(entName(e))); } }, 'Save image'));
  root.append(o2);
  if (band) root.append(el('p', { class: 'note' }, 'The shaded band runs from the lowest to the highest single-game crowd in each season. A longer band means bigger swings between games. Very tall bands are cut off at the top; tap a season to see the exact biggest crowd.'));

  root.append(detailSections(e, Y, lv, all));
  return root;
}
function chk(label, on, fn) {
  var i = el('input', { type: 'checkbox', onchange: function () { fn(i.checked); } }); i.checked = on;
  return el('label', { class: 'chk' + (on ? ' on' : '') }, i, label);
}

function detailSections(e, Y, lv, all) {
  var box = el('div');
  // KPIs
  box.append(el('h3', {}, 'Season by season'));
  var tb = el('table'); tb.innerHTML = '<thead><tr><th>Season</th><th>Games</th><th>Avg</th><th>vs prev</th>' + (e.k === 'team' ? '<th>Rank</th>' : '') + '</tr></thead>';
  var body = el('tbody'); tb.append(body);
  Y.slice().reverse().forEach(function (y, k, arr) {
    var a = agg(e, y), prevY = Y[Y.indexOf(y) - 1], d = prevY ? delta(avg(a), avg(agg(e, prevY))) : { txt: '', cls: 'flat' };
    var r = e.k === 'team' ? rankIn(e.id, y) : null;
    body.append(el('tr', {}, el('td', {}, y + (D.meta.partial[y] ? '*' : '')), el('td', {}, fmt(a.g)), el('td', {}, fmt(avg(a))), el('td', { class: d.cls }, d.txt || '–'), e.k === 'team' ? el('td', {}, r ? '#' + r.r : '–') : null));
  });
  box.append(tb);

  box.append(el('h3', {}, 'At a glance'));
  var k = el('div', { class: 'kpis' });
  k.append(kpi(pct(all.sch ? all.pp / all.sch : null), 'Postponed (share of scheduled home games)'));
  k.append(kpi(pct(all.w + all.l ? all.w / (all.w + all.l) : null), 'Home win %'));
  var cap = e.k === 'team' ? D.teams[e.id].cap : null;
  k.append(kpi(cap && all.g ? pct(all.t / all.g / cap, 0) : '–', cap ? 'Average crowd as share of capacity (' + fmt(cap) + ')' : 'Capacity filled (needs capacity data)'));
  k.append(kpi(all.max != null ? fmt(all.max) : '–', 'Biggest crowd · smallest ' + fmt(all.min)));
  box.append(k);

  var refA = e.k === 'level' ? null : combine({ k: 'level', id: lv }, Y);
  box.append(el('h3', {}, 'Average by day of week'));
  box.append(dayBars(all, refA));
  box.append(el('p', { class: 'note' }, 'Best day: ' + (bestDay(all) || '–') + (refA ? '. Orange marks show the level average.' : '.')));
  box.append(el('h3', {}, 'Average by month'));
  box.append(monthBars(all, refA));
  box.append(el('h3', {}, 'Day vs night'));
  box.append(dnBars(all));

  if (e.k === 'team') {
    var gamesBox = el('div'); box.append(gamesBox);
    fetch('data/games/' + e.id + '.json').then(function (r) { return r.json(); }).then(function (rows) {
      var ys = Y.map(String);
      rows = rows.filter(function (r) { return ys.indexOf(r[0].slice(0, 4)) >= 0; });
      var top = rows.slice().sort(function (a, b) { return b[1] - a[1]; }).slice(0, 10);
      gamesBox.append(el('h3', {}, 'Biggest crowds'));
      gamesBox.append(gameTable(top));
      var det = el('details', {}, el('summary', {}, 'All ' + rows.length + ' games (newest first)'));
      det.addEventListener('toggle', function () { if (det.open && !det.dataset.done) { det.dataset.done = 1; det.append(gameTable(rows.slice().reverse())); } });
      gamesBox.append(det);
      gamesBox.append(el('p', { class: 'note' }, 'Tap ↗ to open that game on MLB’s site and check the number.'));
    }).catch(function () { gamesBox.append(el('p', { class: 'note' }, 'Game list not available.')); });
  }
  return box;
}
function gameTable(rows) {
  var t = el('table', { class: 'games' });
  t.innerHTML = '<thead><tr><th>Date</th><th>Opponent</th><th>Crowd</th><th>Score</th><th>Link</th></tr></thead>';
  var b = el('tbody');
  rows.forEach(function (r) {
    b.append(el('tr', {}, el('td', {}, fmtDate(r[0])), el('td', {}, r[2] || '–'), el('td', {}, fmt(r[1])), el('td', {}, r[3] != null ? r[3] + '–' + r[4] : '–'),
      el('td', {}, r[6] ? el('a', { href: GAME_LINK_BASE + r[6] + GAME_LINK_END, target: '_blank', rel: 'noopener', 'aria-label': 'Open game page' }, '↗') : '–')));
  });
  t.append(b); return t;
}

function homeGrid(lv, per, Y) {
  var m = settings.metric, sort = store.get('gsort', 'avg');
  var box = el('div');
  var ids = levelTeams(lv).map(function (id) {
    var e = { k: 'team', id: id }, vals = Y.map(function (y) { return tl(D.teams[id], y) === lv ? metricVal(agg(e, y), m) : null; });
    var ok = vals.filter(function (v) { return v != null; });
    return { id: id, vals: vals, last: ok.length ? ok[ok.length - 1] : null, first: ok.length ? ok[0] : null };
  }).filter(function (x) { return x.last != null; });
  ids.sort(function (a, b) { return sort === 'growth' ? (b.last / b.first) - (a.last / a.first) : b.last - a.last; });
  box.append(el('div', { class: 'row' }, el('div', { class: 'k' }, 'Sort'), seg([{ v: 'avg', t: 'Highest crowds' }, { v: 'growth', t: 'Biggest change' }], sort, function (v) { store.set('gsort', v); render(true); }, 'Sort')));
  box.append(el('p', { class: 'note' }, 'Each card: ' + (m === 'total' ? 'season total' : 'average per game') + ' in ' + Y[Y.length - 1] + ', change since ' + Y[0] + '. Tap a team for the full page.'));
  var g = el('div', { class: 'grid' });
  ids.forEach(function (x) {
    var d = delta(x.last, x.first);
    var c = el('a', { class: 'card', href: '#/?lv=' + encodeURIComponent(lv) + '&e=' + encodeURIComponent('team:' + x.id) + (per === '3' ? '&p=3' : '') },
      el('div', { class: 'nm' }, D.teams[x.id].n),
      el('div', { class: 'vv' }, el('b', {}, fmt(x.last)), el('span', { class: d.cls }, d.txt || '–')));
    c.append(fromHTML(spark(x.vals, theme().accent)));
    g.append(c);
  });
  box.append(g);
  return box;
}

// ---------- PAGE: Compare ----------
var picker = { open: false, kind: 'team', text: '' };
function pageCompare(q) {
  var root = el('div');
  var list = (q.e || 'level:AAA,level:AA,level:High-A,level:Single-A').split(',').filter(Boolean).map(parseEnt)
    .filter(function (e) { return (e.k === 'level' && D.meta.levels.indexOf(e.id) >= 0) || (e.k === 'team' && D.teams[e.id]) || (e.k === 'league' && D.leagues[e.id]); }).slice(0, 4);
  var mode = ['avg', 'idx', 'total'].indexOf(q.m) >= 0 ? q.m : 'avg';
  var Y = D.meta.seasons;
  root.append(el('h1', {}, 'Compare'));
  root.append(el('p', { class: 'note' }, 'Pick up to 4: any team, league or level. Mix them freely.'));
  var chips = el('div', { class: 'chips' });
  list.forEach(function (e, i) {
    chips.append(el('span', { class: 'chip' }, el('i', { style: 'background:' + PALETTE[i] }), entName(e), el('button', { type: 'button', 'aria-label': 'Remove ' + entName(e), onclick: function () { setQ({ e: list.filter(function (x, j) { return j !== i; }).map(entKey).join(',') || '_' }); } }, '✕')));
  });
  if (list.length < 4) chips.append(el('button', { class: 'btn', type: 'button', onclick: function () { picker.open = !picker.open; render(true); } }, picker.open ? 'Close' : '+ Add'));
  root.append(chips);
  if (picker.open && list.length < 4) root.append(pickerBox(list));
  root.append(row('Show', seg([{ v: 'avg', t: 'Per game' }, { v: 'idx', t: 'Index' }, { v: 'total', t: 'Total' }], mode, function (v) { setQ({ m: v }); }, 'Number shown')));

  if (!list.length) { root.append(el('p', { class: 'note' }, 'Add something to compare.')); return root; }
  var series = list.map(function (e, i) {
    var raw = Y.map(function (y) { return metricVal(agg(e, y), mode === 'total' ? 'total' : 'avg'); });
    if (mode === 'idx') { var base = raw.find(function (v) { return v != null; }); raw = raw.map(function (v) { return v == null ? null : v / base * 100; }); }
    return { name: entName(e), vals: raw, color: PALETTE[i] };
  });
  var readout = el('div', { class: 'readout', 'aria-live': 'polite' });
  function setRO(i) {
    var j = i == null ? Y.length - 1 : i; readout.innerHTML = '';
    readout.append(el('div', { class: 'sub' }, Y[j] + (D.meta.partial[Y[j]] ? '* (in progress)' : '') + (mode === 'idx' ? ' · index' : mode === 'total' ? ' · total' : ' · per game')));
    series.forEach(function (s) {
      var d = j > 0 ? delta(s.vals[j], s.vals[j - 1]) : { txt: '', cls: 'flat' };
      readout.append(el('div', {}, el('span', { style: 'display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:6px;background:' + s.color }), el('b', {}, fmt(s.vals[j])), ' ', el('span', { class: 'sub' }, s.name + ' '), el('span', { class: d.cls }, d.txt)));
    });
  }
  readout.style.minHeight = (30 + series.length * 24) + 'px';
  root.append(readout); setRO(null);
  var chart = lineChart({ years: Y, series: series, partial: D.meta.partial, zero: mode !== 'idx', yFmt: mode === 'idx' ? function (v) { return Math.round(v); } : null, onScrub: setRO, h: 260, aria: 'Comparison chart' });
  root.append(chart);
  root.append(el('div', { class: 'opts' }, el('button', { class: 'btn', type: 'button', onclick: function () { saveImage(chart.svg, 'Attendance comparison', list.map(entName).join(' vs '), 'milb-compare'); } }, 'Save image')));

  root.append(el('h3', {}, 'Numbers'));
  var tb = el('table'); tb.innerHTML = '<thead><tr><th></th>' + Y.map(function (y) { return '<th>' + y + (D.meta.partial[y] ? '*' : '') + '</th>'; }).join('') + '<th>Change</th></tr></thead>';
  var b = el('tbody');
  series.forEach(function (s) {
    var ok = s.vals.filter(function (v) { return v != null; }), d = delta(ok[ok.length - 1], ok[0]);
    b.append(el('tr', {}, el('td', {}, el('i', { style: 'display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:5px;background:' + s.color }), s.name), s.vals.map(function (v) { return el('td', {}, fmt(v)); }), el('td', { class: d.cls }, d.txt || '–')));
  });
  tb.append(b); root.append(el('div', { style: 'overflow-x:auto' }, tb));
  return root;
}
function pickerBox(list) {
  var box = el('div', { class: 'panel' });
  box.append(seg([{ v: 'team', t: 'Team' }, { v: 'league', t: 'League' }, { v: 'level', t: 'Level' }], picker.kind, function (v) { picker.kind = v; picker.text = ''; render(true); }, 'Kind'));
  var have = list.map(entKey);
  var items = [];
  if (picker.kind === 'level') items = D.meta.levels.map(function (l) { return { v: 'level:' + l, t: 'All ' + l, s: '' }; });
  if (picker.kind === 'league') items = Object.keys(D.leagues).map(function (id) { return { v: 'league:' + id, t: D.leagues[id].n, s: D.leagues[id].lv }; });
  if (picker.kind === 'team') items = Object.keys(D.teams).map(function (id) { return { v: 'team:' + id, t: D.teams[id].n, s: D.teams[id].lv }; });
  items.sort(function (a, b) { return a.t.localeCompare(b.t); });
  if (picker.kind === 'team') {
    var inp = el('input', { type: 'search', placeholder: 'Search teams', 'aria-label': 'Search teams', style: 'width:100%;margin-top:8px', value: picker.text, oninput: function () { picker.text = inp.value; fill(); } });
    box.append(inp);
  }
  var lst = el('div', { class: 'list' }); box.append(lst);
  function fill() {
    lst.innerHTML = '';
    items.filter(function (i) { return have.indexOf(i.v) < 0 && (!picker.text || i.t.toLowerCase().indexOf(picker.text.toLowerCase()) >= 0); }).slice(0, 60).forEach(function (i) {
      lst.append(el('button', { type: 'button', onclick: function () { picker.open = list.length + 1 < 4; setQ({ e: have.concat([i.v]).join(',') }); } }, i.t, el('small', {}, i.s)));
    });
  }
  fill(); return box;
}

// ---------- PAGE: Wins ----------
function pageWins(q) {
  var lv = q.lv && D.meta.levels.indexOf(q.lv) >= 0 ? q.lv : 'AAA';
  var Y = D.meta.seasons, yr = +q.y && Y.indexOf(+q.y) >= 0 ? +q.y : Y[Y.length - 1];
  var root = el('div');
  root.append(el('h1', {}, 'Attendance vs wins'));
  var panel = el('div', { class: 'panel' });
  panel.append(row('Level', seg(D.meta.levels.map(function (l) { return { v: l, t: l }; }), lv, function (v) { setQ({ lv: v, h: '' }); }, 'Level')));
  var yi = Y.indexOf(yr);
  panel.append(row('Season', [el('button', { class: 'btn', type: 'button', 'aria-label': 'Previous season', onclick: function () { setQ({ y: Y[(yi - 1 + Y.length) % Y.length] }); } }, '‹'),
    el('div', { class: 'btn', style: 'flex:1;display:grid;place-items:center;font-weight:700' }, yr + (D.meta.partial[yr] ? '*' : '')),
    el('button', { class: 'btn', type: 'button', 'aria-label': 'Next season', onclick: function () { setQ({ y: Y[(yi + 1) % Y.length] }); } }, '›')]));
  var pts = levelTeams(lv, yr).map(function (id) {
    var a = agg({ k: 'team', id: id }, yr);
    return a.g && a.w + a.l ? { id: id, x: a.w / (a.w + a.l), y: a.t / a.g, w: a.w, l: a.l } : null;
  }).filter(Boolean);
  var hopts = [{ v: '', t: 'None', g: '' }].concat(pts.map(function (p) { return { v: p.id, t: D.teams[p.id].n, g: 'Teams' }; }).sort(function (a, b) { return a.t.localeCompare(b.t); }));
  panel.append(row('Mark', selectEl(hopts, q.h || '', function (v) { setQ({ h: v }); }, 'Mark a team')));
  root.append(panel);
  if (pts.length < 3) { root.append(el('p', { class: 'note' }, 'Not enough data for this season.')); return root; }

  var th = theme(), W = 360, H = 310, L = 44, R = 12, T = 12, B = 40;
  var xs = pts.map(function (p) { return p.x; }), ysv = pts.map(function (p) { return p.y; });
  var x0 = Math.floor((Math.min.apply(null, xs) - 0.02) * 20) / 20, x1 = Math.ceil((Math.max.apply(null, xs) + 0.02) * 20) / 20;
  var step = niceStep(Math.max.apply(null, ysv) * 1.08 / 4), ymax = Math.ceil(Math.max.apply(null, ysv) * 1.08 / step) * step;
  function X(v) { return L + (v - x0) / (x1 - x0) * (W - L - R); }
  function Yp(v) { return T + (1 - v / ymax) * (H - T - B); }
  var mx = xs.reduce(function (a, b) { return a + b; }, 0) / xs.length, my = ysv.reduce(function (a, b) { return a + b; }, 0) / ysv.length;
  var sxy = 0, sxx = 0, syy = 0; pts.forEach(function (p) { sxy += (p.x - mx) * (p.y - my); sxx += (p.x - mx) * (p.x - mx); syy += (p.y - my) * (p.y - my); });
  var r = sxy / Math.sqrt(sxx * syy);
  var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg" font-family="system-ui,-apple-system,Segoe UI,Roboto,sans-serif" role="img" aria-label="Scatter of home win percentage against average attendance"><rect width="' + W + '" height="' + H + '" fill="' + th.bg + '"/>';
  for (var v = 0; v <= ymax + 1e-6; v += step) s += '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + Yp(v) + '" y2="' + Yp(v) + '" stroke="' + th.line + '"/><text x="' + (L - 6) + '" y="' + (Yp(v) + 3.5) + '" text-anchor="end" font-size="10.5" fill="' + th.muted + '">' + fmtK(v) + '</text>';
  for (var xv = x0; xv <= x1 + 1e-6; xv += 0.05) s += '<text x="' + X(xv) + '" y="' + (H - 22) + '" text-anchor="middle" font-size="10.5" fill="' + th.muted + '">' + Math.round(xv * 100) + '%</text>';
  s += '<text x="' + ((L + W - R) / 2) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="11" fill="' + th.muted + '">Home win %</text>';
  s += '<line x1="' + X(mx) + '" x2="' + X(mx) + '" y1="' + T + '" y2="' + (H - B) + '" stroke="' + th.muted + '" stroke-dasharray="4 4"/><line x1="' + L + '" x2="' + (W - R) + '" y1="' + Yp(my) + '" y2="' + Yp(my) + '" stroke="' + th.muted + '" stroke-dasharray="4 4"/>';
  s += '<text x="' + (W - R - 4) + '" y="' + (T + 12) + '" text-anchor="end" font-size="10.5" fill="' + th.muted + '">winning · big crowds</text><text x="' + (L + 4) + '" y="' + (T + 12) + '" font-size="10.5" fill="' + th.muted + '">losing · big crowds</text>';
  s += '<text x="' + (W - R - 4) + '" y="' + (H - B - 6) + '" text-anchor="end" font-size="10.5" fill="' + th.muted + '">winning · smaller crowds</text><text x="' + (L + 4) + '" y="' + (H - B - 6) + '" font-size="10.5" fill="' + th.muted + '">losing · smaller crowds</text>';
  pts.forEach(function (p) { s += '<circle cx="' + X(p.x) + '" cy="' + Yp(p.y) + '" r="5" fill="' + th.accent + '" fill-opacity=".72" stroke="' + th.bg + '" stroke-width="1"/>'; });
  if (q.h) { var hp = pts.find(function (p) { return p.id === q.h; }); if (hp) s += '<circle cx="' + X(hp.x) + '" cy="' + Yp(hp.y) + '" r="8" fill="none" stroke="' + th.accent2 + '" stroke-width="3"/>'; }
  s += '<g class="dots"></g><rect class="hit" x="' + L + '" y="' + T + '" width="' + (W - L - R) + '" height="' + (H - T - B) + '" fill="transparent"/></svg>';
  var chart = el('div', { class: 'chart' }); chart.innerHTML = s;
  var svg = chart.firstChild, readout = el('div', { class: 'readout', 'aria-live': 'polite' });
  function ro(p) {
    readout.innerHTML = '';
    if (!p) { readout.append(el('div', { class: 'sub' }, 'Tap a dot. Dashed lines are the ' + lv + ' averages.'), el('div', { class: 'sub' }, 'Correlation of win % with crowds: r = ' + r.toFixed(2) + ' (' + pts.length + ' teams)')); return; }
    readout.append(el('div', { class: 'big', style: 'font-size:20px' }, D.teams[p.id].n), el('div', { class: 'sub' }, fmt(p.y) + ' per game · home ' + p.w + '–' + p.l + ' (' + pct(p.x, 0) + ')'));
  }
  var hp0 = q.h ? pts.find(function (p) { return p.id === q.h; }) : null; ro(hp0);
  var hit = $('.hit', svg), dots = $('.dots', svg);
  function pick(e) {
    var rc = svg.getBoundingClientRect(), px = (e.clientX - rc.left) / rc.width * W, py = (e.clientY - rc.top) / rc.height * H, best = null, bd = 28;
    pts.forEach(function (p) { var d = Math.hypot(X(p.x) - px, Yp(p.y) - py); if (d < bd) { bd = d; best = p; } });
    if (best) { dots.innerHTML = '<circle cx="' + X(best.x) + '" cy="' + Yp(best.y) + '" r="8" fill="none" stroke="' + th.text + '" stroke-width="2.5"/>'; ro(best); }
  }
  hit.addEventListener('pointerdown', pick); hit.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse') pick(e); });
  root.append(readout); root.append(chart);
  root.append(el('div', { class: 'opts' }, el('button', { class: 'btn', type: 'button', onclick: function () { saveImage(svg, 'Attendance vs home wins · ' + lv, yr + ' season, one dot per team', 'milb-wins-' + lv + '-' + yr); } }, 'Save image')));
  root.append(el('p', { class: 'note' }, 'Home win % uses home games only. Correlation does not show cause: winning may draw crowds, and big crowds may help a team win.'));
  return root;
}

// ---------- PAGE: Breakdown ----------
function pageBreakdown(q) {
  var root = el('div'), Y = D.meta.seasons;
  var all = [];
  D.meta.levels.forEach(function (l) { optionsFor(l).forEach(function (o) { all.push({ v: o.v, t: (o.g === 'Level' ? '' : l + ' · ') + o.t, g: o.g === 'Level' ? 'Levels' : o.g === 'Leagues' ? 'Leagues' : 'Teams' }); }); });
  var gOrder = { Levels: 0, Leagues: 1, Teams: 2 }; all.sort(function (a, b) { return gOrder[a.g] - gOrder[b.g]; });
  var cur = q.e && all.some(function (o) { return o.v === q.e; }) ? q.e : 'level:AAA', e = parseEnt(cur);
  var sel = q.y && Y.indexOf(+q.y) >= 0 ? [+q.y] : Y, mode = q.m === 'idx' ? 'idx' : 'avg';
  root.append(el('h1', {}, 'Day of week & month'));
  var panel = el('div', { class: 'panel' });
  panel.append(row('Show', selectEl(all, cur, function (v) { setQ({ e: v }); }, 'Level, league or team')));
  panel.append(row('Season', selectEl([{ v: '', t: 'All seasons' }].concat(Y.map(function (y) { return { v: String(y), t: String(y) }; })), q.y || '', function (v) { setQ({ y: v }); }, 'Season')));
  panel.append(row('Number', seg([{ v: 'avg', t: 'Average' }, { v: 'idx', t: 'Index (average = 100)' }], mode, function (v) { setQ({ m: v === 'avg' ? '' : v }); }, 'Number')));
  root.append(panel);
  var a = combine(e, sel), base = a.g ? a.t / a.g : 1;
  function conv(av) { return av == null ? null : mode === 'idx' ? av / base * 100 : av; }
  function av(p) { return p[1] ? conv(p[0] / p[1]) : null; }
  var f = mode === 'idx' ? function (v) { return Math.round(v); } : fmtK;
  root.append(el('div', { class: 'titlebar' }, el('span', { class: 'tag' }, entLevel(e)), el('h2', {}, entName(e))));
  root.append(el('p', { class: 'note' }, (sel.length === 1 ? sel[0] : Y[0] + '–' + Y[Y.length - 1]) + ' · ' + fmt(a.g) + ' games' + (mode === 'idx' ? ' · 100 = this group’s overall average' : '')));
  root.append(el('h3', {}, 'By day of week'));
  var dchart = barChart({ labels: DOW, vals: a.dow.map(av), fmt: f, aria: 'By day of week' }); root.append(dchart);
  var idxM = []; a.mo.forEach(function (p, i) { if (p[1]) idxM.push(i); });
  root.append(el('h3', {}, 'By month'));
  var mchart = barChart({ labels: idxM.map(function (i) { return MON[i]; }), vals: idxM.map(function (i) { return av(a.mo[i]); }), fmt: f, aria: 'By month' }); root.append(mchart);
  root.append(el('h3', {}, 'Day vs night'));
  root.append(barChart({ labels: ['Day games', 'Night games'], vals: a.dn.map(av), fmt: f, h: 130, aria: 'Day versus night' }));
  root.append(el('div', { class: 'opts' }, el('button', { class: 'btn', type: 'button', onclick: function () { saveImage(dchart.firstChild, entName(e) + ' · by day of week', (mode === 'idx' ? 'Index, average = 100' : 'Average per game') + ', ' + (sel.length === 1 ? sel[0] : 'all seasons'), 'milb-dow-' + slugify(entName(e))); } }, 'Save day-of-week image')));
  return root;
}

// ---------- PAGE: Map (placeholder) / About ----------
function pageMap() {
  var r = el('div');
  r.append(el('h1', {}, 'Ballpark neighborhood map'));
  r.append(el('div', { class: 'soon' },
    el('p', {}, 'Coming next: pick a ballpark and a radius (5, 10, 25 or 50 km) and see how many people live within it, using US Census 2020 data, next to the team’s average crowd.'),
    el('p', { class: 'note' }, 'This needs each ballpark’s coordinates and a Census population file. Canadian parks will use a different official source.')));
  return r;
}
function pageAbout() {
  var r = el('div');
  r.append(el('h1', {}, 'Data notes'));
  var items = [
    ['Source', 'Game attendance, scores and start times come from the MLB Stats API for regular-season games, 2022 onward. Every game in a team’s list links to its MLB page so you can check it.'],
    ['Average per game', 'Season total attendance divided by home games that have an attendance number. Postponed games are not counted in the average.'],
    ['Min–max band', 'The lowest and highest single-game crowd in the same season. A longer band means bigger swings between games.'],
    ['Level and league averages', 'All games of the teams in that group added together, divided by their games. Teams are grouped by the league they played in that season.'],
    ['Index', 'The first season shown (or, for day of week and month, the group’s own overall average) is set to 100.'],
    ['Doubleheaders', 'Teams usually report one crowd for the whole day, on game 2. Game 1 has no number and is left out, so each day is counted once.'],
    ['Seasons marked *', 'The last game in the data is before September 1, so the season is still in progress.'],
    ['Postponed %', 'Postponed home games divided by home games scheduled (played plus postponed).'],
    ['Home win %', 'Home wins divided by home wins plus home losses. It is not the team’s full record.'],
    ['Caveat', 'Reported attendance is the team’s announced figure. Teams may count tickets distributed rather than people in the park.']
  ];
  items.forEach(function (it) { r.append(el('h3', {}, it[0]), el('p', {}, it[1])); });
  r.append(el('p', { class: 'note' }, 'Data updated: ' + D.meta.generated + (D.meta.sample ? ' (sample data)' : '')));
  return r;
}

// ---------- boot ----------
document.getElementById('menuBtn').addEventListener('click', openMenu);
document.getElementById('closeBtn').addEventListener('click', closeMenu);
document.getElementById('scrim').addEventListener('click', closeMenu);
document.addEventListener('keydown', function (e) { if (e.key === 'Escape') closeMenu(); });
window.addEventListener('hashchange', function () { render(false); });
applyTheme(); buildSettings();
fetch('data/data.json').then(function (r) { return r.json(); }).then(function (d) {
  D = d;
  if (D.meta.sample) { var b = $('#banner'); b.hidden = false; b.textContent = 'Sample data (not real). Real data is swapped in before publishing.'; }
  render(false);
}).catch(function (err) {
  app.innerHTML = '<p>Could not load data. If you opened the file directly, run a local server (python3 -m http.server) and open http://localhost:8000.</p>';
  console.error(err);
});
})();
