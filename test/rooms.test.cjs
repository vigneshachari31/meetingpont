const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { DatabaseSync } = require('node:sqlite'), { createServer } = require('../backend/server.cjs'), { createRooms } = require('../backend/rooms.cjs'), osm = require('../shared/data/osm.js');
const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'mh-')), 'rooms.db');
let server, base;
test.before(async () => { server = createServer({ file }); await new Promise(r => server.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${server.address().port}`; });
test.after(() => { server.closeAllConnections(); server.close(); server.rooms.close(); });
const call = async (method, url, token, body) => { const r = await fetch(base + '/api/' + url, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const at = k => { const s = osm.stations['rail:' + k]; return { place: s[0], lat: s[1], lon: s[2] }; };
const plan = { date: '2027-01-03', time: '15:00', purpose: 'hangout', hours: 3, spend: 300, mode: 'balanced' };
async function room() {
  const a = (await call('POST', 'rooms', null, { name: 'Aarav', title: 'Reunion', plan, details: at('Borivali') })).body;
  const b = (await call('POST', `rooms/${a.code}/join`, null, { name: 'Meera' })).body;
  await call('PUT', `rooms/${a.code}/me`, b.token, { ...at('Panvel'), maxTime: 120, budget: 654 });
  return { c: a.code, a, b, see: async t => (await call('GET', `rooms/${a.code}`, t)).body };
}

test('two people joining by link get a shared top 3', async () => {
  const { a, b, see } = await room(), va = await see(a.token), vb = await see(b.token);
  assert.equal(va.res.top.length, 3); assert.deepEqual(va.res.top.map(t => t.area.id), vb.res.top.map(t => t.area.id));
  assert.ok(va.organiser && !vb.organiser);
});
test('a hidden start never reaches anyone else', async () => {
  const { a, b, see } = await room(), p = at('Panvel');
  // The viewer's own directions can name a train to Panvel or a 10:54 departure, so only everything else is searched.
  const seen = await see(a.token), own = seen.res.groupIds.indexOf(a.id); for (const t of seen.res.top) for (const x of [t, ...t.venues.list]) x.journeys[own].legs = []; const s = JSON.stringify(seen);
  assert.ok(!s.includes(String(p.lat)) && !s.includes('"mid"') && !/\b654\b/.test(s) && !s.includes('Panvel"') && !s.includes('"token"'));
  const v = await see(a.token), i = v.res.groupIds.indexOf(b.id);
  for (const t of v.res.top) { assert.equal(t.journeys[i].legs.length, 0); assert.ok(!('leave' in t.journeys[i]) && !('early' in t.journeys[i])); for (const x of t.venues.list) assert.equal(x.journeys[i].legs.length, 0); }
  assert.ok((await see(b.token)).res.top[0].journeys[i].legs.length > 0);
});
test('someone can choose to show their start', async () => {
  const { c, a, b, see } = await room(); await call('PUT', `rooms/${c}/me`, b.token, { hidden: false });
  assert.equal((await see(a.token)).people.find(p => p.id === b.id).place, 'Panvel');
});
test('people outside the room see names only', async () => {
  const { see } = await room(), v = await see(); assert.equal(v.joined, false); assert.deepEqual(v.names, ['Aarav', 'Meera']); assert.ok(!v.res && !v.people);
});
test('votes can change, and voted areas stay listed', async () => {
  const { c, a, b, see } = await room();
  await call('PUT', `rooms/${c}/vote`, b.token, { choice: { area: 'mulund' } });
  await call('PUT', `rooms/${c}/vote`, b.token, { choice: { area: 'colaba' } });
  const v = await see(a.token); assert.equal(v.people.find(p => p.id === b.id).vote.area, 'colaba');
  assert.ok(v.res.top.some(t => t.area.id === 'colaba')); assert.ok(!v.res.top.slice(3).some(t => t.area.id === 'mulund'));
});
test('only the organiser changes the plan, finalises and removes people', async () => {
  const { c, a, b, see } = await room(), choice = { area: 'dadar' };
  assert.equal((await call('PUT', `rooms/${c}/plan`, b.token, { purpose: 'movie' })).status, 403);
  assert.equal((await call('PUT', `rooms/${c}/final`, b.token, { choice })).status, 403);
  assert.equal((await call('DELETE', `rooms/${c}/people/${a.id}`, b.token)).status, 403);
  assert.equal((await call('PUT', `rooms/${c}/final`, a.token, { choice })).status, 200);
  assert.equal((await call('PUT', `rooms/${c}/vote`, b.token, { choice })).status, 409);
  await call('PUT', `rooms/${c}/final`, a.token, { choice: null });
  assert.equal((await call('PUT', `rooms/${c}/vote`, b.token, { choice })).status, 200);
  await call('DELETE', `rooms/${c}/people/${b.id}`, a.token);
  assert.equal((await see(b.token)).joined, false);
});
test('organiser leaving hands the room over', async () => {
  const { c, a, b, see } = await room(); await call('DELETE', `rooms/${c}/people/me`, a.token); assert.equal((await see(b.token)).organiser, true);
});
test('bad input is refused', async () => {
  const { c, b } = await room();
  assert.equal((await call('GET', 'rooms/NOPE')).status, 404);
  assert.equal((await call('POST', `rooms/${c}/join`, null, { name: ' meera ' })).status, 409);
  assert.equal((await call('PUT', `rooms/${c}/me`, 'wrong', {})).status, 401);
  assert.equal((await call('PUT', `rooms/${c}/me`, b.token, { lat: 28.6, lon: 77.2 })).status, 400);
  assert.equal((await call('PUT', `rooms/${c}/vote`, b.token, { choice: { area: 'atlantis' } })).status, 400);
  assert.equal((await fetch(base + '/server/rooms.cjs')).status, 404); assert.equal((await fetch(base + '/data/meethalfway.db')).status, 404);
  assert.equal((await fetch(base + '/js/%2e%2e/data/meethalfway.db')).status, 404);
});
test('others are told when something changes', async () => {
  const { c, b } = await room(), r = await fetch(`${base}/api/rooms/${c}/events`), rd = r.body.getReader(), dec = new TextDecoder();
  const first = dec.decode((await rd.read()).value); await call('PUT', `rooms/${c}/vote`, b.token, { choice: { area: 'dadar' } });
  const second = dec.decode((await rd.read()).value); assert.match(first, /data: \d+/); assert.notEqual(first, second); await rd.cancel();
});
test('rooms survive a restart with every detail intact', async () => {
  const { c, a, b, see } = await room();
  await call('PUT', `rooms/${c}/plan`, a.token, { purpose: 'movie', mode: 'custom', weights: { longest: 0.2, average: 0.1, uneven: 0.35, fare: 0.35, comfort: 0 } });
  await call('PUT', `rooms/${c}/me`, b.token, { modes: { metro: false, bike: true }, maxWalk: 0.8, hidden: false });
  await call('PUT', `rooms/${c}/vote`, b.token, { choice: { area: 'dadar' } });
  await call('PUT', `rooms/${c}/final`, a.token, { choice: { area: 'dadar' } });
  assert.equal((await see(b.token)).plan.weights.uneven, 0.35);
  const before = await see(b.token), again = createRooms(file), after = JSON.parse(JSON.stringify(again.view(c, b.token)));
  again.close(); assert.deepEqual(after, before);
});
test('removing people and rooms leaves nothing behind in the database', async () => {
  const { c, a, b } = await room(); await call('PUT', `rooms/${c}/vote`, b.token, { choice: { area: 'dadar' } });
  const db = new DatabaseSync(file), n = (sql, x) => db.prepare(sql).get(x).n;
  await call('DELETE', `rooms/${c}/people/${b.id}`, a.token);
  assert.equal(n('SELECT COUNT(*) n FROM people WHERE id = ?', b.id), 0); assert.equal(n('SELECT COUNT(*) n FROM votes WHERE person_id = ?', b.id), 0);
  await call('DELETE', `rooms/${c}/people/me`, a.token);
  assert.equal(n('SELECT COUNT(*) n FROM rooms WHERE code = ?', c), 0); assert.equal(n('SELECT COUNT(*) n FROM people WHERE room_code = ?', c), 0); db.close();
});
test('rooms untouched for over 30 days are deleted at startup', async () => {
  const { c, a } = await room(), db = new DatabaseSync(file); db.prepare('UPDATE rooms SET updated_at = ? WHERE code = ?').run(Date.now() - 31 * 864e5, c); db.close();
  createRooms(file).close(); assert.equal((await call('GET', `rooms/${c}`, a.token)).status, 404);
});
test('odd names are stored as plain text, not run as SQL', async () => {
  const a = (await call('POST', 'rooms', null, { name: "x'); DROP TABLE votes;--", plan })).body;
  const v = (await call('GET', `rooms/${a.code}`, a.token)).body; assert.equal(v.me.name, "x'); DROP TABLE votes;--");
  assert.equal((await call('PUT', `rooms/${a.code}/vote`, a.token, { choice: { area: 'dadar' } })).status, 200);
});
test('pages carry the browser safety headers and private files stay private', async () => {
  const h = (await fetch(base + '/')).headers, csp = h.get('content-security-policy');
  assert.ok(csp.includes("default-src 'none'") && csp.includes("frame-ancestors 'none'") && !/script-src[^;]*unsafe/.test(csp)); assert.equal(h.get('x-content-type-options'), 'nosniff');
  for (const f of ['/', '/plan', '/about', '/contact', '/privacy', '/terms', '/login', '/account', '/js/app.js', '/js/map.js', '/js/account.js', '/js/me.js', '/js/site.js', '/js/places.js', '/js/card.js']) assert.ok(!/<[a-z][^<>]*\son[a-z]+="/.test(await (await fetch(base + f)).text()), 'inline handlers would be blocked: ' + f);
  for (const f of ['/data/meethalfway.db', '/serve.cjs', '/.env', '/.env.example', '/pages/_frame.html', '/pages/home.html', '/server/accounts.cjs', '/server/db.cjs', '/.git/config', '/js/%2e%2e/serve.cjs', '/backend/server.cjs', '/backend/rooms.cjs', '/frontend/pages/home.html', '/frontend/index.html', '/docs/HOSTING.md', '/shared/%2e%2e/backend/server.cjs', '/shared/../.env', '/shared/%2e%2e/data/meethalfway.db', '/package.json']) assert.equal((await fetch(base + f)).status, 404, f);
});
test('bad input gets a clear answer, and flooding is stopped', async () => {
  assert.equal((await call('POST', 'rooms', null, { name: 'A', plan: null, details: null })).status, 201);
  const s = createServer({ file: path.join(path.dirname(file), 'limit.db'), limits: { create: [2, 6e4], join: [9, 6e4], other: [99, 6e4], tabs: 1 } }); await new Promise(r => s.listen(0, '127.0.0.1', r));
  const make = () => fetch(`http://127.0.0.1:${s.address().port}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"A"}' }).then(r => r.status);
  assert.deepEqual([await make(), await make(), await make()], [201, 201, 429]); s.closeAllConnections(); s.close(); s.rooms.close();
});
test('what friends receive about a hidden start depends only on the rough zone', async () => {
  const { c, a, b, see } = await room(), strip = v => JSON.stringify({ ...v, version: 0 }), own = new Set(), vp = at('Vile Parle');
  const put = body => call('PUT', `rooms/${c}/me`, b.token, body), spots = [[0, 0], [.006, .004], [-.005, .008], [.004, -.007]].map(([x, y]) => [vp.lat + x, vp.lon + y]);
  // The friend also tries to dig: they move their own start, change the activity and vote for other places.
  const tricks = [['me', at('Virar')], ['me', at('Panvel')], ['me', at('Churchgate')], ['plan', { purpose: 'beach' }], ['plan', { purpose: 'movie' }], ['vote', { choice: { area: 'colaba' } }], ['vote', { choice: { area: 'thane' } }]];
  for (const [what, body] of tricks) {
    await call('PUT', `rooms/${c}/${what}`, a.token, body); const seen = new Set();
    for (const [lat, lon] of spots) { await put({ lat, lon, place: 'Secret ' + lat }); seen.add(strip(await see(a.token))); own.add(JSON.stringify((await see(b.token)).res.top.map(t => t.journeys))); }
    assert.equal(seen.size, 1, 'a friend could tell the spots apart after ' + what);
  }
  assert.ok(own.size > tricks.length, 'own trips should follow the real start');
  await put({ hidden: false }); assert.ok(strip(await see(a.token)).includes('Secret ')); // shown on purpose
});
test('group totals always match the trips a person can see', async () => {
  const { a, b, see } = await room();
  for (const t of [a.token, b.token]) for (const r of (await see(t)).res.top) { assert.equal(r.m.longest, Math.max(...r.journeys.map(j => j.min))); assert.equal(r.m.totalFare, r.journeys.reduce((x, j) => x + j.fare, 0)); }
});
test('starts are stored to about 100 metres only', async () => {
  const { b } = await room(), a = (await call('POST', 'rooms', null, { name: 'A', plan, details: { lat: 19.1234567, lon: 72.8765432, place: 'Home' } })).body, db = new DatabaseSync(file);
  assert.deepEqual({ ...db.prepare('SELECT lat, lon FROM people WHERE id = ?').get(a.id) }, { lat: 19.123, lon: 72.877 }); db.close(); assert.ok(b);
});
test('only the organiser can delete the whole room, and everything goes', async () => {
  const { c, a, b } = await room(); assert.equal((await call('DELETE', `rooms/${c}`, b.token)).status, 403); assert.equal((await call('DELETE', `rooms/${c}`)).status, 401);
  assert.equal((await call('DELETE', `rooms/${c}`, a.token)).status, 200); assert.equal((await call('GET', `rooms/${c}`, b.token)).status, 404);
  const db = new DatabaseSync(file); assert.equal(db.prepare('SELECT COUNT(*) n FROM people WHERE room_code = ?').get(c).n, 0); db.close();
});
test('rooms go 2 days after the meetup, but not while in use or before it', async () => {
  const day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), db = new DatabaseSync(file), set = (c, date, idle) => db.prepare('UPDATE rooms SET meet_date = ?, updated_at = ? WHERE code = ?').run(date, Date.now() - idle * 864e5, c);
  const [over, busy, soon, yesterday] = await Promise.all([1, 2, 3, 4].map(() => room()));
  set(over.c, day(-4), 5); set(busy.c, day(-4), 0); set(soon.c, day(6), 20); set(yesterday.c, day(-1), 5); db.close();
  const again = createRooms(file); again.close(); const left = async r => (await call('GET', `rooms/${r.c}`, r.a.token)).status;
  assert.deepEqual([await left(over), await left(busy), await left(soon), await left(yesterday)], [404, 200, 200, 200]);
});
test('behind a proxy: visitors are told apart, faked addresses are ignored, and http moves to https', async () => {
  const { clientIp } = require('../backend/server.cjs'), ip = (xff, n, sock = '10.0.0.1') => clientIp({ headers: xff ? { 'x-forwarded-for': xff } : {}, socket: { remoteAddress: sock } }, n);
  assert.equal(ip('1.1.1.1', 0), '10.0.0.1'); assert.equal(ip('6.6.6.6, 1.1.1.1', 1), '1.1.1.1'); assert.equal(ip('6.6.6.6, 1.1.1.1, 9.9.9.9', 2), '1.1.1.1'); assert.equal(ip('', 1), '10.0.0.1');
  assert.equal(ip('2401:4900:1:2:aaaa::1', 1), ip('2401:4900:1:2:bbbb::2', 1)); assert.notEqual(ip('2401:4900:1:2::1', 1), ip('2401:4900:1:3::1', 1)); assert.equal(ip('', 0, '::ffff:5.6.7.8'), '5.6.7.8');
  const s = createServer({ file: path.join(path.dirname(file), 'proxy.db'), limits: { create: [1, 6e4] }, proxies: 1, contact: 'hello@example.com' }); await new Promise(r => s.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${s.address().port}`, make = xff => fetch(at + '/api/rooms', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': xff }, body: '{"name":"A"}' }).then(r => r.status);
  assert.deepEqual([await make('1.1.1.1'), await make('6.6.6.6, 1.1.1.1'), await make('2.2.2.2')], [201, 429, 201]);
  const go = await fetch(at + '/plan?room=ABC', { redirect: 'manual', headers: { 'X-Forwarded-Proto': 'http' } }); assert.equal(go.status, 308); assert.ok(/^https:.*room=ABC$/.test(go.headers.get('location')));
  const safe = await fetch(at + '/plan?room=ABC', { headers: { 'X-Forwarded-Proto': 'https' } }); assert.ok(safe.headers.get('strict-transport-security')); assert.equal(safe.headers.get('x-robots-tag'), 'noindex');
  assert.equal((await fetch(at + '/healthz', { headers: { 'X-Forwarded-Proto': 'http' } })).status, 200); assert.equal((await (await fetch(at + '/api/info')).json()).contact, 'hello@example.com');
  s.closeAllConnections(); s.close(); s.rooms.close();
});
test('files are sent compressed, and not again when unchanged', async () => {
  const raw = require('fs').readFileSync(path.join(__dirname, '../shared/data/roads.js'), 'utf8');
  for (const how of ['br', 'gzip', 'identity']) { const r = await fetch(base + '/shared/data/roads.js', { headers: { 'Accept-Encoding': how } }); assert.equal(r.headers.get('content-encoding'), how === 'identity' ? null : how); assert.equal(await r.text(), raw); if (how === 'br') assert.ok(+r.headers.get('content-length') < raw.length * 0.8); }
  const tag = (await fetch(base + '/')).headers.get('etag'); assert.equal((await fetch(base + '/', { headers: { 'If-None-Match': tag } })).status, 304);
  assert.equal((await fetch(base + '/privacy')).status, 200); assert.equal((await fetch(base + '/', { method: 'POST' })).status, 405);
});
