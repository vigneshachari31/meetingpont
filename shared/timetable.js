/* Looks up real departures. Times are minutes after midnight on the day of the meetup; the day before is negative.
 * Local trains have exact times. Metros mostly run "every N minutes", so those legs carry 'every' instead of a promise. */
(function (root) {
  const CHANGE = 3;      // minutes to change trains at the same station
  const LONGEST = 180;   // some outer lines have a train only every hour or two; past this, treat it as no train
  const DIRECT = 6;      // a direct train wins unless changing saves more than this
  const GROUP = { W: ['WR-'], C: ['CR-'], H: ['HR-'], T: ['TH-'], P: ['UR-'], M1: ['M1'], M2A: ['M2A'], M2B: ['M2B'], M7: ['M7', 'M9'], M3: ['M3'] };
  function createTimetable(data) {
    const runs = data.runs.map(r => Float32Array.from(r.split(' '), Number)), stops = new Map(data.stops.map((s, i) => [s, i])), pats = data.patterns.map(([g, ...s]) => ({ g, s, trips: [], every: [] }));
    for (const t of data.trips.split(';')) { const [p, days, r, at] = t.split(' ').map(Number); pats[p].trips.push([days, r, at]); }
    for (const [p, days, r, win] of data.every) pats[p].every.push([days, r, win]);
    const no = key => stops.get(data.same[key] || key);
    const groupOf = line => { for (const g in GROUP) if (GROUP[g].some(x => x.endsWith('-') ? line.id.startsWith(x) : line.id === x)) return g; return null; };
    const pairs = new Map(), W = 5;
    // Every departure from one station to another on the same line: [leaves, arrives, days, pattern, run] in a flat list.
    function pair(g, a, b) {
      const k = g + ' ' + a + ' ' + b; let hit = pairs.get(k); if (hit) return hit;
      const list = [], every = [];
      pats.forEach((p, pi) => {
        if (p.g !== g) return; const x = p.s.indexOf(a), y = p.s.indexOf(b); if (x < 0 || y <= x) return;
        for (const [days, r, at] of p.trips) list.push([at + runs[r][x], at + runs[r][y], days, pi, r]);
        for (const [days, r, win] of p.every) every.push({ days, pi, r, off: runs[r][x], ride: runs[r][y] - runs[r][x], win });
      });
      const most = Math.max(1, ...pats.filter(p => p.g === g).map(p => Math.abs(p.s.indexOf(b) - p.s.indexOf(a)) * (p.s.includes(a) && p.s.includes(b))));
      list.sort((m, n) => m[0] - n[0]); hit = { n: list.length, t: Float32Array.from(list.flat()), every, most }; pairs.set(k, hit); return hit;
    }
    const ymd = d => '' + d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0');
    /* The timetable for one calendar day. Trains after midnight can belong to the day before, so three service days are searched.
       Central Railway runs its Sunday service on listed holidays. Returns null outside the dates the timetable covers. */
    function day(date) {
      const base = new Date(date.getFullYear(), date.getMonth(), date.getDate());
      if (ymd(base) > data.until) return null;
      const days = [0, -1, 1].map(o => { const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + o), bit = 1 << d.getDay(); return { shift: o * 1440, bit, central: data.holidays.includes(ymd(d)) ? 1 : bit }; });
      const memo = new Map();
      const bitFor = (d, g) => 'CHTP'.includes(g) ? d.central : d.bit;
      const pack = (h, i, shift) => ({ dep: h.t[i * W] + shift, arr: h.t[i * W + 1] + shift, wait: 0, pat: h.t[i * W + 3], run: h.t[i * W + 4] });
      // Last departure that arrives by t.
      function before(g, a, b, t) {
        const h = pair(g, a, b); let best = null;
        for (const d of days) {
          const x = t - d.shift, bit = bitFor(d, g); let lo = 0, hi = h.n;
          while (lo < hi) { const m = (lo + hi) >> 1; if (h.t[m * W] <= x) lo = m + 1; else hi = m; }
          for (let i = lo - 1; i >= 0; i--) if (h.t[i * W + 2] & bit && h.t[i * W + 1] <= x) { if (!best || h.t[i * W] + d.shift > best.dep) best = pack(h, i, d.shift); break; }
          for (const e of h.every) if (e.days & bit) for (const [from, to, gap] of e.win) { const dep = Math.min(x - e.ride, to + e.off); if (dep >= from + e.off + gap / 2 && (!best || dep + d.shift > best.dep)) best = { dep: dep + d.shift, arr: dep + e.ride + d.shift, wait: gap / 2, every: gap, pat: e.pi, run: e.r }; }
        }
        return best;
      }
      // First arrival leaving at t or later.
      function after(g, a, b, t) {
        const h = pair(g, a, b); let best = null;
        for (const d of days) {
          const x = t - d.shift, bit = bitFor(d, g); let lo = 0, hi = h.n;
          while (lo < hi) { const m = (lo + hi) >> 1; if (h.t[m * W] < x) lo = m + 1; else hi = m; }
          for (let i = lo; i < h.n && (!best || h.t[i * W] + d.shift < best.arr); i++) if (h.t[i * W + 2] & bit && (!best || h.t[i * W + 1] + d.shift < best.arr)) best = pack(h, i, d.shift);
          for (const e of h.every) if (e.days & bit) for (const [from, to, gap] of e.win) { const dep = Math.max(x + gap / 2, from + e.off + gap / 2); if (dep <= to + e.off && (!best || dep + e.ride + d.shift < best.arr)) best = { dep: dep + d.shift, arr: dep + e.ride + d.shift, wait: gap / 2, every: gap, pat: e.pi, run: e.r }; }
        }
        return best;
      }
      const lead = r => r.dep - r.wait; // when to be on the platform
      /* path: stations along one line, first to last. Direct train, or one change on the way when that is clearly better. */
      function ride(g, path, t, back) {
        const a = path[0], b = path[path.length - 1], one = back ? before(g, a, b, t) : after(g, a, b, t); let best = one ? [one] : null;
        const good = r => back ? lead(r[0]) : -r[r.length - 1].arr;
        if (path.length > 2) for (const m of new Set(path.slice(1, -1))) {
          if (m === a || m === b) continue; let two = null;
          if (back) { const y = before(g, m, b, t), x = y && before(g, a, m, lead(y) - CHANGE); if (x) two = [x, y]; }
          else { const x = after(g, a, m, t), y = x && after(g, m, b, x.arr + CHANGE); if (y) two = [x, y]; }
          if (two && lead(two[1]) - two[0].arr <= LONGEST && (!best || good(two) > good(best) + (best.length === 1 ? DIRECT : 0))) best = two.map((r, i) => ({ ...r, ends: i ? [m, b] : [a, m] }));
        }
        return best && best.map(r => ({ ends: [a, b], ...r }));
      }
      /* parts: [{ min }] for walks and road legs, [{ g, path }] for train rides. Returns the same list with times, or null when no train fits.
         anyGap: no limit on the wait at the start, for finding the last train of the night.
         back: leave as late as possible and arrive by t. Otherwise leave at t and arrive as early as possible. */
      function plan(parts, t, back, anyGap) {
        const order = parts.map((p, i) => i), out = []; let free = anyGap; if (back) order.reverse();
        for (const i of order) {
          const p = parts[i];
          if (!p.g) { t += back ? -p.min : p.min; out[i] = p; continue; }
          const k = back + p.g + p.path.join() + '@' + Math.round(t * 100); let r = memo.get(k);
          if (r === undefined) { r = ride(p.g, p.path, t, back); if (memo.size > 40000) memo.clear(); memo.set(k, r); }
          if (!r) return null;
          const gap = back ? t - r[r.length - 1].arr : lead(r[0]) - t; if (gap > LONGEST && !free) return null; free = false;
          out[i] = { rides: r }; t = back ? lead(r[0]) : r[r.length - 1].arr;
        }
        return { parts: out, end: t };
      }
      return { plan };
    }
    // Stations a ride calls at, in order, whether it runs past any, and where that train is going.
    function calls(r) { const { g, s } = pats[r.pat], at = s.slice(s.indexOf(r.ends[0]), s.indexOf(r.ends[1]) + 1); return { stops: at.map(k => data.stops[k]), skips: at.some((k, i) => i && pair(g, at[i - 1], k).most > 1), towards: data.stops[s[s.length - 1]] }; }
    return { day, no, groupOf, calls, until: data.until, typical: data.typical, alias: k => data.same[k] || k };
  }
  const api = { createTimetable };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MH_TIMETABLE = api;
})(typeof window !== 'undefined' ? window : globalThis);
