/* Rebuilds shared/data/osm.js from OpenStreetMap: node tools/build-data.cjs
   Only add stations that are missing, and keep everything else: node tools/build-data.cjs stations
   Only add places outside Mumbai city that are missing: node tools/build-data.cjs outer */
const fs = require('fs'), path = require('path');
const net = require('../shared/data/network.js');
const HOSTS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
async function overpass(label, body) {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(HOSTS[i % 2], { method: 'POST', headers: { 'User-Agent': 'station-data-script/1.0', 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent('[out:json][timeout:170];' + body) }).catch(e => ({ ok: false, status: e.message }));
    if (r.ok) { const j = await r.json(); if (j.elements.length) { console.log(label, j.elements.length); return j.elements; } }
    console.log(label, 'retry', r.status); await new Promise(s => setTimeout(s, 8000));
  }
  throw new Error('Overpass failed for ' + label);
}
const S = '(18.70,72.65,20.05,73.60)', R = '(18.88,72.75,19.50,73.20)', BOX = '(18.89,72.77,19.28,72.99)', OUTER = ['(18.96,72.935,19.27,73.15)', '(19.27,72.72,19.49,72.9)', '(19.13,73.05,19.27,73.26)']; // Thane and Navi Mumbai, Mira Road to Virar, Dombivli to Badlapur
// Stations OSM lists under names or types the query misses. Approximate positions.
const MANUAL = { rail: { 'Wadala Road': [19.0163, 72.8590], 'Kopar Khairane': [19.1030, 73.0115], 'Gavan': [18.9340, 73.0140] }, metro: {} };
const en = t => (t['name:en'] || t.name || '').trim();
const pos = e => e.lat != null ? [e.lat, e.lon] : e.center ? [e.center.lat, e.center.lon] : [(e.bounds.minlat + e.bounds.maxlat) / 2, (e.bounds.minlon + e.bounds.maxlon) / 2];
const r5 = n => Math.round(n * 1e5) / 1e5;
const tidy = s => s.replace(/ L1$| \[Line \d\]$| Metro$/, '').replace('Chhatrapati Shivaji Maharaj International Airport -', 'Airport').replace('Mumbai CSMT', 'CSMT').replace('Chhatrapati Shivaji Maharaj Terminus', 'CSMT').replace(/ Junction$/, '').replace('Santa Cruz', 'Santacruz');

(async () => {
  const st = await overpass('stations', `(nwr[railway~"^(station|halt)$"]${S};nwr[station=subway]${S};);out center tags;`);
  const stations = {}, missing = [];
  for (const mode of ['rail', 'metro']) {
    const pool = {};
    for (const e of st) {
      const sub = e.tags.station === 'subway' || e.tags.subway === 'yes';
      if (e.tags.station === 'monorail' || sub !== (mode === 'metro')) continue;
      (pool[en(e.tags).replace(/^Jogeshwari \(.* Line\)$/, 'Jogeshwari')] ||= []).push(pos(e));
    }
    for (const l of net.LINES.filter(l => l.mode === mode)) for (const s of l.stops) {
      const p = pool[s] || (MANUAL[mode][s] && [MANUAL[mode][s]]);
      if (!p) { missing.push(mode + ':' + s); continue; }
      stations[mode + ':' + s] = [tidy(s), r5(p.reduce((a, b) => a + b[0], 0) / p.length), r5(p.reduce((a, b) => a + b[1], 0) / p.length)];
    }
  }
  if (missing.length) throw new Error('Missing stations: ' + [...new Set(missing)].join(', '));

  if (process.argv[2] === 'stations') {
    const file = path.join(__dirname, '../shared/data/osm.js'), old = require(file), text = fs.readFileSync(file, 'utf8');
    const next = { ...stations, ...old.stations }, from = JSON.stringify(old.stations);
    if (text.split(from).length !== 2) throw new Error('Could not find the station list');
    fs.writeFileSync(file, text.replace(from, () => JSON.stringify(next)));
    return console.log('stations', Object.keys(old.stations).length, '->', Object.keys(next).length);
  }

  const add = process.argv[2] === 'outer', file = path.join(__dirname, '../shared/data/osm.js'), old = add ? require(file) : null;
  const vs = [], ps = [];
  for (const C of add ? OUTER : [BOX, ...OUTER]) {
    vs.push(...(await overpass('venues', `(nwr[name][amenity~"^(cafe|restaurant|cinema|library|food_court|coworking_space)$"]${C};nwr[name][shop=mall]${C};nwr[name][leisure~"^(park|garden|bowling_alley|amusement_arcade)$"]${C};nwr[name][natural=beach]${C};nwr[name][tourism~"^(attraction|museum|gallery|viewpoint)$"]${C};nwr[name][office=coworking]${C};);out body bb;`)).filter(e => e.lat != null || e.bounds));
    ps.push(...await overpass('colleges', `(nwr[amenity~"^(college|university)$"][name]${C};);out center tags;`));
  }
  const venues = add ? [...old.venues] : [], seen = new Set(venues.map(v => v[1] + v[0].toLowerCase() + v[2].toFixed(2) + v[3].toFixed(2)));
  for (const e of vs) {
    const t = e.tags, [lat, lon] = pos(e), name = en(t);
    const cat = ['cafe','restaurant','cinema','library','food_court'].includes(t.amenity) ? t.amenity : t.amenity === 'coworking_space' || t.office === 'coworking' ? 'coworking' : t.shop === 'mall' ? 'mall' : /bowling|arcade/.test(t.leisure) ? 'gaming' : t.natural === 'beach' ? 'beach' : /park|garden/.test(t.leisure) ? 'park' : 'sight';
    if (/private|no/.test(t.access || '') || name.length < 3 || /^(shopping malls|unreserved ticket window)$/i.test(name)) continue;
    const b = e.bounds, size = b ? Math.hypot((b.maxlat - b.minlat) * 111, (b.maxlon - b.minlon) * 105) : 0;
    if (cat === 'park' && size < 0.15) continue;                               // skip tiny society gardens
    if (cat === 'library' && lat > 19.125 && lat < 19.137 && lon > 72.908 && lon < 72.922) continue; // IIT campus, not public
    const key = cat + name.toLowerCase() + lat.toFixed(2) + lon.toFixed(2);
    if (seen.has(key)) continue; seen.add(key);
    const addr = [t['addr:housename'], t['addr:street'], t['addr:suburb']].filter(Boolean).join(', ');
    const site = t.website || t['contact:website'] || '';
    venues.push([name, cat, r5(lat), r5(lon), t.opening_hours || '', addr, (t.cuisine || '').replace(/_/g, ' ').replace(/;/g, ', '), t.wheelchair || '', /^https?:\/\//.test(site) ? site : '']);
  }
  if (!add) ps.unshift(...await overpass('places', `(node[place~"^(suburb|neighbourhood|quarter|town)$"][name]${R};);out center tags;`));
  const places = add ? [...old.places] : [], pseen = new Set(places.map(p => p[0].toLowerCase()));
  for (const e of ps) { const n = en(e.tags), [a, o] = pos(e), k = n.toLowerCase(); if (!/[a-z]/i.test(n) || pseen.has(k)) continue; pseen.add(k); places.push([n, e.tags.place ? 'Area' : 'College', r5(a), r5(o)]); }
  const out = { built: new Date().toISOString().slice(0, 10), stations: add ? old.stations : stations, venues, places };
  fs.writeFileSync(path.join(__dirname, '../shared/data/osm.js'), '/* Generated by tools/build-data.cjs. Data (c) OpenStreetMap contributors, ODbL. */\n(function(r){const d=' + JSON.stringify(out) + ';\nif(typeof module!=="undefined"&&module.exports)module.exports=d;else r.MH_OSM=d;})(typeof window!=="undefined"?window:globalThis);\n');
  console.log({ stations: Object.keys(stations).length, venues: venues.length, places: places.length });
})().catch(e => { console.error(e.message); process.exit(1); });
