/* Talks to the room server. No page code here. A room joined while logged in is kept in the account (r.saved), so no key is left in the browser. */
window.MH_ROOM = function (E) {
  const store = { get: c => { try { return localStorage.getItem('mh-room-' + c); } catch { return null; } }, set: (c, t) => { try { t ? localStorage.setItem('mh-room-' + c, t) : localStorage.removeItem('mh-room-' + c); } catch {} } };
  let token = null;
  async function call(method, url, body) {
    let r; try { r = await fetch('/api/' + url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body && JSON.stringify(body) }); }
    catch { throw Object.assign(new Error('Cannot reach the room. Check your connection.'), { status: 0 }); }
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) throw Object.assign(new Error(j && j.error || 'Shared rooms are not working right now. Please try again'), { status: r.status });
    return j;
  }
  // The server sends stations and lines as ids. Put the real objects back.
  const node = x => typeof x === 'number' ? E.nodes[x] : x;
  function journey(j) {
    if (!j) return null;
    j.legs = j.legs.map(l => { if (l.type !== 'ride') return { ...l, from: node(l.from), to: node(l.to) }; const stops = l.stops.map(node); return { ...l, line: E.lineById[l.line], stops, from: stops[0], to: stops[stops.length - 1] }; });
    return j;
  }
  function hydrate(v) {
    if (v.res) for (const t of v.res.top) { t.journeys = t.journeys.map(journey); for (const x of t.venues.list) x.journeys = x.journeys && x.journeys.map(journey); }
    return v;
  }
  return {
    info: () => call('GET', 'info'),
    async create(body) { token = null; const r = await call('POST', 'rooms', body); if (!r.saved) store.set(r.code, r.token); return r.code; },
    async join(code, body) { token = null; const r = await call('POST', `rooms/${code}/join`, body); if (!r.saved) store.set(code, r.token); },
    async view(code) { token = store.get(code); return hydrate(await call('GET', 'rooms/' + code)); },
    put: (code, what, body) => call('PUT', `rooms/${code}/${what}`, body),
    async remove(code, id) { await call('DELETE', `rooms/${code}/people/${id}`); if (id === 'me') store.set(code, null); },
    async destroy(code) { await call('DELETE', 'rooms/' + code); store.set(code, null); },
    listen(code, f) { const s = new EventSource(`/api/rooms/${code}/events`); s.onmessage = e => f(+e.data); return s; },
  };
};
