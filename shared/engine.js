/* MeetHalfway engine: door-to-door journeys + fair ranking of meeting areas.
 * Pure functions, no DOM, no network. Runs in the browser and in Node tests. */
(function (root) {
  const RAD = Math.PI / 180;
  function km(a, b) {
    const x = Math.sin((b.lat - a.lat) * RAD / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin((b.lon - a.lon) * RAD / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(x));
  }
  const WALK_KMH = 4.5, WALK_DETOUR = 1.3, ROAD_DETOUR = 1.4, TRACK = 1.05;
  const TRANSFER_KM = 0.45;          // stations this close (straight line) are walkable interchanges
  const BOARD_PENALTY = 4;           // each extra vehicle "feels" this many minutes; ranking only, never displayed
  const RUPEES_PER_MIN = 3;          // saving a minute is worth about this much when choosing a route
  const ARRIVE_EARLY = 5;

  const DEFAULTS = { modes: { rail: true, metro: true, hire: true, car: false, bike: false }, maxTime: 90, budget: 700, maxWalk: 1.5, maxChanges: 3 };

  const MODES = {
    balanced:    { label: 'Most balanced',    weights: { longest: 0.4, average: 0.25, uneven: 0.2, fare: 0.15, comfort: 0 } },
    fastest:     { label: 'Fastest overall',  weights: { longest: 0, average: 1, fare: 0, comfort: 0 } },
    cheapest:    { label: 'Most affordable',  weights: { longest: 0, average: 0, fare: 0, comfort: 0, groupFare: 1 } },
    comfortable: { label: 'Most comfortable', weights: { longest: 0.1, average: 0.2, fare: 0, comfort: 0.7 } },
  };

  /* cats: which places count, main kind first. want: how many an area needs to be a good choice.
     spots: compare named destinations (AREAS with 'only'), plus these areas. */
  const PURPOSES = {
    hangout:  { label: 'Casual hangout', cats: ['cafe', 'restaurant', 'park', 'mall', 'beach'], want: 4 },
    cafe:     { label: 'Café', cats: ['cafe'], want: 4 },
    meal:     { label: 'Lunch or dinner', cats: ['restaurant', 'food_court'], want: 4 },
    movie:    { label: 'Movie', cats: ['cinema'] },
    shopping: { label: 'Shopping', cats: ['mall'] },
    study:    { label: 'Group study', cats: ['library', 'cafe', 'coworking'], want: 4 },
    business: { label: 'Business meeting', cats: ['coworking', 'cafe'], want: 4 },
    outdoors: { label: 'Park or garden', cats: ['park', 'sight', 'cafe', 'restaurant'], spots: [] },
    beach:    { label: 'Beach', cats: ['beach', 'cafe', 'restaurant'], spots: [] },
    sights:   { label: 'Sightseeing', cats: ['sight', 'cafe', 'restaurant'], spots: ['colaba', 'churchgate'] },
  };

  const TIMES = typeof module !== 'undefined' && module.exports ? require('./timetable.js') : root.MH_TIMETABLE;
  const PLATFORM = 2;                // minutes to spare on the first platform

  // timetable is optional: without it, or outside its dates, trains are estimated from typical running times and gaps.
  function createEngine(net, osm, roads, timetable) {
    const TT = timetable ? TIMES.createTimetable(timetable) : null;
    const lines = net.LINES.map(l => { const t = TT && TT.typical[l.id]; return t ? { ...l, headway: t.headway, hop: t.hop } : l; }), nodes = [], adj = [];
    const lineById = Object.fromEntries(lines.map(l => [l.id, l]));
    for (const l of lines) l.stops.forEach((s, i) => {
      const key = l.mode + ':' + s, st = osm.stations[key];
      if (!st) throw new Error('No coordinates for ' + key);
      nodes.push({ i: nodes.length, key, name: st[0], lat: st[1], lon: st[2], line: l, seq: i });
      adj.push([]);
    });
    const byLine = {};
    nodes.forEach(n => (byLine[n.line.id] ||= []).push(n));
    for (const id in byLine) {
      const a = byLine[id], l = lineById[id];
      for (let i = 1; i < a.length; i++) {
        const d = km(a[i - 1], a[i]) * TRACK, t = l.hop && l.hop[i - 1] || d / l.kmh * 60 + l.dwell;
        adj[a[i - 1].i].push({ to: a[i].i, t, km: d, ride: true });
        adj[a[i].i].push({ to: a[i - 1].i, t, km: d, ride: true });
      }
    }
    for (const a of nodes) for (const b of nodes) {
      if (a.line === b.line) continue;
      const same = a.key === b.key, d = same ? 0 : km(a, b);
      if (d > TRANSFER_KM) continue;
      const walkKm = same ? 0.1 : d * WALK_DETOUR + 0.05;
      adj[a.i].push({ to: b.i, walk: walkKm / WALK_KMH * 60 + 2, walkKm, wait: b.line.headway / 2, ride: false });
    }
    const onLine = new Map(); // station + timetable line -> platform
    if (TT) for (const n of nodes) { n.tt = TT.no(n.key); n.group = TT.groupOf(n.line); if (n.group && n.tt != null) { const k = n.group + n.tt; if (!onLine.has(k)) onLine.set(k, n); } }
    const stationList = [...new Map(nodes.map(n => [n.key, n])).values()].map(n => ({ key: n.key, name: n.name, lat: n.lat, lon: n.lon, mode: n.line.mode, color: n.line.color }));

    const isPeak = d => { const day = d.getDay(), h = d.getHours() + d.getMinutes() / 60; return day > 0 && day < 6 && ((h >= 8 && h < 11) || (h >= 17 && h < 21)); };
    const roadKmh = peak => peak ? 14 : 20;
    // Autos are not licensed in the island city, south of Mahim and Sion.
    const island = p => p.lat < 19.042 && p.lon < 72.885;
    /* Road distance. Looks up stored driving distances between known points near each end and averages them, nearest first.
       Only guesses (straight line x ROAD_DETOUR) when the road data is missing. */
    const HUBS = 4, hubs = [], seen = new Map(); let extra = null, gap = null;
    if (roads) {
      for (let i = 0; i < roads.hubs.length; i += 2) hubs.push({ lat: roads.hubs[i], lon: roads.hubs[i + 1] });
      extra = Uint8Array.from(atob(roads.extra), c => c.charCodeAt(0)); gap = new Float32Array(extra.length);
    }
    function nearHubs(p) {
      const k = p.lat * 1e7 + p.lon; let r = seen.get(k); if (r) return r;
      r = hubs.map((h, i) => [km(p, h), i]).sort((x, y) => x[0] - y[0]).slice(0, HUBS);
      if (seen.size > 5000) seen.clear(); seen.set(k, r); return r;
    }
    /* Short trips inside Thane and Navi Mumbai use closer-spaced points, or the averaging above makes them too long.
       Below 1 km the straight line x ROAD_DETOUR is blended in. Returns null anywhere else. */
    const near = { hubs: [], extra: null, seen: new Map() };
    if (roads && roads.local) {
      for (let i = 0; i < roads.local.hubs.length; i += 2) near.hubs.push({ lat: roads.local.hubs[i], lon: roads.local.hubs[i + 1] });
      near.extra = Uint8Array.from(atob(roads.local.extra), c => c.charCodeAt(0));
    }
    const eastSide = p => p.lon > 72.965 && p.lat > 18.95 && p.lat < 19.27;
    function localHubs(p) {
      const k = p.lat * 1e7 + p.lon; let r = near.seen.get(k); if (r) return r;
      r = near.hubs.map((h, i) => [km(p, h), i]).sort((x, y) => x[0] - y[0]).slice(0, HUBS);
      if (near.seen.size > 5000) near.seen.clear(); near.seen.set(k, r); return r;
    }
    function localKm(a, b, air) {
      if (!near.extra || air >= 5 || !eastSide(a) || !eastSide(b)) return null;
      const A = localHubs(a), B = localHubs(b); if (A[0][0] > 0.7 || B[0][0] > 0.7) return null;
      let sum = 0, w = 0;
      for (const [x, i] of A) for (const [y, j] of B) {
        if (i === j) continue;
        const h = km(near.hubs[i], near.hubs[j]), road = h + near.extra[i * near.hubs.length + j] ** 2 / 1000, k = 1 / ((x + 0.05) * (y + 0.05)) ** 2;
        sum += k * Math.max(air * 1.05, road + (air - h) * 1.3); w += k;
      }
      const m = Math.min(1, air); return m * sum / w + (1 - m) * air * ROAD_DETOUR;
    }
    function roadKm(a, b) {
      const air = km(a, b), local = localKm(a, b, air); if (local != null) return local;
      if (!extra || nearHubs(a)[0][0] > 3 || nearHubs(b)[0][0] > 3) return air * ROAD_DETOUR;
      let sum = 0, w = 0;
      for (const [x, i] of nearHubs(a)) for (const [y, j] of nearHubs(b)) {
        if (i === j) continue;
        const at = i * hubs.length + j, h = gap[at] || (gap[at] = km(hubs[i], hubs[j])), road = h + extra[at] ** 2 / 1000, k = 1 / ((x + 0.15) * (y + 0.15));
        sum += k * Math.max(air * 1.05, road + (air - h) * 1.3); w += k;
      }
      return w ? sum / w : air * ROAD_DETOUR;
    }
    function hireLeg(a, b, peak) {
      const d = roadKm(a, b), kind = island(a) || island(b) ? 'taxi' : 'auto', h = net.HIRE[kind];
      return { type: 'hire', kind, label: h.label, km: d, min: d / roadKmh(peak) * 60 + 4, fare: Math.round(h.base + Math.max(0, d - h.baseKm) * h.perKm), from: a, to: b };
    }
    function walkLeg(a, b) { const d = km(a, b) * WALK_DETOUR; return { type: 'walk', km: d, min: d / WALK_KMH * 60, fare: 0, from: a, to: b }; }
    function slab(op, d) { return net.FARES[op].find(s => d <= s[0])[1]; }

    // Cheapest-effort paths from one origin to every platform.
    function search(origin, use, feeder, maxWalk, peak) {
      const n = nodes.length, dist = new Float64Array(n).fill(Infinity), prev = new Array(n).fill(null), done = new Uint8Array(n);
      const near = nodes.filter(x => use[x.line.mode]).map(x => ({ x, d: km(origin, x) }));
      for (const { x, d } of near) {
        let leg = null;
        if (d * WALK_DETOUR <= maxWalk) leg = walkLeg(origin, x);
        else if (feeder && d <= 6) leg = hireLeg(origin, x, peak);
        if (!leg) continue;
        const c = leg.min + leg.fare / RUPEES_PER_MIN + x.line.headway / 2 + BOARD_PENALTY;
        if (c < dist[x.i]) { dist[x.i] = c; prev[x.i] = { access: leg }; }
      }
      for (;;) {
        let u = -1, best = Infinity;
        for (let i = 0; i < n; i++) if (!done[i] && dist[i] < best) { best = dist[i]; u = i; }
        if (u < 0) break;
        done[u] = 1;
        for (const e of adj[u]) {
          if (!use[nodes[e.to].line.mode]) continue;
          const c = best + (e.ride ? e.t : e.walk + e.wait + BOARD_PENALTY);
          if (c < dist[e.to]) { dist[e.to] = c; prev[e.to] = { from: u, e }; }
        }
      }
      return { dist, prev };
    }

    function unwind(res, end, egress) {
      const path = []; let cur = end;
      while (res.prev[cur].from != null) { path.unshift({ node: cur, e: res.prev[cur].e, from: res.prev[cur].from }); cur = res.prev[cur].from; }
      const first = nodes[cur], legs = [res.prev[cur].access];
      let ride = { type: 'ride', line: first.line, stops: [first], km: 0, min: 0, wait: first.line.headway / 2 };
      for (const p of path) {
        const b = nodes[p.node];
        if (p.e.ride) { ride.stops.push(b); ride.km += p.e.km; ride.min += p.e.t; }
        else {
          if (ride.stops.length > 1) legs.push(ride);
          legs.push({ type: 'walk', change: true, km: p.e.walkKm, min: p.e.walk, fare: 0, from: nodes[p.from], to: b });
          ride = { type: 'ride', line: b.line, stops: [b], km: 0, min: 0, wait: b.line.headway / 2 };
        }
      }
      if (ride.stops.length > 1) legs.push(ride);
      legs.push(egress);
      // Fares: one ticket for each unbroken run on the same operator.
      let run = null;
      for (const l of legs) {
        if (l.type === 'ride') {
          l.from = l.stops[0]; l.to = l.stops[l.stops.length - 1];
          if (run && run.op === l.line.operator) { run.km += l.km; l.fare = 0; } else { run = { op: l.line.operator, km: l.km, leg: l }; }
          const x = net.SURCHARGE, extra = run.op === x.operator && (x.stops.includes(run.leg.from.key) || x.stops.includes(l.to.key)) ? x.add : 0;
          run.leg.fare = slab(run.op, run.km) + extra;
        }
      }
      return legs;
    }

    function finish(legs, kind) {
      const rides = legs.filter(l => l.type !== 'walk' && l.type !== 'park').length;
      const sum = f => legs.reduce((a, l) => a + (f(l) || 0), 0);
      return { kind, legs, min: Math.round(sum(l => l.min + (l.wait || 0))), fare: Math.round(sum(l => l.fare)), walkKm: sum(l => l.type === 'walk' ? l.km : 0), changes: Math.max(0, rides - 1) };
    }

    const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()), minutes = d => (d - midnight(d)) / 6e4;
    /* Splits a trip into parts the timetable understands. Rides on the same line with only a change of train between them
       are joined, because one direct train may cover both. Lines without a timetable count as a fixed typical time. */
    function partsOf(legs, join) {
      const parts = [];
      for (const l of legs) {
        if (l.type !== 'ride') { parts.push({ min: l.min, legs: [l] }); continue; }
        const known = l.from.group && l.stops.every(s => s.tt != null) && l.from.group;
        if (!known) { parts.push({ min: l.min + l.wait, legs: [l] }); continue; }
        const path = l.stops.map(s => s.tt), a = parts[parts.length - 1], b = parts[parts.length - 2];
        if (join && a && b && b.g === known && !a.g && a.legs[0].change && b.path[b.path.length - 1] === path[0]) { parts.pop(); b.path = [...b.path, ...path.slice(1)]; b.legs.push(l); }
        else parts.push({ g: known, path, legs: [l] });
      }
      return parts;
    }
    // Puts real departures into a train trip: leave as late as possible, arrive in time. Null when no train runs then.
    function timed(j, day, by) {
      if (!day || !j.legs.some(l => l.type === 'ride')) return j;
      let best = null; const tries = [partsOf(j.legs, true)], apart = partsOf(j.legs, false); if (apart.length !== tries[0].length) tries.push(apart);
      for (const parts of tries) {
        const back = day.plan(parts, by, true); if (!back) continue;
        // Same start, but take every connection as early as it goes: less waiting on platforms on the way.
        const lead = parts.findIndex(p => p.g) >= 0 ? PLATFORM : 0, start = Math.floor(back.end - lead), at = parts.findIndex(p => p.g);
        const go = at < 0 ? null : day.plan(parts.slice(at), start + lead + parts.slice(0, at).reduce((s, p) => s + p.min, 0), false);
        const use = go && go.end <= by ? [...parts.slice(0, at), ...go.parts] : back.parts;
        const t = lay(parts, use, start); if (!best || t.changes * BOARD_PENALTY - t.leave < best.changes * BOARD_PENALTY - best.leave) best = { ...t, early: Math.max(0, by - t.leave - t.min) };
      }
      return best && { ...j, ...best };
    }
    function lay(parts, use, start) {
      const legs = []; let t = start;
      parts.forEach((p, i) => {
        if (!p.g) { for (const l of p.legs) { legs.push(l); t += l.min + (l.wait || 0); } return; }
        const kmAll = p.legs.reduce((s, l) => s + l.km, 0), rides = use[i].rides, span = rides.reduce((s, r) => s + r.arr - r.dep, 0) || 1;
        rides.forEach((r, n) => {
          const { stops, towards, skips } = TT.calls(r), at = stops.map(k => onLine.get(p.g + TT.no(k))), a = at[0], b = at[at.length - 1];
          if (n) { legs.push({ type: 'walk', change: true, km: 0, min: 0, fare: 0, from: a, to: a }); }
          legs.push({ type: 'ride', line: p.legs[0].line, stops: at, from: a, to: b, km: kmAll * (r.arr - r.dep) / span, min: r.arr - r.dep, wait: Math.max(0, r.dep - t), fare: n ? 0 : p.legs[0].fare, dep: r.dep, arr: r.arr, towards: osm.stations[towards][0], skips, ...(r.every ? { every: r.every } : a.line.mode === 'metro' ? { every: a.line.headway } : {}) });
          t = r.arr;
        });
      });
      return { ...finish(legs, 'transit'), min: Math.round(t - start), leave: start };
    }
    /* Going home by the same route. end: when the meetup finishes. Gives the arrival time and the last moment to leave
       and still get home by train that night. Null when no train is involved or the timetable does not cover it. */
    function home(j, end) {
      if (j.leave == null || !TT || !j.legs.some(l => l.type === 'ride')) return null;
      const night = new Date(end.getTime() - 4 * 36e5), day = TT.day(night); if (!day) return null;
      const legs = j.legs.slice().reverse().map(l => l.type === 'ride' ? { ...l, from: l.to, to: l.from, stops: l.stops.slice().reverse() } : { ...l, from: l.to, to: l.from }), date = m => new Date(midnight(night).getTime() + m * 6e4);
      const parts = partsOf(legs, true), at = parts.findIndex(p => p.g); if (at < 0) return null;
      const last = day.plan(parts, 1440 + 180, true, true), t = (end - midnight(night)) / 6e4, go = day.plan(parts, t, false);
      const train = last && last.parts[at].rides[0];
      return { by: go && go.end <= 1440 + 180 ? date(go.end) : null, last: last && last.end > 720 ? { leave: date(Math.floor(last.end)), dep: date(train.dep), from: parts[at].legs[0].from.name, metro: parts[at].legs[0].line.mode === 'metro', about: !!train.every } : null };
    }

    let lastDay = {}; const dayOf = d => { const k = d.toDateString(); if (lastDay.k !== k) lastDay = { k, day: TT.day(d) }; return lastDay.day; };
    // Everything reusable for one person; journeys to each area are then cheap.
    function prepare(person, peak, when) {
      const p = { ...DEFAULTS, ...person, modes: { ...DEFAULTS.modes, ...person.modes } }, searches = [];
      const sets = [];
      if (p.modes.rail && p.modes.metro) sets.push({ rail: true, metro: true });
      if (p.modes.rail) sets.push({ rail: true });
      if (p.modes.metro) sets.push({ metro: true });
      for (const use of sets) for (const feeder of p.modes.hire ? [false, true] : [false]) searches.push({ use, feeder, ...search(p, use, feeder, p.maxWalk, peak) });
      const by = when && new Date(when.getTime() - ARRIVE_EARLY * 6e4);
      return { p, searches, peak, day: by && TT && dayOf(by), by: by && minutes(by) };
    }

    // Stations close enough to matter for a destination: the furthest anyone walks or rides from one is 7 km.
    const close = new WeakMap(); function around(dest) { let l = close.get(dest); if (!l) close.set(dest, l = nodes.map(n => [n, km(n, dest)]).filter(x => x[1] <= 7)); return l; }

    function options(prep, dest) {
      const { p, searches, peak } = prep, out = [], direct = walkLeg(p, dest);
      if (direct.km <= p.maxWalk) out.push(finish([direct], 'walk'));
      if (p.modes.hire && km(p, dest) > 0.5) { const l = hireLeg(p, dest, peak); out.push(finish([l], l.kind)); }
      for (const own of ['car', 'bike']) if (p.modes[own]) {
        const o = net.OWN[own], d = roadKm(p, dest);
        out.push(finish([{ type: 'own', kind: own, label: o.label, km: d, min: d / (roadKmh(peak) * o.kmhFactor) * 60 + o.park, fare: Math.round(d * o.perKm), from: p, to: dest }], own));
      }
      for (const s of searches) {
        let best = Infinity, end = -1, eg = null;
        for (const [n, d] of around(dest)) {
          if (s.dist[n.i] === Infinity) continue;
          let leg = null;
          if (d * WALK_DETOUR <= p.maxWalk) leg = walkLeg(n, dest); else if (s.feeder && d <= (dest.only ? 7 : 5)) leg = hireLeg(n, dest, peak);
          if (!leg) continue;
          const c = s.dist[n.i] + leg.min + leg.fare / RUPEES_PER_MIN + (leg.type === 'hire' ? BOARD_PENALTY : 0);
          if (c < best) { best = c; end = n.i; eg = leg; }
        }
        if (end >= 0) { const legs = unwind(s, end, eg); if (legs.some(l => l.type === 'ride')) { const j = timed(finish(legs, 'transit'), prep.day, prep.by); if (j) out.push(j); } }
      }
      return out;
    }

    function check(p, j, spend) {
      const v = [], total = j.fare * 2 + spend;
      if (j.min > p.maxTime) v.push({ type: 'time', over: (j.min - p.maxTime) / p.maxTime, text: `${j.min} min each way, limit ${p.maxTime}` });
      if (total > p.budget) v.push({ type: 'budget', over: (total - p.budget) / Math.max(p.budget, 1), text: `about ₹${total} in total, budget ₹${p.budget}` });
      if (j.walkKm > p.maxWalk + 0.05) v.push({ type: 'walk', over: (j.walkKm - p.maxWalk) / Math.max(p.maxWalk, 0.1), text: `${j.walkKm.toFixed(1)} km walking, limit ${p.maxWalk}` });
      if (j.changes > p.maxChanges) v.push({ type: 'changes', over: (j.changes - p.maxChanges) / (p.maxChanges + 1), text: `${j.changes} changes, limit ${p.maxChanges}` });
      return v;
    }
    const effort = j => j.min + j.fare / RUPEES_PER_MIN + j.changes * BOARD_PENALTY + (j.early || 0);

    function journey(prep, dest, spend = 0) {
      const all = options(prep, dest).map(j => ({ ...j, issues: check(prep.p, j, spend) }));
      if (!all.length) return null;
      const bad = j => j.issues.reduce((a, i) => a + 1 + i.over, 0);
      all.sort((a, b) => bad(a) - bad(b) || effort(a) - effort(b));
      const best = all[0], uniq = [];
      for (const j of all.slice(1)) if (!j.issues.length && ![best, ...uniq].some(o => Math.abs(o.min - j.min) < 4 && Math.abs(o.fare - j.fare) < 6)) uniq.push(j);
      return { ...best, alternatives: uniq.slice(0, 2) };
    }

    function measure(js) {
      const t = js.map(j => j.min), felt = js.map(j => j.min + (j.early || 0)), f = js.map(j => j.fare), s = a => a.reduce((x, y) => x + y, 0);
      return { longest: Math.max(...t), shortest: Math.min(...t), total: s(t), average: s(t) / t.length, feltLongest: Math.max(...felt), feltAverage: s(felt) / felt.length, gap: Math.max(...t) - Math.min(...t), maxFare: Math.max(...f), totalFare: s(f),
        changes: s(js.map(j => j.changes)), walkKm: s(js.map(j => j.walkKm)), comfort: s(js.map(j => j.walkKm * 13 + j.changes * 10)) / js.length };
    }

    const venueObjs = osm.venues.map((v, i) => ({ id: i, name: v[0], cat: v[1], lat: v[2], lon: v[3], hours: v[4], addr: v[5], cuisine: v[6], wheelchair: v[7], site: v[8] }));
    const info = v => (v.hours ? 2 : 0) + (v.addr ? 1 : 0) + (v.site ? 1 : 0) + (v.wheelchair ? .5 : 0); // how much we know about a place
    function venuesNear(area, purpose, limit = 6) {
      const cats = PURPOSES[purpose].cats, found = [];
      for (const v of venueObjs) { if (!cats.includes(v.cat)) continue; const d = km(area, v); if (d <= 1.5) found.push({ ...v, km: d }); }
      found.sort((a, b) => (info(b) - b.km * 1.5) - (info(a) - a.km * 1.5));
      if (area.only) found.sort((a, b) => a.km - b.km); // the destination itself comes first
      return { count: found.length, list: mix(cats, found, limit) };
    }
    // Mix the categories so a hangout is not six cafés.
    function mix(cats, found, limit) {
      const groups = cats.map(c => found.filter(v => v.cat === c)), out = [];
      for (let i = 0; out.length < limit && groups.some(g => g[i]); i++) for (const g of groups) if (g[i] && out.length < limit) out.push(g[i]);
      return out;
    }
    /* An area can be fair while a café a kilometre away from its station is not. So for the areas we suggest, work out everyone's
       trip to each place too, and rank the places with the same rules as the areas. Places over someone's limit go last. */
    const LOOK = 24;
    function fairVenues(area, purpose, preps, spend, weights) {
      const { count, list } = venuesNear(area, purpose, area.only ? 6 : LOOK), cats = PURPOSES[purpose].cats;
      const rows = list.map(v => ({ area: v, journeys: preps.map(p => journey(p, venueObjs[v.id], spend)) })).filter(r => r.journeys.every(Boolean));
      if (!rows.length) return { count, list: list.slice(0, 6) };
      for (const r of rows) { r.m = measure(r.journeys); r.over = r.journeys.some(j => j.issues.length); }
      score(rows, weights); const worth = r => r.cost - info(r.area) / 120; // known opening hours are worth about a minute
      const ranked = rows.sort((a, b) => a.over - b.over || worth(a) - worth(b)).map(r => ({ ...r.area, journeys: r.journeys })), over = v => v.journeys.some(j => j.issues.length);
      if (area.only) return { count, list: list.map(v => ranked.find(r => r.id === v.id) || v) }; // you came for this beach or park: it stays first
      const chosen = mix(cats, ranked, 6), place = v => ranked.indexOf(v), lead = purpose === 'hangout' ? null : cats[0];
      return { count, list: chosen.sort((a, b) => over(a) - over(b) || (b.cat === lead) - (a.cat === lead) || place(a) - place(b)) };
    }

    // A train that gets you there 20 minutes early still costs you those 20 minutes, so the ranking counts them.
    /* What counts as equally bad: an extra hour, an extra Rs 150, or 60 points of walking and changes.
       Fixed amounts, so a far-off area can never change how two nearby areas compare. */
    // 'uneven' is the longest trip minus the shortest, so 16 and 17 minutes beats 18 and 0.
    // It counts most for two people (a gap of 20 minutes is as bad as an extra hour) and less in big groups, where someone always lives close.
    const WORTH = { longest: 60, average: 60, uneven: 60, fare: 150, comfort: 60, groupFare: 150 }, APART = 2.5, FEW = 4 / 60; // each place short of 'want' costs 4 minutes
    const SCALE = { longest: r => r.m.feltLongest, average: r => r.m.feltAverage, uneven: r => r.m.gap, fare: r => r.m.maxFare, comfort: r => r.m.comfort, groupFare: r => r.m.totalFare };

    /* Even trips are good, but not by sending everyone further. If another area is no slower for anybody, this one ranks behind it
       when it makes the longest trip over 3 minutes longer, or adds over 10 minutes a person.
       The second limit is dropped when two people would otherwise meet on one's doorstep: they share the trip instead. */
    const doorstep = r => r.journeys.length === 2 && r.m.shortest <= 5 && r.m.longest >= 15;
    function sensible(rows) {
      const byTotal = [...rows].sort((a, b) => a.m.total - b.m.total);
      byTotal.forEach((r, i) => { for (const b of byTotal.slice(0, i)) if (b.cost >= r.cost && (r.m.longest > b.m.longest + 3 || (!doorstep(b) && r.m.total > b.m.total + 10 * r.journeys.length)) && b.m.maxFare <= r.m.maxFare + 50 && (b.few || 0) <= (r.few || 0) && b.journeys.every((j, p) => j.min <= r.journeys[p].min + 1)) r.cost = b.cost + 1e-6; });
    }

    // Lower cost is better. Each factor is how much worse an area is than the best one, divided by WORTH.
    function score(rows, weights) {
      const sum = Object.values(weights).reduce((a, b) => a + b, 0) || 1;
      const span = {};
      for (const k in SCALE) { const v = rows.map(SCALE[k]); span[k] = Math.min(...v); }
      for (const r of rows) {
        r.parts = {}; r.cost = (r.few || 0) * FEW;
        for (const k in SCALE) { const x = (SCALE[k](r) - span[k]) / WORTH[k] / (k === 'groupFare' ? r.journeys.length : k === 'uneven' ? r.journeys.length / 6 : 1), w = (weights[k] || 0) / sum; r.parts[k] = { scaled: x, weight: w }; r.cost += w * x; }
      }
      if (weights.uneven) sensible(rows);
      for (const r of rows) r.score = Math.max(0, Math.round(100 * (1 - r.cost)));
      return rows.sort((a, b) => a.cost - b.cost || a.m.total - b.m.total);
    }

    const SHORT = 10; // how many areas are worked out in full
    /* Is area a clearly better than area b? Its longest trip is at least 3 minutes shorter, or its highest fare is at least Rs 30 lower
       and nobody travels over 3 minutes more. Rankings that ignore the longest trip need a gain worth 3 minutes in what they do count. */
    function clearly(a, b, weights) {
      if (!weights.uneven) return a.cost <= b.cost - 3 / 60;
      return a.m.longest <= b.m.longest - 3 || (a.m.maxFare <= b.m.maxFare - 30 && a.journeys.every((j, i) => j.min <= b.journeys[i].min + 3));
    }

    /* group: [{name, lat, lon, modes, maxTime, budget, maxWalk, maxChanges}]
     * opts:  {when: Date, purpose, spend, weights, keep: [area ids to always include]} */
    function recommend(group, opts) {
      const peak = isPeak(opts.when), spend = opts.spend || 0, weights = opts.weights || MODES.balanced.weights;
      const preps = group.map(p => prepare(p, peak, opts.when));
      const rows = [], skipped = { venues: [], unreachable: [] };
      // Beaches, parks and sights are compared as named destinations. Other activities compare the areas, plus any malls.
      const kind = PURPOSES[opts.purpose], areas = net.AREAS.filter(a => a.only ? a.only.includes(opts.purpose) : !kind.spots || kind.spots.includes(a.id));
      for (const area of areas) {
        const venues = venuesNear(area, opts.purpose);
        if (!venues.count) { skipped.venues.push(area.name); continue; }
        const js = preps.map(p => journey(p, area, spend));
        const stuck = group.filter((_, i) => !js[i]);
        if (stuck.length) { skipped.unreachable.push({ area: area.name, who: stuck.map(p => p.name) }); continue; }
        const issues = js.flatMap((j, i) => j.issues.map(x => ({ ...x, who: group[i].name, person: i })));
        rows.push({ area, journeys: js, m: measure(js), venues, issues, few: Math.max(0, (kind.want || 0) - venues.count) });
      }
      let ok = score(rows.filter(r => !r.issues.length), weights);
      const near = rows.filter(r => r.issues.length).sort((a, b) => a.issues.reduce((s, i) => s + 1 + i.over, 0) - b.issues.reduce((s, i) => s + 1 + i.over, 0));
      if (near.length) score(near.slice(), weights);

      /* So far each area is judged by its centre. People go to a place, so judge the most promising areas again by the trip to their
         fairest place. From here on r.journeys and r.m are for that place, and r.centre is the trip to the middle of the area. */
      const settle = r => {
        if (r.centre) return r;
        r.centre = r.journeys; r.venues = fairVenues(r.area, opts.purpose, preps, spend, weights); r.over = r.issues.length > 0;
        const v = r.venues.list[0]; if (!r.area.only && v.journeys) { r.place = v.id; r.journeys = v.journeys; r.m = measure(v.journeys); r.over = v.journeys.some(j => j.issues.length); }
        return r;
      };
      const today = ok[0], short = [...ok, ...near].slice(0, SHORT).map(settle), good = score(short.filter(r => !r.over), weights);
      // A near tie is no reason to change: the area whose centre is fairest stays first unless another is clearly better.
      if (today && !today.over && good[0] !== today && !clearly(good[0], today, weights)) good.splice(0, 0, ...good.splice(good.indexOf(today), 1));
      const rest = r => !short.includes(r), late = [...near.filter(r => !short.includes(r) || r.over), ...ok.filter(r => r.over)];
      ok = [...good, ...ok.filter(rest)]; near.length = 0; near.push(...late);
      // Best first, then the next best that is not next door, so the three are real alternatives.
      const top = []; for (const r of ok) if (top.length < 3 && top.every(t => km(t.area, r.area) >= APART)) top.push(r);
      for (const r of ok) if (top.length < 3 && !top.includes(r)) top.push(r);
      while (top.length < 3 && near.length) { const r = settle(near.shift()); top.push({ ...r, compromise: r.over }); }

      // Areas that already have votes stay on the list even if the ranking moves on.
      for (const id of opts.keep || []) if (!top.some(t => t.area.id === id)) { const r = rows.find(r => r.area.id === id); if (r) top.push({ ...settle(r), kept: true, compromise: r.over }); }

      for (const t of top) { settle(t); if (t.over) t.compromise = true; }

      let baselines = null;
      const pool = good.length ? good : short.length ? short : rows;
      if (pool.length) {
        const mid = { lat: group.reduce((a, p) => a + p.lat, 0) / group.length, lon: group.reduce((a, p) => a + p.lon, 0) / group.length };
        baselines = { midpoint: settle(rows.reduce((a, b) => km(mid, b.area) < km(mid, a.area) ? b : a)), fastest: pool.reduce((a, b) => b.m.total < a.m.total ? b : a), mid };
      }
      // Which limits do most of the blocking, for the "no perfect match" message.
      const tally = {};
      if (!ok.length) for (const r of rows) for (const i of r.issues) { const k = i.who + '|' + i.type; (tally[k] ||= { who: i.who, type: i.type, areas: 0 }).areas++; }
      return { top, feasible: ok.length, considered: areas.length, skipped, baselines, peak, when: opts.when, timetable: !!(preps[0] && preps[0].day), preps, conflicts: Object.values(tally).sort((a, b) => b.areas - a.areas), total: rows.length };
    }

    function toVenue(result, venue, spend = 0) { return result.preps.map(p => journey(p, venue, spend)); }
    function times(j, when) { if (j.leave != null) { const m = midnight(new Date(when.getTime() - ARRIVE_EARLY * 6e4)).getTime(); return { leave: new Date(m + j.leave * 6e4), arrive: new Date(m + (j.leave + j.min) * 6e4) }; } const arrive = new Date(when.getTime() - ARRIVE_EARLY * 6e4); return { leave: new Date(arrive.getTime() - j.min * 6e4), arrive }; }

    return { roadKm, recommend, journey, prepare, toVenue, venuesNear, times, home, measure, isPeak, stations: stationList, nodes, venue: id => venueObjs[id], lineById };
  }

  const api = { createEngine, MODES, PURPOSES, DEFAULTS, km, ARRIVE_EARLY };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MH = api;
})(typeof window !== 'undefined' ? window : globalThis);
