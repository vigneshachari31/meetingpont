/* A stand-in for Google, for tests only. It signs in whoever `who` says, and can be told to send a bad answer. */
const http = require('http'), crypto = require('crypto');
module.exports = async function fakeGoogle(id, secret) {
  const g = { who: { sub: '1', given_name: 'Asha', email: 'asha@example.com' }, bad: null, codes: new Map() };
  const s = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname === '/authorize') { const code = crypto.randomBytes(8).toString('hex'), q = u.searchParams; g.codes.set(code, Object.fromEntries(q)); return res.writeHead(302, { Location: `${q.get('redirect_uri')}?code=${code}&state=${q.get('state')}` }).end(); }
    let b = ''; req.on('data', d => b += d); req.on('end', () => {
      const q = new URLSearchParams(b), f = g.codes.get(q.get('code')); g.codes.delete(q.get('code'));
      const ok = f && q.get('client_id') === id && q.get('client_secret') === secret && q.get('redirect_uri') === f.redirect_uri && crypto.createHash('sha256').update(q.get('code_verifier') || '').digest('base64url') === f.code_challenge;
      if (!ok) return res.writeHead(400).end('{}');
      const claims = { iss: 'https://accounts.google.com', aud: id, exp: Date.now() / 1000 + 3600, nonce: f.nonce, ...g.who, ...g.bad };
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ id_token: ['e30', Buffer.from(JSON.stringify(claims)).toString('base64url'), 'x'].join('.') }));
    });
  });
  await new Promise(r => s.listen(0, '127.0.0.1', r)); const at = `http://127.0.0.1:${s.address().port}`;
  g.endpoints = { authorize: at + '/authorize', token: at + '/token', issuers: ['https://accounts.google.com'] }; g.close = () => { s.closeAllConnections(); s.close(); }; return g;
};
