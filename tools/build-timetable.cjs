/* Turns two open GTFS timetables into shared/data/timetable.js.
 *   node tools/build-timetable.cjs <rail folder> <metro folder>
 * rail:  https://github.com/reclaimchennai/India_GTFS  maharashtra/mumbai/suburban-rail.zip (from TracksideTransport), ODbL 1.0
 * metro: https://github.com/reclaimchennai/India_GTFS  maharashtra/mumbai/metro.zip, ODbL 1.0
 * Unzip each into its own folder first. Nothing is downloaded here. */
const fs = require('fs'), path = require('path');
const net = require('../shared/data/network.js'), osm = require('../shared/data/osm.js'), { km } = require('../shared/engine.js');
const [railDir, metroDir] = process.argv.slice(2); if (!railDir || !metroDir) throw new Error('Give the rail folder and the metro folder');

function table(dir, name) {
  const rows = fs.readFileSync(path.join(dir, name + '.txt'), 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean).map(line => {
    const out = []; let s = '', q = false;
    for (let i = 0; i < line.length; i++) { const c = line[i]; if (q) { if (c === '"') { if (line[i + 1] === '"') { s += c; i++; } else q = false; } else s += c; } else if (c === '"') q = true; else if (c === ',') { out.push(s); s = ''; } else s += c; }
    out.push(s); return out;
  });
  const head = rows.shift(); return rows.map(r => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}
const mins = t => { const [h, m, s] = t.split(':').map(Number); return h * 60 + m + s / 60; };
const byId = Object.fromEntries(net.LINES.map(l => [l.id, l])), stopsOf = ids => [...new Set(ids.flatMap(i => byId[i].stops.map(s => byId[i].mode + ':' + s)))];
const RAIL = { WR_WESTERN: 'W', CR_CENTRAL: 'C', CR_HARBOUR: 'H', CR_TRANSHARBOUR: 'T', CR_PORT: 'P' }, METRO = { l1: 'M1', '2a': 'M2A', '2b': 'M2B', red: 'M7', l3: 'M3' };
const OURS = { W: ['WR-S', 'WR-D'], C: ['CR-S', 'CR-KS', 'CR-KJ', 'CR-KP'], H: ['HR-P', 'HR-G'], T: ['TH-V', 'TH-P'], P: ['UR-N', 'UR-B'], M1: ['M1'], M2A: ['M2A'], M2B: ['M2B'], M7: ['M7', 'M9'], M3: ['M3'] };
const SAME = { 'metro:Dahisar (East) [Line 9]': 'metro:Dahisar (East) [Line 7]' }; // one platform pair, listed twice in our data
const stops = [], stopNo = new Map(), patterns = [], patNo = new Map(), runs = [], runNo = new Map(), trips = [], every = [], found = {}, stats = {};
const put = (list, no, v, k = JSON.stringify(v)) => { if (!no.has(k)) { no.set(k, list.length); list.push(v); } return no.get(k); };

function load(dir, groupOf, skip) {
  const at = Object.fromEntries(table(dir, 'stops').map(s => [s.stop_id, s])), cal = Object.fromEntries(table(dir, 'calendar').map(c => [c.service_id, ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'].reduce((m, d, i) => m + (c[d] === '1' ? 1 << i : 0), 0)]));
  const list = new Map(); for (const x of table(dir, 'stop_times')) { if (!list.has(x.trip_id)) list.set(x.trip_id, []); list.get(x.trip_id).push(x); }
  const freq = new Map(); if (fs.existsSync(path.join(dir, 'frequencies.txt'))) for (const f of table(dir, 'frequencies')) freq.set(f.trip_id, [Math.round(mins(f.start_time)), Math.round(mins(f.end_time)), +f.headway_secs / 60]);
  const keyOf = (g, id) => found[g + ' ' + id] ||= (() => {
    const s = { lat: +at[id].stop_lat, lon: +at[id].stop_lon }, best = stopsOf(OURS[g]).map(k => [km(s, { lat: osm.stations[k][1], lon: osm.stations[k][2] }), k]).sort((a, b) => a[0] - b[0])[0];
    if (best[0] > (id === 'GAVN' ? 0.9 : 0.7)) throw new Error(`No station of ours near ${at[id].stop_name} (${g}), closest ${best}`);
    return { key: SAME[best[1]] || best[1], km: best[0], name: at[id].stop_name };
  })();
  for (const t of table(dir, 'trips')) {
    const g = groupOf[t.route_id]; if (!g) { stats['left out ' + t.route_id] = (stats['left out ' + t.route_id] || 0) + 1; continue; }
    if (skip(t)) { stats['dropped ' + g] = (stats['dropped ' + g] || 0) + 1; continue; }
    const st = list.get(t.trip_id).sort((a, b) => a.stop_sequence - b.stop_sequence), f = freq.get(t.trip_id);
    if (!f && g !== 'M1' && g[0] === 'M') continue; // these lines publish a frequency; the few single trains add nothing
    const p = put(patterns, patNo, [g, ...st.map(x => { const { key } = keyOf(g, x.stop_id); return put(stops, stopNo, key, key); })]);
    const first = mins(st[0].departure_time), r = put(runs, runNo, st.map(x => Math.round((mins(x.departure_time) - first) * 10) / 10).join(' ').split(' ').map(Number));
    stats[g] = (stats[g] || 0) + 1;
    if (f) { let e = every.find(e => e[0] === p && e[1] === cal[t.service_id] && e[2] === r); if (!e) every.push(e = [p, cal[t.service_id], r, []]); e[3].push(f); } else trips.push([p, cal[t.service_id], r, Math.round(first)]);
  }
}
/* Left out: air-conditioned locals (our fares are for ordinary second class), and Western entries numbered 98xxx:
 * those are Harbour trains repeated with the wrong stations. Each one is also in the Harbour list, correctly. */
const harbour = new Set(table(railDir, 'trips').filter(t => t.route_id.startsWith('CR_HARBOUR')).map(t => t.trip_short_name));
load(railDir, RAIL, t => t.route_id === 'WR_WESTERN' && t.trip_short_name.startsWith('98') && harbour.has(t.trip_short_name));
load(metroDir, METRO, () => false);
for (const e of every) e[3].sort((a, b) => a[0] - b[0]);

/* Typical minutes between neighbouring stations and between trains, for choosing routes. Weekdays, 11 am to 5 pm. */
const typical = {}, mid = a => a.sort((x, y) => x - y)[a.length >> 1];
for (const l of net.LINES) {
  const key = s => SAME[l.mode + ':' + s] || l.mode + ':' + s, hop = [], rate = [], groups = Object.keys(OURS).filter(g => OURS[g].includes(l.id) || (g === 'W' && l.id === 'WR-F') || (g === 'C' && ['CR-F', 'CR-B'].includes(l.id)));
  for (let i = 1; i < l.stops.length; i++) {
    const a = stopNo.get(key(l.stops[i - 1])), b = stopNo.get(key(l.stops[i])), took = []; let n = 0;
    for (const [p, days, r, start] of trips) { if (!groups.includes(patterns[p][0])) continue; const s = patterns[p].slice(1), x = s.indexOf(a), y = s.indexOf(b); if (x < 0 || y < 0 || Math.abs(x - y) !== 1) continue; took.push(Math.abs(runs[r][y] - runs[r][x])); const t = start + runs[r][x]; if (days & 4 && t >= 660 && t < 1020) n++; }
    for (const [p, , r] of every) { if (!groups.includes(patterns[p][0])) continue; const s = patterns[p].slice(1), x = s.indexOf(a), y = s.indexOf(b); if (x >= 0 && y >= 0 && Math.abs(x - y) === 1) took.push(Math.abs(runs[r][y] - runs[r][x])); }
    hop.push(took.length ? mid(took) : null); if (n) rate.push(n / 12);
  }
  const e = every.filter(e => groups.includes(patterns[e[0]][0]) && e[1] & 4).flatMap(e => e[3]).filter(b => b[0] < 1020 && b[1] > 660);
  if (hop.some(x => x != null)) typical[l.id] = { hop, headway: e.length ? mid(e.map(b => b[2])) : rate.length ? Math.max(3, Math.round(60 / mid(rate))) : l.headway };
}
const holidays = [...new Set(table(railDir, 'calendar_dates').map(x => x.date))].sort();
const info = table(railDir, 'feed_info')[0], out = { rail: info.feed_version, from: info.feed_start_date, until: info.feed_end_date, holidays, stops, patterns, runs: runs.map(r => r.join(' ')), trips: trips.sort((a, b) => a[0] - b[0] || a[3] - b[3]).map(t => t.join(' ')).join(';'), every, typical, same: SAME };
fs.writeFileSync(path.join(__dirname, '../shared/data/timetable.js'), `/* Generated by tools/build-timetable.cjs. Train and metro timetable, ODbL 1.0: TracksideTransport/Mumbai-Suburban-Rail-GTFS and reclaimchennai/India_GTFS (both volunteer-made, unofficial), (c) OpenStreetMap contributors. */\n(function(r){const d=${JSON.stringify(out)};if(typeof module!=='undefined'&&module.exports)module.exports=d;else r.MH_TIMES=d})(typeof window!=='undefined'?window:globalThis);\n`);
console.log(stats, { stops: stops.length, patterns: patterns.length, runs: runs.length, trips: trips.length, KB: Math.round(fs.statSync(path.join(__dirname, '../shared/data/timetable.js')).size / 1024) });
if (process.argv.includes('--check')) {
  for (const [k, v] of Object.entries(found)) if (v.name.toLowerCase().replace(/[^a-z]/g, '').slice(0, 5) !== v.key.split(':')[1].toLowerCase().replace(/[^a-z]/g, '').slice(0, 5)) console.log('  ', k, '|', v.name, '->', v.key, v.km.toFixed(2));
  for (const [k, t] of Object.entries(typical)) console.log(k, 'every', t.headway, 'was', byId[k].headway, '| end to end', Math.round(t.hop.reduce((a, b) => a + (b || 0), 0)), 'missing hops', t.hop.filter(x => x == null).length);
}
