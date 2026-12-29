const test = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), os = require('os'), path = require('path');
const { DatabaseSync } = require('node:sqlite'), { createServer } = require('../serve.cjs'), { createRooms } = require('../server/rooms.cjs'), osm = require('../js/data/osm.js');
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
  const { a, b, see } = await room(), p = at('Panvel'), s = JSON.stringify(await see(a.token));
  assert.ok(!s.includes(String(p.lat)) && !s.includes('"mid"') && !/\b654\b/.test(s) && !s.includes('Panvel"') && !s.includes('"token"'));
  const v = await see(a.token), i = v.res.groupIds.indexOf(b.id);
  for (const t of v.res.top) { assert.equal(t.journeys[i].legs.length, 0); for (const x of t.venues.list) assert.equal(x.journeys[i].legs.length, 0); }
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
  await call('PUT', `rooms/${c}/plan`, a.token, { purpose: 'movie', mode: 'custom', weights: { longest: 0.2, average: 0.1, fare: 0.7, comfort: 0 } });
  await call('PUT', `rooms/${c}/me`, b.token, { modes: { metro: false, bike: true }, maxWalk: 0.8, hidden: false });
  await call('PUT', `rooms/${c}/vote`, b.token, { choice: { area: 'dadar' } });
  await call('PUT', `rooms/${c}/final`, a.token, { choice: { area: 'dadar' } });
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
  for (const f of ['/', '/js/app.js', '/js/map.js']) assert.ok(!/<[a-z][^<>]*\son[a-z]+="/.test(await (await fetch(base + f)).text()), 'inline handlers would be blocked: ' + f);
  for (const f of ['/data/meethalfway.db', '/serve.cjs', '/server/db.cjs', '/.git/config', '/js/%2e%2e/serve.cjs']) assert.equal((await fetch(base + f)).status, 404, f);
});
test('bad input gets a clear answer, and flooding is stopped', async () => {
  assert.equal((await call('POST', 'rooms', null, { name: 'A', plan: null, details: null })).status, 201);
  const s = createServer({ file: path.join(path.dirname(file), 'limit.db'), limits: { create: [2, 6e4], join: [9, 6e4], other: [99, 6e4], tabs: 1 } }); await new Promise(r => s.listen(0, '127.0.0.1', r));
  const make = () => fetch(`http://127.0.0.1:${s.address().port}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"name":"A"}' }).then(r => r.status);
  assert.deepEqual([await make(), await make(), await make()], [201, 201, 429]); s.closeAllConnections(); s.close(); s.rooms.close();
});
