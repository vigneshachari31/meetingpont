/* Login and accounts: node --test test/accounts.test.cjs */
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), net = require('net'), { DatabaseSync } = require('node:sqlite');
const { createServer } = require('../backend/server.cjs'), { createRooms } = require('../backend/rooms.cjs'), { createAccounts } = require('../backend/accounts.cjs'), fakeGoogle = require('./fake-google.cjs');
const osm = require('../shared/data/osm.js'), at = s => { const x = osm.stations['rail:' + s]; return { place: x[0], lat: x[1], lon: x[2] }; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mh-acc-')), file = path.join(dir, 'a.db'); let g, server, base;
const freePort = () => new Promise(ok => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => ok(p)); }); });
const plan = { date: new Date(Date.now() + 5 * 864e5).toISOString().slice(0, 10), time: '15:00', purpose: 'hangout', hours: 2, spend: 200 };

test.before(async () => { g = await fakeGoogle('app', 'shh'); const port = await freePort(); base = `http://127.0.0.1:${port}`; server = createServer({ file, base, google: { id: 'app', secret: 'shh', endpoints: g.endpoints }, limits: { auth: [999, 6e4], create: [999, 6e4], join: [999, 6e4] } }); await new Promise(r => server.listen(port, '127.0.0.1', r)); });
test.after(() => { g.close(); server.closeAllConnections(); server.close(); server.rooms.close(); fs.rmSync(dir, { recursive: true, force: true }); });

const get = (url, cookie) => fetch(url.startsWith('http') ? url : base + url, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
const jar = r => r.headers.getSetCookie().map(c => c.split(';')[0]).filter(c => !c.endsWith('=')).join('; ');
async function login(who, next = '') { g.who = who; const a = await get('/auth/google' + next), b = await get(a.headers.get('location')), c = await get(b.headers.get('location'), jar(a)); return { cookie: jar(c), to: c.headers.get('location'), raw: c.headers.getSetCookie() }; }
async function call(method, url, cookie, body, more = {}) { const r = await fetch(base + '/api/' + url, { method, headers: { ...(cookie ? { Cookie: cookie } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), ...more }, body: body && JSON.stringify(body) }); return { status: r.status, body: await r.json(), set: r.headers.getSetCookie() }; }
const asha = { sub: 'g-asha', given_name: 'Asha', email: 'asha@example.com' }, bilal = { sub: 'g-bilal', given_name: 'Bilal', email: 'bilal@example.com' };
const key = t => ({ Authorization: 'Bearer ' + t });

test('login works, keeps the page you came from, and the same person gets the same account', async () => {
  const a = await login(asha, '?next=' + encodeURIComponent('/plan?room=ABCD')); assert.equal(a.to, '/plan?room=ABCD');
  const s = a.raw.find(c => c.startsWith('mh=')); assert.ok(/HttpOnly/.test(s) && /SameSite=Lax/.test(s) && /Path=\//.test(s));
  const me = (await call('GET', 'account', a.cookie)).body; assert.deepEqual(me.user, { name: 'Asha', email: 'asha@example.com', password: false });
  await call('PUT', 'account/places', a.cookie, { list: [{ name: 'Home', ...at('Malad') }] });
  assert.equal((await call('GET', 'account', (await login(asha)).cookie)).body.places.length, 1); assert.equal((await call('GET', 'account', (await login(bilal)).cookie)).body.places.length, 0);
  assert.equal((await call('GET', 'account')).body.user, null);
});
test('login never sends people to another website', async () => {
  for (const next of ['https://evil.example', '//evil.example', '/\\evil.example', '/%09/evil.example', 'javascript:alert(1)', '/\t/evil.example', '/auth/google']) { const { to } = await login(asha, '?next=' + encodeURIComponent(next)); assert.equal(new URL(to, base).origin, base, next); assert.ok(!to.startsWith('//') && !to.startsWith('/auth'), next); }
});
test('a forged, reused or mismatched sign-in is refused', async () => {
  g.who = asha; const a = await get('/auth/google'), back = (await get(a.headers.get('location'))).headers.get('location');
  assert.equal((await get(back)).headers.get('location'), '/login?problem=expired'); // another browser
  assert.equal((await get(back.replace(/state=.*/, 'state=wrong'), jar(a))).headers.get('location'), '/login?problem=expired');
  assert.equal((await get(back, jar(a))).headers.get('location'), '/account'); assert.equal((await get(back, jar(a))).headers.get('location'), '/login?problem=failed'); // code used twice
  const quiet = console.error; console.error = () => {};
  for (const bad of [{ aud: 'other-app' }, { iss: 'https://evil.example' }, { nonce: 'old' }, { exp: 1 }, { sub: '' }]) { g.bad = bad; const r = await login(asha); assert.equal(r.to, '/login?problem=failed', JSON.stringify(bad)); assert.equal(r.cookie, ''); }
  g.bad = null; console.error = quiet; assert.equal((await get('/auth/google/callback?error=access_denied')).headers.get('location'), '/login?problem=cancelled');
});
test('sign-in is offered only when set up, and only on the right address', async () => {
  assert.equal((await call('GET', 'account')).body.google, true);
  const s = createServer({ file: path.join(dir, 'off.db') }); await new Promise(r => s.listen(0, '127.0.0.1', r)); const off = `http://127.0.0.1:${s.address().port}`;
  assert.deepEqual(await (await fetch(off + '/api/account')).json(), { login: true, google: false, user: null }); assert.equal((await get(off + '/auth/google')).headers.get('location'), '/login?problem=off'); s.closeAllConnections(); s.close(); s.rooms.close();
});
test('on https the cookies are locked to the site', async () => {
  const s = createServer({ file: path.join(dir, 'https.db'), base: 'https://meet.example', google: { id: 'app', secret: 'shh', endpoints: g.endpoints }, proxies: 1 }); await new Promise(r => s.listen(0, '127.0.0.1', r));
  const c = await new Promise(ok => require('http').get({ port: s.address().port, host: '127.0.0.1', path: '/auth/google', headers: { Host: 'meet.example', 'X-Forwarded-Proto': 'https' } }, r => ok(r.headers['set-cookie'][0])));
  assert.ok(c.startsWith('__Host-mh-google=') && /; Secure/.test(c) && /HttpOnly/.test(c)); s.closeAllConnections(); s.close(); s.rooms.close();
});
test('another website cannot act for a signed-in person', async () => {
  const { cookie } = await login(asha), evil = { Origin: 'https://evil.example' };
  for (const [m, u, b] of [['DELETE', 'account'], ['PUT', 'account/places', { list: [] }], ['POST', 'account/logout', {}], ['POST', 'rooms', { name: 'X' }]]) assert.equal((await call(m, u, cookie, b, evil)).status, 403, u);
  assert.equal((await call('PUT', 'account/places', cookie, { list: [] }, { Origin: 'null' })).status, 403); assert.equal((await call('PUT', 'account/places', cookie, { list: [] }, { Origin: base })).status, 200);
});
const PW = 'tawa pulao 9 local', mail = async (what, body, more) => { const r = await call('POST', 'account/' + what, null, body, more); return { ...r, cookie: r.set.map(c => c.split(';')[0]).join('; ') }; };
test('email accounts: sign up, log in, and the password is never kept', async () => {
  const a = await mail('signup', { name: 'Ishaan', email: ' Ishaan@Example.com ', password: PW }); assert.equal(a.status, 200); assert.ok(/HttpOnly/.test(a.set[0]) && /SameSite=Lax/.test(a.set[0]));
  assert.deepEqual((await call('GET', 'account', a.cookie)).body.user, { name: 'Ishaan', email: 'ishaan@example.com', password: true });
  const b = await mail('login', { email: 'ISHAAN@example.com', password: PW }); assert.equal(b.status, 200); assert.notEqual(b.cookie, a.cookie);
  const no = [await mail('login', { email: 'ishaan@example.com', password: PW + '!' }), await mail('login', { email: 'nobody@example.com', password: PW }), await mail('login', { email: 'asha@example.com', password: '' })];
  for (const x of no) { assert.equal(x.status, 401); assert.equal(x.body.error, 'Wrong email or password'); assert.equal(x.cookie, ''); }
  assert.equal((await mail('signup', { name: 'Fake', email: 'ishaan@example.com', password: PW })).status, 409);
  const db = new DatabaseSync(file), rows = db.prepare('SELECT * FROM users WHERE email = ?').all('ishaan@example.com'); db.close(); assert.equal(rows.length, 1); assert.ok(!JSON.stringify(rows).includes(PW));
});
test('weak passwords and bad details are refused', async () => {
  for (const password of ['short', 'password123', '1234567890', 'aaaaaaaaaaaa', 'mumbai12345', 'someone@example.com', 'x'.repeat(201), 12345678901, null, ['a']]) assert.equal((await mail('signup', { name: 'A', email: 'someone@example.com', password })).status, 400, String(password));
  for (const email of ['', 'x', 'a@b', 'a b@example.com', '<a@example.com', null, {}]) assert.equal((await mail('signup', { name: 'A', email, password: PW })).status, 400, String(email));
  assert.equal((await mail('signup', { name: ' ', email: 'someone@example.com', password: PW })).status, 400);
  for (const what of ['signup', 'login']) assert.equal((await mail(what, { name: 'A', email: 'evil@example.com', password: PW }, { Origin: 'https://evil.example' })).status, 403);
});
test('guessing one account is stopped, even with many tries at once', async () => {
  await mail('signup', { name: 'Jaya', email: 'jaya@example.com', password: PW }); const tries = await Promise.all(Array.from({ length: 14 }, (_, i) => mail('login', { email: 'jaya@example.com', password: 'wrong guess ' + i })));
  assert.equal(tries.filter(t => t.status === 401).length, 10); assert.equal(tries.filter(t => t.status === 429).length, 4); assert.equal((await mail('login', { email: 'jaya@example.com', password: PW })).status, 429);
  assert.equal((await mail('login', { email: 'ishaan@example.com', password: PW })).status, 200); // others are not affected
});
test('changing the password needs the old one and logs out other devices', async () => {
  const a = await mail('signup', { name: 'Kiran', email: 'kiran@example.com', password: PW }), other = await mail('login', { email: 'kiran@example.com', password: PW }), put = b => call('PUT', 'account/password', a.cookie, b);
  assert.equal((await put({ current: 'not this one', next: 'new local 77 chai' })).status, 400); assert.equal((await put({ current: PW, next: 'short' })).status, 400);
  const done = await put({ current: PW, next: 'new local 77 chai' }), cookie = done.set[0].split(';')[0]; assert.equal(done.status, 200);
  assert.ok((await call('GET', 'account', cookie)).body.user); for (const c of [a.cookie, other.cookie]) assert.equal((await call('GET', 'account', c)).body.user, null);
  assert.equal((await mail('login', { email: 'kiran@example.com', password: PW })).status, 401); assert.equal((await mail('login', { email: 'kiran@example.com', password: 'new local 77 chai' })).status, 200);
});
test('a Google login never opens an email account with the same address', async () => {
  const a = await mail('signup', { name: 'Leela', email: 'leela@example.com', password: PW }), g2 = await login({ sub: 'g-leela', given_name: 'Leela G', email: 'leela@example.com' });
  assert.equal((await call('GET', 'account', g2.cookie)).body.user.name, 'Leela G'); assert.equal((await call('GET', 'account', a.cookie)).body.user.name, 'Leela');
});
test('a room made while logged in opens on any device, for that account only', async () => {
  const a = await login(asha), b = await login(bilal), made = (await call('POST', 'rooms', a.cookie, { name: 'Asha', plan, title: 'Reunion', details: at('Malad') })).body; assert.equal(made.saved, true);
  assert.equal((await call('GET', `rooms/${made.code}`, (await login(asha)).cookie)).body.me.name, 'Asha'); assert.equal((await call('GET', `rooms/${made.code}`, b.cookie)).body.joined, false); assert.equal((await call('GET', `rooms/${made.code}`)).body.joined, false);
  assert.equal((await call('PUT', `rooms/${made.code}/plan`, b.cookie, plan)).status, 401); assert.equal((await call('DELETE', `rooms/${made.code}`, b.cookie)).status, 401);
  assert.equal((await call('POST', `rooms/${made.code}/join`, a.cookie, { name: 'Again' })).status, 409);
  const joined = (await call('POST', `rooms/${made.code}/join`, b.cookie, { name: 'Bilal', details: at('Panvel') })).body; assert.equal(joined.saved, true);
  assert.equal((await call('PUT', `rooms/${made.code}/plan`, b.cookie, plan)).status, 403); // in the room, not the organiser
  assert.equal((await call('PUT', `rooms/${made.code}/vote`, b.cookie, { choice: { area: 'dadar' } })).status, 200); assert.equal((await call('PUT', `rooms/${made.code}/final`, a.cookie, { choice: { area: 'dadar' } })).status, 200);
  const p = (await call('GET', 'account', b.cookie)).body.plans.find(p => p.code === made.code); assert.deepEqual([p.title, p.place, p.organiser, p.people, p.open], ['Reunion', 'Dadar & Shivaji Park', false, 2, true]);
  const seen = JSON.stringify((await call('GET', `rooms/${made.code}`, b.cookie)).body); assert.ok(!seen.includes('asha@example.com') && !seen.includes('g-asha'));
  await call('DELETE', `rooms/${made.code}/people/me`, b.cookie); assert.ok(!(await call('GET', 'account', b.cookie)).body.plans.some(p => p.code === made.code));
});
test('rooms joined before logging in can be added, but only with their own key', async () => {
  const r = (await call('POST', 'rooms', null, { name: 'Guest', plan })).body; assert.equal(r.saved, false); const a = await login({ sub: 'g-c', given_name: 'Chitra', email: 'c@example.com' });
  assert.deepEqual((await call('POST', 'account/claim', a.cookie, { rooms: [{ code: r.code, token: 'guess' }, { code: r.code }, { code: 'NOPE2345', token: r.token }, null, 5] })).body.done, []);
  assert.deepEqual((await call('POST', 'account/claim', a.cookie, { rooms: [{ code: r.code, token: r.token }] })).body.done, [r.code]);
  const b = await login(bilal); assert.deepEqual((await call('POST', 'account/claim', b.cookie, { rooms: [{ code: r.code, token: r.token }] })).body.done, []); // already someone's
  assert.equal((await call('GET', `rooms/${r.code}`, null, null, key(r.token))).body.joined, true);
  const other = (await call('POST', `rooms/${r.code}/join`, null, { name: 'Other' })).body; // someone else's key is still in this browser
  assert.equal((await call('GET', `rooms/${r.code}`, a.cookie, null, key(other.token))).body.me.name, 'Guest'); assert.equal((await call('GET', `rooms/${r.code}`, b.cookie, null, key(other.token))).body.me.name, 'Other');
});
test('saved things are checked, limited and rounded', async () => {
  const { cookie } = await login({ sub: 'g-d', given_name: 'Dev', email: 'd@example.com' }), put = (w, list) => call('PUT', 'account/' + w, cookie, { list });
  assert.equal((await put('friends', [{ name: ' Riya ', place: 'Malad', lat: 19.1234567, lon: 72.8412345 }])).status, 200); assert.deepEqual((await call('GET', 'account', cookie)).body.friends, [{ name: 'Riya', place: 'Malad', lat: 19.123, lon: 72.841 }]);
  for (const bad of [[{ name: '', ...at('Malad') }], [{ name: 'A' }], [{ name: 'A', lat: 28.6, lon: 77.2, place: 'Delhi' }], [null], 'x', Array(13).fill({ name: 'A', ...at('Malad') })]) assert.equal((await put('friends', bad)).status, 400, JSON.stringify(bad).slice(0, 60));
  assert.equal((await put('places', Array(11).fill({ name: 'A', ...at('Malad') }))).status, 400); assert.equal((await call('GET', 'account', cookie)).body.friends.length, 1);
  await call('PUT', 'account/settings', cookie, { name: 'Devika', modes: { metro: false }, budget: 300, maxTime: 9999 }); const me = (await call('GET', 'account', cookie)).body; assert.equal(me.user.name, 'Devika'); assert.equal(me.settings.modes.metro, false); assert.equal(me.settings.budget, 300); assert.ok(me.settings.maxTime <= 240);
  assert.equal((await call('PUT', 'account/places', null, { list: [] })).status, 401);
});
test('logging out ends that session, or every session', async () => {
  const a = await login(asha), b = await login(asha), c = await login(asha), user = async x => (await call('GET', 'account', x.cookie)).body.user;
  assert.ok(/Max-Age=0/.test((await call('POST', 'account/logout', a.cookie, {})).set[0])); assert.equal(await user(a), null); assert.ok(await user(b));
  await call('POST', 'account/logout', b.cookie, { everywhere: true }); assert.equal(await user(c), null);
  const d = await login(asha), db = new DatabaseSync(file); assert.ok(!db.prepare('SELECT token_hash FROM sessions').all().some(s => d.cookie.includes(s.token_hash))); db.prepare('UPDATE sessions SET expires_at = ?').run(Date.now() - 1); db.close(); assert.equal(await user(d), null);
});
test('a finished meetup stays in My plans without other people or starts', async () => {
  const f = path.join(dir, 'past.db'), rooms = createRooms(f), acc = createAccounts(rooms), day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), who = () => acc.who(token), token = acc.signIn({ googleId: 'x', name: 'Esha', email: 'e@example.com' });
  const make = (title, date) => { const r = rooms.create({ name: 'Esha', title, plan: { ...plan }, details: at('Malad') }); acc.link(who(), r.code, r.id); rooms.join(r.code, { name: 'Farhan', details: at('Panvel') }); rooms.finalise(r.code, r.token, { choice: { area: 'dadar' } }); rooms.inner.raw.prepare('UPDATE rooms SET meet_date = ?, updated_at = ? WHERE code = ?').run(date, Date.now() - 40 * 864e5, r.code); return r; };
  const done = make('Birthday', day(-4)), never = make('Abandoned', day(20)); rooms.prune();
  const v = acc.view(who()); assert.deepEqual(v.plans, [{ code: done.code, title: 'Birthday', date: day(-4), time: '15:00', place: 'Dadar & Shivaji Park', organiser: true, open: false }]); assert.ok(!v.plans.some(p => p.code === never.code));
  assert.equal(JSON.stringify(rooms.inner.raw.prepare('SELECT * FROM history').all()).includes('Farhan'), false); acc.forget(who(), done.code); assert.equal(acc.view(who()).plans.length, 0); acc.close(); rooms.close();
});
test('deleting an account deletes everything about them and leaves their rooms', async () => {
  const a = await login({ sub: 'g-gone', given_name: 'Gauri', email: 'gauri@example.com' }), r = (await call('POST', 'rooms', a.cookie, { name: 'Gauri', plan, details: at('Malad') })).body, solo = (await call('POST', 'rooms', a.cookie, { name: 'Gauri', plan })).body;
  const friend = (await call('POST', `rooms/${r.code}/join`, null, { name: 'Hari' })).body; await call('PUT', 'account/friends', a.cookie, { list: [{ name: 'Hari', ...at('Panvel') }] });
  const del = await call('DELETE', 'account', a.cookie); assert.equal(del.status, 200); assert.ok(/Max-Age=0/.test(del.set[0]));
  const v = (await call('GET', `rooms/${r.code}`, null, null, key(friend.token))).body; assert.deepEqual(v.people.map(p => p.name), ['Hari']); assert.equal(v.organiser, true); assert.equal((await call('GET', `rooms/${solo.code}`)).status, 404);
  const db = new DatabaseSync(file), all = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map(t => JSON.stringify(db.prepare(`SELECT * FROM ${t.name}`).all())).join(); db.close(); assert.ok(!/gauri/i.test(all) && !all.includes('g-gone')); assert.equal((await call('GET', 'account', a.cookie)).body.user, null);
});
test('a confirmed plan is saved for its owner only, without starts', async () => {
  const a = await login({ sub: 'g-plan', given_name: 'Isha', email: 'isha@example.com' }), b = await login(bilal), who = { name: 'Riya', color: 1, leave: '1:57 PM', min: 56, fare: 10, way: 'Central Line to Kurla' }, body = { date: plan.date, time: '15:00', choice: { area: 'kurla-station', venue: null }, people: [{ ...who, lat: 19.18, lon: 72.84, place: 'Secretplace' }, { name: ' Kabir ', leave: '<b>', min: -4, fare: 'x' }] };
  const area = require('../shared/data/network.js').AREAS.find(a => a.name === 'Kurla Station'); body.choice.area = area.id; const send = (c, x) => call('POST', 'account/plans', c, { ...body, ...x }), list = async c => (await call('GET', 'account', c)).body.plans.filter(p => p.solo);
  assert.equal((await send(null)).status, 401); const made = await send(a.cookie); assert.equal(made.status, 200); const [p] = await list(a.cookie);
  assert.deepEqual([p.title, p.date, p.time, p.lat], ['Kurla Station', plan.date, '15:00', area.lat]); assert.deepEqual(p.people, [who, { name: 'Kabir', color: 0, leave: '', min: null, fare: null, way: '' }]); assert.ok(!JSON.stringify(p).includes('Secretplace'));
  assert.equal((await send(a.cookie, { id: made.body.id, time: '17:00' })).body.id, made.body.id); assert.deepEqual((await list(a.cookie)).map(p => p.time), ['17:00']); // the same plan, changed
  assert.equal((await send(a.cookie, { time: '17:00' })).body.id, made.body.id); assert.equal((await list(a.cookie)).length, 1); // confirmed twice, listed once
  const other = await send(b.cookie, { id: made.body.id }); assert.notEqual(other.body.id, made.body.id); assert.equal((await list(a.cookie))[0].time, '17:00'); // someone else's id changes nothing of theirs
  await call('DELETE', 'account/plans/' + made.body.id, b.cookie); assert.equal((await list(a.cookie)).length, 1); await call('DELETE', 'account/plans/' + made.body.id, a.cookie); assert.equal((await list(a.cookie)).length, 0);
  for (const bad of [{ people: [] }, { people: [who] }, { people: Array(9).fill(who) }, { people: [who, { name: ' ' }] }, { people: [null, who] }, { choice: { area: 'x' } }, { choice: null }, { date: 'soon' }, { time: '25:00' }]) assert.equal((await send(a.cookie, bad)).status, 400, JSON.stringify(bad).slice(0, 60));
});
test('every page opens, old room links still work, and unknown pages say so', async () => {
  for (const p of ['/', '/plan', '/about', '/contact', '/privacy', '/terms', '/login', '/account']) { const r = await get(p), t = await r.text(); assert.equal(r.status, 200, p); assert.ok(!t.includes('{{') && /<title>[^<]+<\/title>/.test(t) && (t.match(/<h1/g) || []).length <= 1, p); }
  assert.equal((await get('/?room=ABCD')).headers.get('location'), '/plan?room=ABCD'); const lost = await get('/nope/here'); assert.equal(lost.status, 404); assert.ok((await lost.text()).includes("doesn't exist")); assert.equal((await get('/account')).headers.get('x-robots-tag'), 'noindex');
});
test('one set of colours: site.css uses only the shared names, and both themes are easy to read', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '../frontend', f), 'utf8'), site = read('css/site.css').replace(/\.google[^}]*}/g, ''), css = read('css/style.css');
  assert.deepEqual(site.match(/#[0-9a-f]{6}\b/gi) || [], []); assert.ok(!/border-radius:(8|10|14)px/.test(site + css));
  const names = s => Object.fromEntries([...s.matchAll(/--([\w-]+):(#[0-9a-f]{3,6})\b/gi)].map(m => [m[1], m[2].length === 4 ? '#' + [...m[2].slice(1)].map(c => c + c).join('') : m[2]]));
  const light = names(css.match(/:root\{[^}]*}/)[0]), dark = { ...light, ...names(css.match(/\[data-theme=dark]\{[^}]*}/)[0]) };
  const lum = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(x => x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4).reduce((t, x, i) => t + x * [.2126, .7152, .0722][i], 0), ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  for (const [name, t] of Object.entries({ light, dark })) for (const [a, b, need] of [['ink', 'paper', 7], ['mute', 'paper', 4.5], ['mute', 'card', 4.5], ['mute', 'tint', 4.5], ['onlime', 'lime', 7], ['err', 'errbg', 4.5], ['err', 'paper', 4.5], ['edge', 'card', 3], ['edge', 'paper', 3], ['focus', 'paper', 3], ['onmarker', 'marker', 7]])
    assert.ok(ratio(t[a], t[b]) >= need, `${name}: ${a} on ${b} is ${ratio(t[a], t[b]).toFixed(1)}, needs ${need}`);
});
test('the example on the home page is what the planner really gives', () => {
  const MH = require('../shared/engine.js'), E = MH.createEngine(require('../shared/data/network.js'), osm, require('../shared/data/roads.js'), require('../shared/data/timetable.js')), home = fs.readFileSync(path.join(__dirname, '../frontend/pages/home.html'), 'utf8');
  const four = { Aarav: 'Borivali', Riya: 'Malad', Kabir: 'Andheri', Meera: 'Panvel' }, r = E.recommend(Object.entries(four).map(([name, s]) => ({ name, ...at(s), maxTime: 120 })), { when: new Date('2027-01-03T15:00'), purpose: 'hangout', spend: 300 });
  Object.keys(four).forEach((n, i) => assert.ok(home.includes(`${n}, ${r.top[0].journeys[i].min} min`), n));
  const long = x => { const m = x.journeys.map(j => j.min), top = Math.max(...m); return [top, Object.keys(four).filter((_, i) => m[i] === top).join(' and ')]; };
  for (const x of [r.top[0], r.baselines.midpoint, r.baselines.fastest]) { const [m, who] = long(x), row = home.split('<li class="bar').slice(1).find(t => t.includes(`>${x.area.name}<`)); assert.ok(row && row.includes(`<b>${m} min</b>`) && row.includes(`>${who}<`) && row.includes(`width:${Math.round(m / Math.max(...[r.top[0], r.baselines.midpoint, r.baselines.fastest].map(x => long(x)[0])) * 100)}%`), x.area.name); }
  for (const x of r.top) assert.ok(home.includes(`<b>${x.area.name}</b><i>${long(x)[0]} min</i>`), x.area.name);
  const stops = [...home.matchAll(/class="stop[^>]*>.*?<b>(.*?)<\/b><span>(\d+) min/g)]; assert.equal(stops.length, 3); for (const [, n, min] of stops) assert.ok(r.top[0].venues.list.some(v => v.name === n && Math.max(...v.journeys.map(j => j.min)) === +min), n);
  const E2 = r.top[0].journeys, clock = d => d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toUpperCase(), sheet = home.split('<li class="trip">').slice(1);
  E2.forEach((j, i) => { const t = sheet[i]; assert.ok(t.includes(`Leave ${clock(E.times(j, new Date('2027-01-03T15:00')).leave)}<`) && t.includes(`<b>${j.min} min</b>`) && t.includes(`₹${j.fare}<`), 'row ' + i); for (const l of j.legs) if (l.type === 'ride') assert.ok(t.includes(`${l.line.name} <b>${Math.round(l.min)} min</b>`), l.line.name); assert.equal([...t.split('class="route"')[1].matchAll(/<b>(\d+) min/g)].reduce((x, m) => x + +m[1], 0), j.min); });
  const text = home.slice(home.indexOf('id="places"')).replaceAll('&amp;', '&'), areas = require('../shared/data/network.js').AREAS.filter(a => !a.only); assert.equal(areas.length, 54); for (const a of areas) assert.ok(new RegExp('[>,] ?' + a.name.replace(/[&]/g, '&') + '[,<]').test(text), a.name);
});
