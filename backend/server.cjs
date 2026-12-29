/* MeetHalfway server.
 *   node backend/server.cjs          this computer only
 *   node backend/server.cjs --lan    also phones and laptops on the same Wi-Fi
 * On a host it is set up with HOST, PORT, DATA_DIR, TRUST_PROXY, CONTACT, OWNER, HOSTED_IN, PUBLIC_URL and the two GOOGLE_ values. See docs/HOSTING.md and docs/LOGIN.md. */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), zlib = require('zlib'), crypto = require('crypto'), { promisify } = require('util');
const gzip = promisify(zlib.gzip), brotli = promisify(zlib.brotliCompress);
const { createRooms, Oops } = require('./rooms.cjs'), { createAccounts } = require('./accounts.cjs'), { createGoogle } = require('./google.cjs');
const ROOT = path.join(__dirname, '..'), PAGE = 'frontend/pages/';
// The planner is its own page. The others are the middle part only and share one frame, frontend/pages/_frame.html.
const PAGES = { '/': 'home', '/about': 'about', '/contact': 'contact', '/privacy': 'privacy', '/terms': 'terms', '/login': 'login', '/account': 'account' }, UNLISTED = ['/login', '/account'],  TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

/* Browser rules sent with every page: only our own scripts and the pinned map library may run, and no other site may frame this one. */
const HEADERS = {
  'Content-Security-Policy': ["default-src 'none'", "script-src 'self' https://unpkg.com/maplibre-gl@5.24.2/", "style-src 'self' 'unsafe-inline' https://unpkg.com/maplibre-gl@5.24.2/ https://fonts.googleapis.com", 'font-src https://fonts.gstatic.com',
    "img-src 'self' data: blob: https://*.wikimedia.org https://tiles.openfreemap.org", "connect-src 'self' https://tiles.openfreemap.org", 'worker-src blob:', "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; '),
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
};
// Most requests one address may make: [how many, per how many ms].
const LIMITS = { create: [30, 6e5], join: [60, 6e5], write: [180, 6e4], auth: [40, 6e5], other: [600, 6e4], tabs: 200 };

/* Who is asking. Behind a host's proxy every visitor seems to come from the proxy, so the real address is read from the
 * header the proxy adds. Only the last `proxies` entries are trusted: anything before them can be faked by the visitor. */
function clientIp(req, proxies) {
  const chain = String(req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean);
  let ip = proxies && chain.length ? chain[Math.max(0, chain.length - proxies)] : req.socket.remoteAddress || '';
  ip = ip.replace(/^::ffff:(?=\d+\.)/i, ''); if (!ip.includes(':')) return ip;
  const [a, b] = ip.toLowerCase().split('::'), l = a ? a.split(':') : [], r = b ? b.split(':') : []; // one home or phone has a whole IPv6 /64
  return [...l, ...Array(b === undefined ? 0 : Math.max(0, 8 - l.length - r.length)).fill('0'), ...r].slice(0, 4).map(x => x.replace(/^0+(?=.)/, '')).join(':');
}

function createServer({ file, lanUrl = null, limits, proxies = 0, contact = null, owner = null, hosted = null, base = null, google = null }) {
  limits = { ...LIMITS, ...limits }; const hits = new Map(), open = new Map(), files = new Map();
  const sweep = setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (h.until < now) hits.delete(k); }, 6e4); sweep.unref();
  function limit(req, what) {
    const [max, ms] = limits[what], k = what + ' ' + clientIp(req, proxies), now = Date.now(); let h = hits.get(k);
    if (!h || h.until < now) hits.set(k, h = { n: 0, until: now + ms });
    if (++h.n > max) throw new Oops(429, 'Too many requests. Please wait a few minutes');
  }
  const rooms = createRooms(file), accounts = createAccounts(rooms);
  /* Cookies: one keeps you signed in, one lives for the few minutes of a Google sign-in. Scripts can't read either.
   * Google only sends people back to `base`, so signing in is offered on that address and nowhere else. */
  const safe = proxies > 0 || /^https:/.test(base || ''), COOKIE = safe ? '__Host-mh' : 'mh', FLOW = safe ? '__Host-mh-google' : 'mh-google', G = google && base ? createGoogle({ ...google, base }) : null;
  const canSignIn = req => !!G && req.headers.host === new URL(base).host;
  const cookie = (req, name) => { for (const c of String(req.headers.cookie || '').split(';')) { const i = c.indexOf('='); if (c.slice(0, i).trim() === name) return c.slice(i + 1).trim(); } return null; };
  const setCookie = (name, value, seconds) => `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${safe ? '; Secure' : ''}`;
  const signedIn = (req, res) => { const token = cookie(req, COOKIE), user = accounts.who(token); if (user && user.fresh) res.setHeader('Set-Cookie', setCookie(COOKIE, token, accounts.SESSION / 1000)); return user; };
  // Only ever send people back to a page of ours.
  const inside = next => { try { const u = new URL(String(next || '/account'), 'http://here'); return u.origin === 'http://here' && !u.pathname.startsWith('//') && !u.pathname.startsWith('/auth') ? u.pathname + u.search : '/account'; } catch { return '/account'; } };
  async function auth(req, res, url) {
    limit(req, 'auth'); const q = new URL(req.url, 'http://here').searchParams, go = (to, ...cookies) => res.writeHead(302, { Location: to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...(cookies.length ? { 'Set-Cookie': cookies } : {}) }).end();
    if (req.method !== 'GET') throw new Oops(405, 'Not allowed');
    if (!canSignIn(req)) return go('/login?problem=off');
    if (url === '/auth/google') { const { flow, url: to } = G.start(); return go(to, setCookie(FLOW, Buffer.from(JSON.stringify({ ...flow, next: inside(q.get('next')) })).toString('base64url'), 600)); }
    if (url !== '/auth/google/callback') throw new Oops(404, 'Not found');
    const done = setCookie(FLOW, '', 0); let flow; try { flow = JSON.parse(Buffer.from(cookie(req, FLOW) || '', 'base64url').toString()); } catch {}
    if (q.get('error')) return go('/login?problem=cancelled', done);
    if (!flow || !flow.state || q.get('state') !== flow.state || !q.get('code')) return go('/login?problem=expired', done);
    let who; try { who = await G.finish(q.get('code'), flow); } catch (e) { console.error('Google sign-in failed:', e.message); return go('/login?problem=failed', done); }
    go(inside(flow.next), done, setCookie(COOKIE, accounts.signIn(who), accounts.SESSION / 1000));
  }
  // req.method is GET, PUT, POST or DELETE on /api/account/<what>.
  async function account(req, res, what, id) {
    const user = signedIn(req, res), is = (m, w) => req.method === m && what === w;
    if (is('GET', undefined)) return json(res, 200, user ? { login: true, ...accounts.view(user) } : { login: true, google: canSignIn(req), user: null });
    if (is('POST', 'signup') || is('POST', 'login')) {
      limit(req, 'auth'); const body = await read(req), token = await accounts[what === 'signup' ? 'signUp' : 'logIn'](body);
      if (user) accounts.signOut(cookie(req, COOKIE), user); res.setHeader('Set-Cookie', setCookie(COOKIE, token, accounts.SESSION / 1000)); return json(res, 200, { ok: true });
    }
    limit(req, 'write'); if (!user) throw new Oops(401, 'Please log in again');
    if (is('PUT', 'settings')) accounts.settings(user, await read(req));
    else if (is('PUT', 'password')) { limit(req, 'auth'); const token = await accounts.changePassword(user, await read(req)); res.setHeader('Set-Cookie', setCookie(COOKIE, token, accounts.SESSION / 1000)); }
    else if (is('PUT', 'places')) accounts.save(user, 0, (await read(req)).list);
    else if (is('PUT', 'friends')) accounts.save(user, 1, (await read(req)).list);
    else if (is('POST', 'claim')) return json(res, 200, accounts.claim(user, (await read(req)).rooms));
    else if (is('POST', 'plans')) return json(res, 200, accounts.keepPlan(user, await read(req)));
    else if (is('DELETE', 'plans') && id) accounts.dropPlan(user, id);
    else if (is('DELETE', 'history') && id) accounts.forget(user, id);
    else if (is('POST', 'logout')) { accounts.signOut(cookie(req, COOKIE), user, (await read(req)).everywhere === true); res.setHeader('Set-Cookie', setCookie(COOKIE, '', 0)); }
    else if (is('DELETE', undefined)) { accounts.remove(user); res.setHeader('Set-Cookie', setCookie(COOKIE, '', 0)); }
    else throw new Oops(404, 'Not found');
    json(res, 200, { ok: true });
  }
  const json = (res, status, body) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(JSON.stringify(body));
  // Files are compressed once and kept, so phones download about half the size, and nothing at all if unchanged.
  // A page in the shared frame starts with a line holding its title and description: <!-- title | description -->
  async function framed(raw) {
    const frame = await fs.promises.readFile(path.join(ROOT, PAGE + '_frame.html'), 'utf8'), body = raw.toString(), [, title, about] = body.match(/^<!-- (.*?) \| (.*?) -->/);
    return Buffer.from(frame.replaceAll('{{title}}', () => title).replaceAll('{{about}}', () => about).replace('{{body}}', () => body.slice(body.indexOf('-->') + 3).trim()));
  }
  async function page(req, res, rel, type, extra, status = 200) {
    const at = path.join(ROOT, rel), st = await fs.promises.stat(at), inFrame = rel.startsWith(PAGE), key = st.mtimeMs + ':' + st.size + (inFrame ? ':' + (await fs.promises.stat(path.join(ROOT, PAGE + '_frame.html'))).mtimeMs : ''); let f = files.get(rel);
    if (!f || f.key !== key) {
      const raw = inFrame ? await framed(await fs.promises.readFile(at)) : await fs.promises.readFile(at);
      files.set(rel, f = { key, raw, tag: crypto.createHash('sha256').update(raw).digest('base64url').slice(0, 20), br: brotli(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9 } }), gzip: gzip(raw, { level: 9 }) });
    }
    const ok = String(req.headers['accept-encoding'] || ''), how = /\bbr\b/.test(ok) ? 'br' : /\bgzip\b/.test(ok) ? 'gzip' : null, etag = `W/"${f.tag}"`;
    const head = { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding', ...HEADERS, ...extra };
    if (status === 200 && req.headers['if-none-match'] === etag) return res.writeHead(304, head).end();
    const body = how ? await f[how] : f.raw; if (how) head['Content-Encoding'] = how;
    res.writeHead(status, { ...head, 'Content-Length': body.length }).end(req.method === 'HEAD' ? undefined : body);
  }
  function read(req) {
    if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new Oops(415, 'Expected JSON');
    return new Promise((ok, no) => {
      let s = '', n = 0; req.setEncoding('utf8');
      req.on('data', d => { n += d.length; if (n > 1e4) { s = ''; no(new Oops(413, 'Too much data')); } else s += d; });
      req.on('end', () => { try { const b = JSON.parse(s || '{}'); b && typeof b === 'object' && !Array.isArray(b) ? ok(b) : no(new Oops(400, 'Bad request')); } catch { no(new Oops(400, 'Bad request')); } });
      req.on('error', no);
    });
  }
  async function api(req, res, url) {
    const [, , head, c, what, id] = url.split('/'), key = (req.headers.authorization || '').replace(/^Bearer /, ''), is = (m, w) => req.method === m && what === w;
    limit(req, 'other');
    // Another website must not be able to act for someone who is signed in here.
    if (req.method !== 'GET' && req.headers.origin) { let from; try { from = new URL(req.headers.origin).host; } catch {} if (from !== req.headers.host) throw new Oops(403, 'Not allowed'); }
    if (head === 'account') return account(req, res, c, what);
    if (head === 'info' && req.method === 'GET') return json(res, 200, { lanUrl, contact, owner, hosted });
    if (head !== 'rooms') throw new Oops(404, 'Not found');
    if (!c) { if (req.method !== 'POST') throw new Oops(405, 'Not allowed'); limit(req, 'create'); const user = signedIn(req, res), made = rooms.create(await read(req)); if (user) accounts.link(user, made.code, made.id); return json(res, 201, { ...made, saved: !!user }); }
    // The account comes first, then the browser's own key for the room.
    const user = signedIn(req, res), mine = user && accounts.personIn(user, c), token = mine ? { id: mine } : key;
    if (is('GET', undefined)) return json(res, 200, rooms.view(c, token));
    if (is('GET', 'events')) {
      // Pings only: the version number, never any details.
      const ip = clientIp(req, proxies); if ((open.get(ip) || 0) >= limits.tabs) throw new Oops(429, 'Too many open tabs');
      let started = false; const pending = [], send = v => started ? res.write(`data: ${v}\n\n`) : pending.push(v), stop = rooms.listen(c, send);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); started = true; pending.forEach(send);
      open.set(ip, (open.get(ip) || 0) + 1);
      const beat = setInterval(() => res.write(': hi\n\n'), 25000); req.on('close', () => { clearInterval(beat); stop(); const n = open.get(ip) - 1; n ? open.set(ip, n) : open.delete(ip); }); return;
    }
    limit(req, 'write');
    if (is('POST', 'join')) { limit(req, 'join'); if (mine) throw new Oops(409, 'You are already in this room'); const made = rooms.join(c, await read(req)); if (user) accounts.link(user, made.code, made.id); return json(res, 201, { ...made, saved: !!user }); }
    if (is('PUT', 'me')) rooms.update(c, token, await read(req));
    else if (is('PUT', 'plan')) rooms.plan(c, token, await read(req));
    else if (is('PUT', 'vote')) rooms.vote(c, token, await read(req));
    else if (is('PUT', 'final')) rooms.finalise(c, token, await read(req));
    else if (is('DELETE', 'people') && id) rooms.remove(c, token, id);
    else if (is('DELETE', undefined)) rooms.destroy(c, token);
    else throw new Oops(404, 'Not found');
    json(res, 200, { ok: true });
  }
  const server = http.createServer((req, res) => {
    let url; try { url = decodeURIComponent(req.url.split(/[?#]/)[0]); } catch { return res.writeHead(400).end(); }
    if (url === '/healthz') { try { rooms.healthy(); return res.writeHead(200).end('ok'); } catch { return res.writeHead(503).end('database'); } }
    const proto = proxies ? String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() : '';
    if (proto === 'http') return res.writeHead(308, { Location: `https://${req.headers.host}${req.url}` }).end();
    if (proto === 'https') res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    if (url.startsWith('/auth/')) return auth(req, res, url).catch(e => { if (!(e instanceof Oops)) console.error(e); if (!res.headersSent) res.writeHead(302, { Location: '/login?problem=failed' }).end(); });
    if (url.startsWith('/api/')) return api(req, res, url).catch(e => { if (!(e instanceof Oops)) console.error(e); if (!res.headersSent) json(res, e.status || 500, { error: e instanceof Oops ? e.message : 'Something went wrong' }); });
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.writeHead(405).end();
    // Room links used to open the front page, and still work.
    if (url === '/index.html' || (url === '/' && /[?&]room=/.test(req.url))) return res.writeHead(302, { Location: '/plan' + (req.url.includes('?') ? req.url.slice(req.url.indexOf('?')) : ''), 'X-Robots-Tag': 'noindex' }).end();
    // Only these are public: the planner, the pages by name, and what is in frontend/js, frontend/css and shared (the planner's own code and data).
    const rel = url === '/plan' ? 'frontend/index.html' : Object.hasOwn(PAGES, url) ? `${PAGE}${PAGES[url]}.html` : /^\/(js|css|shared)\/[\w/.-]+$/.test(url) && !url.includes('..') ? (url.startsWith('/shared/') ? '' : 'frontend/') + url.slice(1) : null, type = rel && TYPES[path.extname(rel)];
    if (!type) return page(req, res, PAGE + 'missing.html', 'text/html', { 'X-Robots-Tag': 'noindex' }, 404).catch(() => res.writeHead(404).end('Not found'));
    page(req, res, rel, type, /[?&]room=/.test(req.url) || UNLISTED.includes(url) ? { 'X-Robots-Tag': 'noindex' } : {}).catch(e => { if (e.code !== 'ENOENT') console.error(e); if (!res.headersSent) res.writeHead(e.code === 'ENOENT' ? 404 : 500).end('Not found'); });
  });
  server.requestTimeout = 15000; server.headersTimeout = 10000; server.keepAliveTimeout = 65000;
  server.rooms = rooms; server.accounts = accounts; server.on('close', () => accounts.close()); return server;
}
module.exports = { createServer, clientIp };

if (require.main === module) {
  if (fs.existsSync(path.join(ROOT, '.env'))) process.loadEnvFile(path.join(ROOT, '.env')); // private settings, never shared
  const env = process.env, proxies = Math.max(0, parseInt(env.TRUST_PROXY, 10) || 0), port = +env.PORT || 5173, lan = process.argv.includes('--lan');
  const ip = lan && Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address).sort((a, b) => b.startsWith('192.168.') - a.startsWith('192.168.'))[0];
  const lanUrl = ip ? `http://${ip}:${port}` : null;
  const server = createServer({ file: path.join(env.DATA_DIR || path.join(ROOT, 'data'), 'meethalfway.db'), lanUrl, proxies, contact: env.CONTACT || null, owner: env.OWNER || null, hosted: env.HOSTED_IN || null,
    base: (env.PUBLIC_URL || `http://localhost:${port}`).replace(/\/+$/, ''), google: env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? { id: env.GOOGLE_CLIENT_ID.trim(), secret: env.GOOGLE_CLIENT_SECRET.trim() } : null });
  server.listen(port, env.HOST || (lan ? '0.0.0.0' : '127.0.0.1'), () => { console.log(`MeetHalfway on http://localhost:${port}`); if (lanUrl) console.log(`On the same Wi-Fi: ${lanUrl}`);
    if (env.HOST && !proxies) console.warn('TRUST_PROXY is not set. Behind a proxy, all visitors would share one request limit.');
    const unset = ['CONTACT', 'OWNER', 'HOSTED_IN'].filter(k => !env[k]); if (env.HOST && unset.length) console.warn(`Not ready for the public: ${unset.join(', ')} not set, so the privacy page is incomplete.`); });
  const quit = () => { server.close(); server.closeAllConnections(); server.rooms.close(); process.exit(0); }; process.on('SIGINT', quit); process.on('SIGTERM', quit);
}
