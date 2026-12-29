/* MeetHalfway server.
 *   node serve.cjs          this computer only
 *   node serve.cjs --lan    also phones and laptops on the same Wi-Fi */
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const { createRooms, Oops } = require('./server/rooms.cjs');
const PUBLIC = { '/': 'index.html', '/index.html': 'index.html' }, TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

/* Browser rules sent with every page: only our own scripts and the pinned map library may run, and no other site may frame this one. */
const HEADERS = {
  'Content-Security-Policy': ["default-src 'none'", "script-src 'self' https://unpkg.com/maplibre-gl@5.24.2/", "style-src 'self' 'unsafe-inline' https://unpkg.com/maplibre-gl@5.24.2/ https://fonts.googleapis.com", 'font-src https://fonts.gstatic.com',
    "img-src 'self' data: blob: https://*.wikimedia.org https://tiles.openfreemap.org", "connect-src 'self' https://tiles.openfreemap.org", 'worker-src blob:', "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'"].join('; '),
  'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
};
// Most requests one address may make: [how many, per how many ms].
const LIMITS = { create: [30, 6e5], join: [60, 6e5], other: [600, 6e4], tabs: 60 };

function createServer({ file, lanUrl = null, limits = LIMITS }) {
  const hits = new Map(), open = new Map();
  const sweep = setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (h.until < now) hits.delete(k); }, 6e4); sweep.unref();
  function limit(req, what) {
    const [max, ms] = limits[what], k = what + ' ' + req.socket.remoteAddress, now = Date.now(); let h = hits.get(k);
    if (!h || h.until < now) hits.set(k, h = { n: 0, until: now + ms });
    if (++h.n > max) throw new Oops(429, 'Too many requests. Please wait a few minutes');
  }
  const rooms = createRooms(file);
  const json = (res, status, body) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }).end(JSON.stringify(body));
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
    const [, , head, c, what, id] = url.split('/'), token = (req.headers.authorization || '').replace(/^Bearer /, ''), is = (m, w) => req.method === m && what === w;
    limit(req, 'other');
    if (head === 'info' && req.method === 'GET') return json(res, 200, { lanUrl });
    if (head !== 'rooms') throw new Oops(404, 'Not found');
    if (!c) { if (req.method !== 'POST') throw new Oops(405, 'Not allowed'); limit(req, 'create'); return json(res, 201, rooms.create(await read(req))); }
    if (is('GET', undefined)) return json(res, 200, rooms.view(c, token));
    if (is('GET', 'events')) {
      // Pings only: the version number, never any details.
      const ip = req.socket.remoteAddress; if ((open.get(ip) || 0) >= limits.tabs) throw new Oops(429, 'Too many open tabs');
      let started = false; const pending = [], send = v => started ? res.write(`data: ${v}\n\n`) : pending.push(v), stop = rooms.listen(c, send);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' }); started = true; pending.forEach(send);
      open.set(ip, (open.get(ip) || 0) + 1);
      const beat = setInterval(() => res.write(': hi\n\n'), 25000); req.on('close', () => { clearInterval(beat); stop(); const n = open.get(ip) - 1; n ? open.set(ip, n) : open.delete(ip); }); return;
    }
    if (is('POST', 'join')) { limit(req, 'join'); return json(res, 201, rooms.join(c, await read(req))); }
    if (is('PUT', 'me')) rooms.update(c, token, await read(req));
    else if (is('PUT', 'plan')) rooms.plan(c, token, await read(req));
    else if (is('PUT', 'vote')) rooms.vote(c, token, await read(req));
    else if (is('PUT', 'final')) rooms.finalise(c, token, await read(req));
    else if (is('DELETE', 'people') && id) rooms.remove(c, token, id);
    else throw new Oops(404, 'Not found');
    json(res, 200, { ok: true });
  }
  const server = http.createServer((req, res) => {
    let url; try { url = decodeURIComponent(req.url.split(/[?#]/)[0]); } catch { return res.writeHead(400).end(); }
    if (url.startsWith('/api/')) return api(req, res, url).catch(e => { if (!(e instanceof Oops)) console.error(e); if (!res.headersSent) json(res, e.status || 500, { error: e instanceof Oops ? e.message : 'Something went wrong' }); });
    // Only the page itself is public: index.html, js/ and css/.
    const rel = PUBLIC[url] || (/^\/(js|css)\/[\w/.-]+$/.test(url) && !url.includes('..') ? url.slice(1) : null), type = rel && TYPES[path.extname(rel)];
    if (!type) return res.writeHead(404).end('Not found');
    fs.readFile(path.join(__dirname, rel), (e, b) => e ? res.writeHead(404).end('Not found') : res.writeHead(200, { 'Content-Type': type + '; charset=utf-8', 'Cache-Control': 'no-cache', ...HEADERS }).end(b));
  });
  server.rooms = rooms; return server;
}
module.exports = { createServer };

if (require.main === module) {
  const port = +process.env.PORT || 5173, lan = process.argv.includes('--lan');
  const ip = lan && Object.values(os.networkInterfaces()).flat().filter(a => a.family === 'IPv4' && !a.internal).map(a => a.address).sort((a, b) => b.startsWith('192.168.') - a.startsWith('192.168.'))[0];
  const lanUrl = ip ? `http://${ip}:${port}` : null;
  const server = createServer({ file: path.join(__dirname, 'data', 'meethalfway.db'), lanUrl });
  server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => { console.log(`MeetHalfway on http://localhost:${port}`); if (lanUrl) console.log(`On the same Wi-Fi: ${lanUrl}`); });
  const quit = () => { server.rooms.close(); process.exit(0); }; process.on('SIGINT', quit); process.on('SIGTERM', quit);
}
