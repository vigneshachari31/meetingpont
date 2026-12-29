const test = require('node:test'), assert = require('node:assert/strict');
const MH = require('../js/engine.js'), net = require('../js/data/network.js'), osm = require('../js/data/osm.js');
const E = MH.createEngine(net, osm, require('../js/data/roads.js'));
const at = (key, extra = {}) => { const s = osm.stations[key]; if (!s) throw new Error(key); return { name: s[0], lat: s[1], lon: s[2], ...extra }; };
const when = new Date(2027, 0, 3, 15, 0); // Sunday, off-peak
const demo = ['Borivali', 'Malad', 'Andheri', 'Panvel'].map(s => at('rail:' + s, { maxTime: 120 }));
const run = (g, o = {}) => E.recommend(g, { when, purpose: 'hangout', spend: 300, ...o });
const go = (a, b, extra) => E.journey(E.prepare(at(a, extra), false), at(b));

test('known trips land in a believable range', () => {
  const cases = [['rail:Borivali', 'rail:Churchgate', 40, 65, 15], ['rail:Thane', 'rail:Mumbai CSMT', 40, 65, 15], ['metro:Versova', 'metro:Ghatkopar L1', 18, 30, 30]];
  for (const [a, b, lo, hi, fare] of cases) { const j = go(a, b); assert.ok(j.min >= lo && j.min <= hi, `${a}>${b} ${j.min}`); assert.equal(j.fare, fare); }
});
test('fares match the published examples they were fitted to', () => {
  for (const [a, b, f] of [['Andheri', 'Churchgate', 10], ['Virar', 'Churchgate', 20], ['Kalyan Junction', 'Mumbai CSMT', 15]])
    assert.equal(go('rail:' + a, 'rail:' + b, { modes: { hire: false, metro: false } }).fare, f);
});
test('short trips in Thane and Navi Mumbai are close to the real road distance', () => {
  const s = n => { const x = osm.stations['rail:' + n]; return { lat: x[1], lon: x[2] }; }, area = id => net.AREAS.find(a => a.id === id);
  // Driving distances from OSRM, December 2026.
  for (const [n, id, real] of [['Thane','thane',1.58],['Vashi','vashi',3.25],['Seawoods','nerul',4.23],['CBD Belapur','belapur',0],['Kharghar','kharghar',2.53],['Panvel','panvel',1.24]]) assert.ok(Math.abs(E.roadKm(s(n), area(id)) - real) < 0.4, `${n}: ${E.roadKm(s(n), area(id))}`);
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
  const g = demo.map(p => ({ ...p })); g[3].maxTime = 20;
  const r = run(g);
  assert.equal(r.feasible, 0); assert.ok(r.top.length === 3 && r.top.every(t => t.compromise));
  assert.equal(r.conflicts[0].who, 'Panvel'); assert.equal(r.conflicts[0].type, 'time');
});
test('budget covers both ways plus spending', () => {
  const r = run(demo.map(p => ({ ...p, budget: 310 })), { spend: 300 });
  for (const t of r.top) t.journeys.forEach((j, i) => assert.equal(j.issues.some(x => x.type === 'budget'), j.fare * 2 + 300 > 310));
});
test('purpose filters areas', () => {
  const r = run(demo, { purpose: 'beach' });
  assert.ok(r.top.every(t => t.venues.list.every(v => v.cat === 'beach'))); assert.ok(r.skipped.venues.length > 5);
});
test('person with no transport nearby is reported, not faked', () => {
  const r = run([{ name: 'A', lat: 19.24, lon: 72.80, modes: { hire: false } }, at('rail:Dadar')]);
  assert.equal(r.top.length, 0); assert.ok(r.skipped.unreachable[0].who.includes('A'));
});
test('leave time = meeting - 5 min - journey', () => {
  const t = E.times({ min: 40 }, when); assert.equal(when - t.leave, 45 * 60000);
});
