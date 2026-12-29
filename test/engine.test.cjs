const test = require('node:test'), assert = require('node:assert/strict');
const MH = require('../shared/engine.js'), net = require('../shared/data/network.js'), osm = require('../shared/data/osm.js');
const E = MH.createEngine(net, osm, require('../shared/data/roads.js'), require('../shared/data/timetable.js'));
const at = (key, extra = {}) => { const s = osm.stations[key]; if (!s) throw new Error(key); return { name: s[0], lat: s[1], lon: s[2], ...extra }; };
const when = new Date(2027, 0, 3, 15, 0); // Sunday, off-peak
const demo = ['Borivali', 'Malad', 'Andheri', 'Panvel'].map(s => at('rail:' + s, { maxTime: 120 }));
const run = (g, o = {}) => E.recommend(g, { when, purpose: 'hangout', spend: 300, ...o });
const go = (a, b, extra) => E.journey(E.prepare(at(a, extra), false), at(b));

test('known trips land in a believable range', () => {
  const cases = [['rail:Borivali', 'rail:Churchgate', 40, 65, 15], ['rail:Thane', 'rail:Mumbai CSMT', 40, 65, 15], ['metro:Versova', 'metro:Ghatkopar L1', 18, 30, 30]];
  for (const [a, b, lo, hi, fare] of cases) { const j = go(a, b); assert.ok(j.min >= lo && j.min <= hi, `${a}>${b} ${j.min}`); assert.equal(j.fare, fare); }
});
// Published second-class fares: Western Railway's Churchgate chart, and press reports for Navi Mumbai.
test('train fares match 31 published fares', () => {
  const chart = { Churchgate: { 5: 'Marine Lines,Charni Road,Grant Road,Mumbai Central,Mahalaxmi,Lower Parel,Prabhadevi', 10: 'Dadar,Matunga Road,Mahim,Bandra,Khar Road,Santacruz,Vile Parle,Andheri,Jogeshwari,Ram Mandir,Goregaon,Malad', 15: 'Kandivali,Borivali,Dahisar,Mira Road,Bhayandar,Naigaon,Vasai Road', 20: 'Nalla Sopara,Virar' }, 'Mumbai CSMT': { 15: 'Vashi', 20: 'Panvel' }, Panvel: { 15: 'Vashi' } };
  const key = n => Object.keys(osm.stations).find(k => k.startsWith('rail:') && (k === 'rail:' + n || osm.stations[k][0] === n)), only = { modes: { hire: false, metro: false } }; let count = 0;
  for (const [a, list] of Object.entries(chart)) for (const [fare, names] of Object.entries(list)) for (const b of names.split(',')) { assert.ok(key(a) && key(b), b); assert.equal(go(key(a), key(b), only).fare, +fare, `${a} to ${b}`); assert.equal(go(key(b), key(a), only).fare, +fare, `${b} to ${a}`); count++; }
  assert.equal(count, 31);
});
test('short trips in Thane and Navi Mumbai are close to the real road distance', () => {
  const s = n => { const x = osm.stations['rail:' + n]; return { lat: x[1], lon: x[2] }; }, area = id => net.AREAS.find(a => a.id === id);
  // Driving distances from OSRM, December 2026.
  for (const [n, id, real] of [['Thane','thane',1.58],['Vashi','vashi',3.25],['Seawoods','nerul',4.23],['CBD Belapur','belapur',0],['Kharghar','kharghar',2.53],['Panvel','panvel',1.24]]) assert.ok(Math.abs(E.roadKm(s(n), area(id)) - real) < 0.4, `${n}: ${E.roadKm(s(n), area(id))}`);
});
test('friends who live near each other meet near home', () => {
  for (const [group, max] of [[['Virar', 'Vasai Road'], 25], [['Andheri', 'Vile Parle', 'Santa Cruz'], 25], [['Kalyan Junction', 'Dombivli', 'Thane'], 30], [['Panvel', 'Kharghar', 'Vashi'], 30], [['Malad', 'Malad'], 10], [['Mira Road', 'Dahisar'], 20], [['Kalyan Junction', 'Badlapur'], 45], [['Churchgate', 'Mumbai CSMT'], 25]]) {
    const r = run(group.map(s => at('rail:' + s, { maxTime: 90 })), { weights: MH.MODES.balanced.weights });
    assert.ok(r.feasible >= 3 && r.top[0].m.longest <= max, `${group}: ${r.top[0].area.name} ${r.top[0].m.longest}`);
  }
});
test('two people share the travelling instead of meeting on one doorstep', () => {
  const s = n => at('rail:' + n), area = n => { const a = net.AREAS.find(a => a.name === n); return { lat: a.lat, lon: a.lon }; };
  for (const pair of [[s('Bandra'), s('Sion')], [area('Bandra West'), area('Sion')]]) for (const t of ['2027-01-02T11:00', '2027-01-03T15:00', '2026-12-29T19:00']) {
    const m = E.recommend(pair.map((p, i) => ({ name: 'P' + i, modes: { rail: true, metro: true, hire: true }, maxTime: 90, ...p })), { when: new Date(t), purpose: 'hangout', spend: 300 }).top[0].m;
    assert.ok(m.gap <= 5 && m.longest <= 25, `${t}: ${m.shortest} and ${m.longest}`);
  }
});
test('any two areas: the trip is shared, and nobody is sent further for nothing', () => {
  const A = net.AREAS.filter(a => !a.only), ids = A.map(a => a.id), pairs = []; for (let i = 0; i < A.length; i++) for (let j = 0; j < i; j++) pairs.push([A[i], A[j]]);
  const some = pairs.filter((_, i) => i % 24 === 0); let unfair = 0;
  for (const pair of some) {
    const r = E.recommend(pair.map(a => ({ name: a.name, lat: a.lat, lon: a.lon, maxTime: 120 })), { when, purpose: 'hangout', spend: 300, keep: ids }).top, best = r[0].m, label = pair.map(a => a.name).join(' + ') + ': ' + r[0].area.name;
    for (const { m, journeys } of r.slice(1)) {
      if (m.longest <= best.longest + 3 && m.gap <= best.gap / 2 && m.gap <= best.gap - 10 && m.maxFare <= best.maxFare + 20) { unfair++; break; }
      assert.ok(!(best.longest > m.longest + 3 && m.maxFare <= best.maxFare + 50 && journeys.every((j, i) => j.min <= r[0].journeys[i].min + 1)), label + ' sends everyone further');
    }
  }
  assert.ok(unfair <= some.length * 0.05, `${unfair} of ${some.length} pairs had a fairer place`);
});
test('a far-off area never changes how nearby ones rank, and the three are not next door', () => {
  const small = MH.createEngine({ ...net, AREAS: net.AREAS.filter(a => !['virar', 'badlapur', 'nallasopara', 'kalyan'].includes(a.id)) }, osm, require('../shared/data/roads.js'), require('../shared/data/timetable.js'));
  const g = ['Andheri', 'Sion', 'Ghatkopar'].map(s => at('rail:' + s)), o = { when, purpose: 'hangout', spend: 300 }, a = E.recommend(g, o).top, b = small.recommend(g, o).top;
  assert.deepEqual(a.map(t => t.area.id), b.map(t => t.area.id));
  for (let i = 0; i < 3; i++) for (let j = 0; j < i; j++) assert.ok(MH.km(a[i].area, a[j].area) >= 2.5);
});
test('outer stations can reach the city by train', () => {
  const only = { modes: { rail: true, metro: false, hire: false, car: false, bike: false }, maxTime: 300, maxChanges: 6 };
  for (const s of ['Kasara', 'Khopoli', 'Dahanu Road', 'Uran City', 'Bhivandi Road', 'Badlapur', 'Titwala'])
    assert.ok(go('rail:' + s, 'rail:Dadar', only)?.legs.some(l => l.type === 'ride'), s);
});
test('changing between fast and slow trains does not cost a second ticket', () => {
  const j = go('rail:Malad', 'rail:Marine Lines', { modes: { hire: false, metro: false } });
  assert.equal(j.legs.filter(l => l.type === 'ride' && l.fare > 0).length, 1);
});
test('legs join up and add up', () => {
  for (const r of run(demo).top) for (const j of r.journeys) {
    for (let i = 1; i < j.legs.length; i++) assert.ok(MH.km(j.legs[i - 1].to, j.legs[i].from) < 0.01);
    assert.equal(j.min, Math.round(j.legs.reduce((a, l) => a + l.min + (l.wait || 0), 0)));
    assert.equal(j.fare, Math.round(j.legs.reduce((a, l) => a + (l.fare || 0), 0)));
  }
});
test('disallowed transport is never used', () => {
  const j = go('rail:Andheri', 'rail:Thane', { modes: { metro: false, hire: false } });
  assert.ok(j.legs.every(l => l.type === 'walk' || l.line.mode === 'rail'));
});
test('autos never enter the island city', () => {
  const j = go('rail:Dadar', 'rail:Byculla', { modes: { rail: false, metro: false, hire: true } });
  assert.equal(j.legs[0].kind, 'taxi');
});
test('demo: fair choice, midpoint and lowest total time all differ', () => {
  const r = run(demo), fair = r.top[0];
  assert.equal(new Set([fair.area.id, r.baselines.midpoint.area.id, r.baselines.fastest.area.id]).size, 3);
  assert.ok(fair.m.longest < r.baselines.fastest.m.longest);
  assert.ok(fair.m.total > r.baselines.fastest.m.total);
});
test('each mode is best at its own goal among areas that fit', () => {
  const all = m => run(demo, { weights: MH.MODES[m].weights }).top[0].m;
  assert.ok(all('fastest').total <= all('balanced').total);
  assert.ok(all('comfortable').comfort <= all('balanced').comfort);
  assert.ok(all('cheapest').totalFare <= Math.min(all('balanced').totalFare, all('fastest').totalFare, all('comfortable').totalFare));
});
test('impossible limits give compromises and name the conflict', () => {
  const one = demo.map(p => ({ ...p })); one[3].maxTime = 10; const fits = run(one); // a place in Panvel itself fits everyone, though the middle of Panvel does not
  assert.equal(fits.feasible, 1); assert.ok(fits.top[0].journeys.every((j, i) => j.min <= one[i].maxTime) && !fits.top[0].compromise);
  const g = demo.map(p => ({ ...p, maxTime: 90 })); g[3].maxTime = 10;
  const r = run(g);
  assert.equal(r.feasible, 0); assert.ok(r.top.length === 3 && r.top.every(t => t.compromise));
  assert.equal(r.conflicts[0].who, 'Panvel'); assert.equal(r.conflicts[0].type, 'time');
});
test('budget covers both ways plus spending', () => {
  const r = run(demo.map(p => ({ ...p, budget: 310 })), { spend: 300 });
  for (const t of r.top) t.journeys.forEach((j, i) => assert.equal(j.issues.some(x => x.type === 'budget'), j.fare * 2 + 300 > 310));
});
test('trains are real departures, and last trains are known', () => {
  const only = { modes: { hire: false, metro: false } }, trip = (a, b, d) => E.journey(E.prepare(at(a, only), false, d), at(b));
  const mon = new Date(2027, 0, 4, 15, 0), j = trip('rail:Andheri', 'rail:Churchgate', mon), ride = j.legs.find(l => l.type === 'ride');
  assert.ok(ride.dep >= j.leave && ride.arr <= 14 * 60 + 55 && j.leave + j.min <= 14 * 60 + 55, 'arrives in time');
  assert.equal(E.times(j, mon).leave.getHours(), 14);
  for (const l of j.legs) assert.ok(l.min >= 0 && !(l.wait < 0));
  assert.equal(trip('rail:Andheri', 'rail:Churchgate', new Date(2027, 0, 5, 3, 55)) && trip('rail:Andheri', 'rail:Churchgate', new Date(2027, 0, 5, 3, 55)).leave < 60, true); // only the last trains of the night
  const home = E.home(j, new Date(2027, 0, 4, 18, 0)); assert.ok(home.by.getHours() === 18 && home.last.leave > new Date(2027, 0, 4, 23, 30) && home.last.leave < new Date(2027, 0, 5, 1, 30));
  assert.equal(E.home(j, new Date(2027, 0, 5, 1, 45)).by, null);
  assert.ok(trip('rail:Uran City', 'rail:Mumbai CSMT', mon), 'rare trains still give a route');
  assert.equal(trip('rail:Andheri', 'rail:Churchgate', new Date(2027, 7, 4, 15, 0)).leave, undefined, 'after the timetable ends it goes back to estimates');
});
test('Central Railway holidays use the Sunday trains', () => {
  const day = d => { const j = E.journey(E.prepare(at('rail:Thane', { modes: { hire: false, metro: false } }), false, d), at('rail:Mumbai CSMT')); return j.legs.filter(l => l.dep != null).map(l => l.dep + '-' + l.arr).join(); }, same = (a, b) => { let n = 0; for (let h = 7; h < 22; h++) n += day(new Date(...a, h)) === day(new Date(...b, h)); return n; };
  assert.equal(same([2027, 0, 26], [2027, 0, 24]), 15); assert.ok(same([2027, 0, 26], [2027, 0, 19]) < 15); // Tuesday 26 January against a Sunday and an ordinary Tuesday
});
test('places are listed fairest first, with real trips to each one', () => {
  for (const purpose of ['hangout', 'cafe', 'meal']) for (const t of run(demo, { purpose }).top) {
    const long = v => Math.max(...v.journeys.map(j => j.min)), list = t.venues.list, over = v => v.journeys.some(j => j.issues.length), ok = list.filter(v => !over(v));
    assert.ok(list.every(v => v.journeys.length === demo.length && v.m === undefined)); assert.deepEqual(list.slice(0, ok.length), ok, 'places over a limit come last');
    if (purpose === 'cafe' && ok.length) assert.ok(long(ok[0]) <= Math.min(...ok.map(long)) + 8, t.area.name);
  }
});
test('areas are judged by their fairest place, and a near tie changes nothing', () => {
  const pick = (...names) => run(names.map(n => { const a = net.AREAS.find(a => a.name === n); return { name: n, lat: a.lat, lon: a.lon, maxTime: 120 }; })), long = js => Math.max(...js.map(j => j.min));
  assert.equal(pick('Bandra West', 'Sion').top[0].area.name, 'Bandra Kurla Complex'); assert.equal(pick('Nerul', 'Wadala', 'Matunga').top[0].area.name, 'Chembur');
  for (const g of [['Bandra West', 'Sion'], ['Nerul', 'Wadala', 'Matunga'], ['Kharghar', 'Mahim'], ['Powai', 'Worli'], ['Airoli', 'Mira Road']]) for (const t of pick(...g).top) {
    const v = t.venues.list.find(v => v.id === t.place); assert.ok(v, t.area.name); assert.deepEqual(t.journeys.map(j => j.min), v.journeys.map(j => j.min)); assert.equal(t.m.longest, long(v.journeys));
    if (!t.compromise) assert.ok(t.journeys.every(j => !j.issues.length));
  }
});
test('purpose filters areas', () => {
  const main = { beach: 'beach', sights: 'sight', outdoors: 'park', movie: 'cinema', shopping: 'mall', cafe: 'cafe' };
  for (const [purpose, cat] of Object.entries(main)) for (const t of run(demo, { purpose }).top) assert.equal(t.venues.list[0].cat, cat, purpose + ' ' + t.area.name);
  assert.ok(run(demo).top.every(t => !t.area.only)); assert.ok(run(demo, { purpose: 'movie' }).skipped.venues.length > 5);
});
test('each beach, park and sight is a real place in the data', () => {
  for (const a of net.AREAS.filter(a => a.only)) for (const p of a.only) { const v = E.venuesNear(a, p).list[0]; assert.ok(v && v.cat === MH.PURPOSES[p].cats[0] && v.km < 1, a.name + ' ' + p); }
});
test('the beach depends on where the group lives', () => {
  const first = (...g) => run(g.map(s => at('rail:' + s, { maxTime: 90 })), { purpose: 'beach' }).top[0].area.name;
  const got = [first('Churchgate', 'Byculla'), first('Andheri', 'Vile Parle'), first('Dadar', 'Kurla'), first('Virar', 'Nalla Sopara')];
  assert.equal(new Set(got).size, 4, got.join()); assert.equal(got[3], 'Arnala Beach');
});
test('person with no transport nearby is reported, not faked', () => {
  const r = run([{ name: 'A', lat: 19.24, lon: 72.80, modes: { hire: false } }, at('rail:Dadar')]);
  assert.equal(r.top.length, 0); assert.ok(r.skipped.unreachable[0].who.includes('A'));
});
test('leave time = meeting - 5 min - journey', () => {
  const t = E.times({ min: 40 }, when); assert.equal(when - t.leave, 45 * 60000);
});
