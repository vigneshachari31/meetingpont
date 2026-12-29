/* Shared meeting rooms: rules and what each person is allowed to see. Storage is in db.cjs.
 * Ranking runs here, not in the browser, so nobody receives another person's start. */
const crypto = require('crypto'), { openDb } = require('./db.cjs');
const MH = require('../shared/engine.js'), net = require('../shared/data/network.js'), osm = require('../shared/data/osm.js');
const E = MH.createEngine(net, osm, require('../shared/data/roads.js'), require('../shared/data/timetable.js'));

const COLORS = ['#2F6FED', '#D9531E', '#1B8F63', '#A83BB8', '#8A6A00', '#0088A0', '#CC2F63', '#5F6E22'];
const MAX_PEOPLE = COLORS.length, MAX_ROOMS = 20000, DAY = 864e5;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
class Oops extends Error { constructor(status, msg) { super(msg); this.status = status; } }

/* Hidden starts. The region is split into zones around railway stations at least 2.5 km apart, and each zone has one
 * typical point. Everything other people receive about a hidden person, the ranking included, is worked out from that
 * point. So however often someone moves their own start or vote, they can learn the zone but never the real start. */
const ZONES = [];
for (const [k, s] of Object.entries(osm.stations)) { const p = { lat: s[1], lon: s[2], near: [] }; if (k.startsWith('rail:') && ZONES.every(z => MH.km(z, p) >= 2.5)) ZONES.push(p); }
const zoneOf = p => ZONES.reduce((a, b) => MH.km(p, b) < MH.km(p, a) ? b : a);
for (const p of [...Object.values(osm.stations).map(s => ({ lat: s[1], lon: s[2] })), ...osm.places.map(s => ({ lat: s[2], lon: s[3] }))]) zoneOf(p).near.push(p);
for (const z of ZONES) { const away = x => z.near.reduce((t, y) => t + MH.km(x, y), 0); z.typical = z.near.reduce((a, b) => away(b) < away(a) ? b : a); }
const rough = p => p.hidden ? { ...p, lat: zoneOf(p).typical.lat, lon: zoneOf(p).typical.lon } : p;

const code = () => Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const text = (v, max) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const num = (v, lo, hi, d) => typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

function cleanPlan(p = {}, old = {}) {
  p = p || {}; const o = { date: '', time: '15:00', purpose: 'hangout', hours: 3, spend: 300, mode: 'balanced', weights: MH.MODES.balanced.weights, ...old };
  const date = /^\d{4}-\d\d-\d\d$/.test(p.date) && !isNaN(new Date(p.date)) ? p.date : o.date;
  const w = {}; for (const k of ['longest', 'average', 'uneven', 'fare', 'comfort']) w[k] = num(p.weights?.[k], 0, 1, o.weights[k] || 0);
  return {
    date: date || new Date().toISOString().slice(0, 10), time: /^([01]\d|2[0-3]):[0-5]\d$/.test(p.time) ? p.time : o.time,
    purpose: Object.hasOwn(MH.PURPOSES, p.purpose) ? p.purpose : o.purpose, hours: num(p.hours, 1, 12, o.hours), spend: num(p.spend, 0, 100000, o.spend),
    mode: p.mode === 'custom' || Object.hasOwn(MH.MODES, p.mode) ? p.mode : o.mode, weights: w,
  };
}
function cleanDetails(p = {}, old) {
  p = p || {}; const o = old || { ...MH.DEFAULTS, place: '', lat: null, lon: null, hidden: true }, modes = {};
  for (const k in MH.DEFAULTS.modes) modes[k] = typeof p.modes?.[k] === 'boolean' ? p.modes[k] : o.modes[k];
  let { place, lat, lon } = o;
  if (p.lat != null || p.lon != null) {
    if (!(typeof p.lat === 'number' && typeof p.lon === 'number' && p.lat > 18.7 && p.lat < 20.1 && p.lon > 72.6 && p.lon < 73.6)) throw new Oops(400, 'That start is outside the Mumbai region');
    lat = +p.lat.toFixed(3); lon = +p.lon.toFixed(3); // about 100 m: enough for a route, and never a doorstep
    place = text(p.place, 80) || 'Pinned spot';
  }
  return { place, lat, lon, modes, hidden: typeof p.hidden === 'boolean' ? p.hidden : o.hidden, maxTime: num(p.maxTime, 10, 240, o.maxTime), budget: num(p.budget, 0, 1e6, o.budget), maxWalk: num(p.maxWalk, 0.2, 5, o.maxWalk), maxChanges: num(p.maxChanges, 0, 6, o.maxChanges) };
}

const placeName = (area, venue) => { const a = net.AREAS.find(a => a.id === area), v = a && venue != null && E.venue(venue); return !a ? null : v ? `${v.name}, ${a.name}` : a.name; };

function createRooms(file) {
  const db = openDb(file), cache = new Map(), listeners = new Map();
  // Gone 2 days after the meetup, or after 30 days without a change. A room changed in the last day is always kept.
  const prune = () => { const now = Date.now(); db.removeOld(now - 30 * DAY, new Date(now - 2 * DAY).toISOString().slice(0, 10), now - DAY, new Date(now).toISOString().slice(0, 10), placeName); cache.clear(); };
  prune(); const timer = setInterval(prune, 36e5); timer.unref();
  function tell(r) { cache.delete(r.code); for (const f of listeners.get(r.code) || []) f(r.version); }
  function touch(r) { r.version++; r.touched = Date.now(); db.save(r); tell(r); }

  const get = c => db.load(String(c).toUpperCase()) || (() => { throw new Oops(404, 'This room does not exist, or it has expired'); })();
  // token: the private key a browser holds, or { id } when the server already knows the person from their account.
  const whoIs = (r, token) => !token ? undefined : typeof token === 'object' ? r.people.find(p => p.id === token.id) : r.people.find(p => p.token === hash(token));
  const member = (r, token) => whoIs(r, token) || (() => { throw new Oops(401, 'You are not in this room'); })();
  const boss = (r, token) => { const p = member(r, token); if (p.id !== r.organiser) throw new Oops(403, 'Only the organiser can do that'); return p; };
  const openVote = r => { if (r.final) throw new Oops(409, 'The place is already final. The organiser can reopen voting.'); };

  function addPerson(r, body) {
    const name = text(body.name, 24); if (!name) throw new Oops(400, 'Please enter your name');
    if (r.people.length >= MAX_PEOPLE) throw new Oops(409, `This room is full (${MAX_PEOPLE} people)`);
    if (r.people.some(p => p.name.toLowerCase() === name.toLowerCase())) throw new Oops(409, 'Someone here already uses that name');
    const token = crypto.randomBytes(24).toString('base64url');
    const p = { id: crypto.randomBytes(5).toString('hex'), token: hash(token), name, color: COLORS.find(c => !r.people.some(x => x.color === c)), vote: null, ...cleanDetails(body.details || {}) };
    r.people.push(p); return { token, id: p.id };
  }
  function cleanChoice(c) {
    if (c == null) return null;
    const area = net.AREAS.find(a => a.id === c.area); if (!area) throw new Oops(400, 'Unknown area');
    if (c.venue == null) return { area: area.id, venue: null };
    const v = Number.isInteger(c.venue) && c.venue >= 0 ? E.venue(c.venue) : null;
    if (!v || MH.km(area, v) > 1.5) throw new Oops(400, 'Unknown place');
    return { area: area.id, venue: v.id };
  }

  // One calculation per room version, shared by everyone; view() then removes what a viewer may not see.
  function compute(r) {
    const hit = cache.get(r.code); if (hit) return hit;
    const group = r.people.filter(p => p.lat != null); let out = { group, res: null };
    if (group.length >= 2) {
      const picks = [...r.people.map(p => p.vote), r.final].filter(Boolean), plan = r.plan;
      const res = E.recommend(group.map(rough), { when: new Date(plan.date + 'T' + plan.time), purpose: plan.purpose, spend: plan.spend, weights: plan.mode === 'custom' ? plan.weights : MH.MODES[plan.mode].weights, keep: [...new Set(picks.map(p => p.area))] });
      for (const t of res.top) {
        t.venues = { count: t.venues.count, list: t.venues.list.slice() };
        for (const c of picks) if (c.area === t.area.id && c.venue != null && !t.venues.list.some(v => v.id === c.venue)) t.venues.list.push({ ...E.venue(c.venue), km: MH.km(t.area, E.venue(c.venue)) });
        t.venues.list = t.venues.list.map(v => ({ ...v, journeys: v.journeys || E.toVenue(res, v, plan.spend) }));
      }
      out = { group, res, own: new Map() };
    }
    cache.set(r.code, out); return out;
  }

  // Someone who hides their start still gets their own exact trips. Nobody else is sent these.
  function ownTrips({ res, own }, me, spend) {
    if (!own.has(me.id)) {
      const prep = E.prepare(me, res.peak, res.when), to = x => E.journey(prep, x, spend), b = res.baselines;
      const spot = t => to(t.place == null ? t.area : E.venue(t.place)); // an area's trips go to its fairest place
      own.set(me.id, { top: res.top.map(t => ({ area: spot(t), venues: t.venues.list.map(to) })), midpoint: b && spot(b.midpoint), fastest: b && spot(b.fastest) });
    }
    return own.get(me.id);
  }

  const r2 = n => Math.round(n * 100) / 100, pt = x => x.line ? x.i : { lat: x.lat, lon: x.lon };
  const LIMIT = { time: 'over their travel time limit', budget: 'over their budget', walk: 'over their walking limit', changes: 'over their limit on changes' };
  function packJourney(j, p, me) {
    if (!j) return null;
    const mine = p.id === me.id, secret = p.hidden && !mine;
    return {
      kind: secret ? '' : j.kind, hidden: secret, min: secret ? Math.max(5, Math.round(j.min / 5) * 5) : j.min, fare: j.fare, changes: j.changes, walkKm: r2(j.walkKm), ...(secret || j.leave == null ? {} : { leave: j.leave, early: r2(j.early) }),
      issues: j.issues.map(i => ({ type: i.type, text: mine ? i.text : LIMIT[i.type] })),
      legs: secret ? [] : j.legs.map(l => l.type === 'ride' ? { type: 'ride', line: l.line.id, stops: l.stops.map(s => s.i), km: r2(l.km), min: r2(l.min), wait: r2(l.wait), fare: l.fare, ...(l.dep == null ? {} : { dep: l.dep, arr: l.arr, towards: l.towards, skips: l.skips, every: l.every }) } : { type: l.type, kind: l.kind, label: l.label, change: l.change, km: r2(l.km), min: r2(l.min), fare: l.fare, from: pt(l.from), to: pt(l.to) }),
      alternatives: secret ? [] : (j.alternatives || []).map(a => ({ min: a.min, fare: a.fare, kind: a.kind, names: [...new Set(a.legs.filter(l => l.type !== 'walk').map(l => l.type === 'ride' ? l.line.name : l.label))] })),
    };
  }
  function view(c, token) {
    const r = get(c), me = whoIs(r, token);
    const base = { code: r.code, title: r.title, version: r.version, plan: r.plan };
    if (!me) return { ...base, joined: false, names: r.people.map(p => p.name), full: r.people.length >= MAX_PEOPLE };
    const done = compute(r), { group, res } = done, at = group.findIndex(p => p.id === me.id), own = res && at >= 0 && me.hidden ? ownTrips(done, me, r.plan.spend) : null;
    const pack = (js, mine) => js.map((j, i) => packJourney(own && i === at ? mine : j, group[i], me));
    const sums = js => js.every(Boolean) ? E.measure(js) : null; // totals always match the trips this person can see
    const row = (t, k) => { const js = pack(t.journeys, own && own.top[k].area); return { area: t.area, place: t.place, m: sums(js) || t.m, score: t.score, compromise: !!t.compromise, kept: !!t.kept, issues: [], journeys: js, venues: { count: t.venues.count, list: t.venues.list.map((v, n) => ({ ...v, journeys: pack(v.journeys, own && own.top[k].venues[n]) })) } }; };
    const slim = (t, mine) => { const js = pack(t.journeys, mine); return { area: t.area, m: sums(js) || t.m, journeys: js.map(j => ({ min: j ? j.min : 0 })) }; };
    const { token: _t, vote: _v, ...mine } = me;
    return {
      ...base, joined: true, organiser: r.organiser === me.id, me: mine, final: r.final,
      people: r.people.map(p => ({ id: p.id, name: p.name, color: p.color, ready: p.lat != null, organiser: p.id === r.organiser, me: p.id === me.id, hidden: p.hidden, vote: p.vote, ...(p.id === me.id || !p.hidden ? { place: p.place, lat: p.lat, lon: p.lon } : {}) })),
      res: res && { groupIds: group.map(p => p.id), top: res.top.map(row), feasible: res.feasible, total: res.total, conflicts: res.conflicts, skipped: res.skipped,
        baselines: res.baselines && { midpoint: slim(res.baselines.midpoint, own && own.midpoint), fastest: slim(res.baselines.fastest, own && own.fastest) } },
    };
  }

  return {
    inner: { raw: db.raw, Oops, cleanDetails, cleanPlan, cleanChoice, text, placeName, spot: (area, venue) => { const a = net.AREAS.find(a => a.id === area), v = a && venue != null && E.venue(venue); return a && { area: a.name, title: (v || a).name, lat: (v || a).lat, lon: (v || a).lon }; } },
    personFor(c, token) { const r = typeof token === 'string' && db.load(String(c).toUpperCase()), p = r && whoIs(r, token); return p ? p.id : null; },
    view, close() { clearInterval(timer); db.close(); }, prune, healthy: () => db.count() >= 0,
    create(body) {
      prune(); if (db.count() >= MAX_ROOMS) throw new Oops(503, 'Too many open rooms right now');
      let c; do c = code(); while (db.load(c));
      const r = { code: c, title: text(body.title, 60) || 'Our meetup', plan: cleanPlan(body.plan), people: [], organiser: null, final: null, version: 0, touched: Date.now() };
      const me = addPerson(r, body); r.organiser = me.id; touch(r); return { code: c, ...me };
    },
    join(c, body) { const r = get(c), me = addPerson(r, body); touch(r); return { code: r.code, ...me }; },
    update(c, token, body) {
      const r = get(c), p = member(r, token), name = text(body.name, 24), next = cleanDetails(body, p);
      if (name && r.people.some(x => x !== p && x.name.toLowerCase() === name.toLowerCase())) throw new Oops(409, 'Someone here already uses that name');
      Object.assign(p, next, name ? { name } : {}); touch(r);
    },
    remove(c, token, id) {
      const r = get(c), p = member(r, token), target = id === 'me' ? p : r.people.find(x => x.id === id);
      if (!target) throw new Oops(404, 'That person already left'); if (target !== p) boss(r, token);
      r.people = r.people.filter(x => x !== target);
      if (!r.people.length) { db.remove(r.code); r.version++; tell(r); return; }
      if (r.organiser === target.id) r.organiser = r.people[0].id;
      touch(r);
    },
    // The organiser can delete the room and everyone's details at once.
    destroy(c, token) { const r = get(c); boss(r, token); db.remove(r.code); r.version++; tell(r); },
    plan(c, token, body) { const r = get(c); boss(r, token); openVote(r); r.plan = cleanPlan(body, r.plan); touch(r); },
    vote(c, token, body) { const r = get(c), p = member(r, token); openVote(r); p.vote = cleanChoice(body.choice); touch(r); },
    finalise(c, token, body) { const r = get(c); boss(r, token); r.final = cleanChoice(body.choice); touch(r); },
    listen(c, f) {
      const r = get(c), set = listeners.get(r.code) || new Set(); if (set.size >= 40) throw new Oops(503, 'Too many open tabs for this room');
      set.add(f); listeners.set(r.code, set); f(r.version);
      return () => { set.delete(f); if (!set.size) listeners.delete(r.code); };
    },
  };
}
module.exports = { createRooms, Oops };
