/* Shared meeting rooms: rules and what each person is allowed to see. Storage is in db.cjs.
 * Ranking runs here, not in the browser, so nobody receives another person's start. */
const crypto = require('crypto'), { openDb } = require('./db.cjs');
const MH = require('../js/engine.js'), net = require('../js/data/network.js'), osm = require('../js/data/osm.js');
const E = MH.createEngine(net, osm, require('../js/data/roads.js'));

const COLORS = ['#2F6FED', '#D9531E', '#1B8F63', '#A83BB8', '#8A6A00', '#0088A0', '#CC2F63', '#5F6E22'];
const MAX_PEOPLE = COLORS.length, MAX_ROOMS = 500, KEEP_MS = 30 * 864e5;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
class Oops extends Error { constructor(status, msg) { super(msg); this.status = status; } }

const code = () => Array.from({ length: 8 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');
const text = (v, max) => typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
const num = (v, lo, hi, d) => typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

function cleanPlan(p = {}, old = {}) {
  p = p || {}; const o = { date: '', time: '15:00', purpose: 'hangout', hours: 3, spend: 300, mode: 'balanced', weights: MH.MODES.balanced.weights, ...old };
  const date = /^\d{4}-\d\d-\d\d$/.test(p.date) && !isNaN(new Date(p.date)) ? p.date : o.date;
  const w = {}; for (const k of ['longest', 'average', 'fare', 'comfort']) w[k] = num(p.weights?.[k], 0, 1, o.weights[k] || 0);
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
    lat = p.lat; lon = p.lon; place = text(p.place, 80) || 'Pinned spot';
  }
  return { place, lat, lon, modes, hidden: typeof p.hidden === 'boolean' ? p.hidden : o.hidden, maxTime: num(p.maxTime, 10, 240, o.maxTime), budget: num(p.budget, 0, 1e6, o.budget), maxWalk: num(p.maxWalk, 0.2, 5, o.maxWalk), maxChanges: num(p.maxChanges, 0, 6, o.maxChanges) };
}

function createRooms(file) {
  const db = openDb(file), cache = new Map(), listeners = new Map();
  const prune = () => db.removeBefore(Date.now() - KEEP_MS); prune();
  function tell(r) { cache.delete(r.code); for (const f of listeners.get(r.code) || []) f(r.version); }
  function touch(r) { r.version++; r.touched = Date.now(); db.save(r); tell(r); }

  const get = c => db.load(String(c).toUpperCase()) || (() => { throw new Oops(404, 'This room does not exist, or it has expired'); })();
  const whoIs = (r, token) => token ? r.people.find(p => p.token === hash(token)) : undefined;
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
      const res = E.recommend(group, { when: new Date(plan.date + 'T' + plan.time), purpose: plan.purpose, spend: plan.spend, weights: plan.mode === 'custom' ? plan.weights : MH.MODES[plan.mode].weights, keep: [...new Set(picks.map(p => p.area))] });
      for (const t of res.top) {
        t.venues = { count: t.venues.count, list: t.venues.list.slice() };
        for (const c of picks) if (c.area === t.area.id && c.venue != null && !t.venues.list.some(v => v.id === c.venue)) t.venues.list.push({ ...E.venue(c.venue), km: MH.km(t.area, E.venue(c.venue)) });
        t.venues.list = t.venues.list.map(v => ({ ...v, journeys: E.toVenue(res, v, plan.spend) }));
      }
      out = { group, res };
    }
    cache.set(r.code, out); return out;
  }

  const r2 = n => Math.round(n * 100) / 100, pt = x => x.line ? x.i : { lat: x.lat, lon: x.lon };
  const LIMIT = { time: 'over their travel time limit', budget: 'over their budget', walk: 'over their walking limit', changes: 'over their limit on changes' };
  function packJourney(j, p, me) {
    if (!j) return null;
    const mine = p.id === me.id, secret = p.hidden && !mine;
    return {
      kind: secret ? '' : j.kind, hidden: secret, min: j.min, fare: j.fare, changes: j.changes, walkKm: r2(j.walkKm),
      issues: j.issues.map(i => ({ type: i.type, text: mine ? i.text : LIMIT[i.type] })),
      legs: secret ? [] : j.legs.map(l => l.type === 'ride' ? { type: 'ride', line: l.line.id, stops: l.stops.map(s => s.i), km: r2(l.km), min: r2(l.min), wait: l.wait, fare: l.fare } : { type: l.type, kind: l.kind, label: l.label, change: l.change, km: r2(l.km), min: r2(l.min), fare: l.fare, from: pt(l.from), to: pt(l.to) }),
      alternatives: secret ? [] : (j.alternatives || []).map(a => ({ min: a.min, fare: a.fare, kind: a.kind, names: [...new Set(a.legs.filter(l => l.type !== 'walk').map(l => l.type === 'ride' ? l.line.name : l.label))] })),
    };
  }
  function view(c, token) {
    const r = get(c), me = whoIs(r, token);
    const base = { code: r.code, title: r.title, version: r.version, plan: r.plan };
    if (!me) return { ...base, joined: false, names: r.people.map(p => p.name), full: r.people.length >= MAX_PEOPLE };
    const { group, res } = compute(r), pack = js => js.map((j, i) => packJourney(j, group[i], me));
    const row = t => ({ area: t.area, m: t.m, score: t.score, compromise: !!t.compromise, kept: !!t.kept, issues: [], journeys: pack(t.journeys), venues: { count: t.venues.count, list: (t.venues.list || []).map(v => ({ ...v, journeys: v.journeys ? pack(v.journeys) : undefined })) } });
    const slim = t => ({ area: t.area, m: t.m, journeys: t.journeys.map(j => ({ min: j.min })) });
    const { token: _t, vote: _v, ...mine } = me;
    return {
      ...base, joined: true, organiser: r.organiser === me.id, me: mine, final: r.final,
      people: r.people.map(p => ({ id: p.id, name: p.name, color: p.color, ready: p.lat != null, organiser: p.id === r.organiser, me: p.id === me.id, hidden: p.hidden, vote: p.vote, ...(p.id === me.id || !p.hidden ? { place: p.place, lat: p.lat, lon: p.lon } : {}) })),
      res: res && { groupIds: group.map(p => p.id), top: res.top.map(row), feasible: res.feasible, total: res.total, conflicts: res.conflicts, skipped: res.skipped,
        baselines: res.baselines && { midpoint: slim(res.baselines.midpoint), fastest: slim(res.baselines.fastest) } }, // never the midpoint itself: with two people it gives away a start
    };
  }

  return {
    view, close: db.close,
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
