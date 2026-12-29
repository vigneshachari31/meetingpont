/* Sign in with Google: the standard redirect flow with PKCE, state and nonce. No Google script runs on our pages. */
const crypto = require('crypto');
const GOOGLE = { authorize: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', issuers: ['https://accounts.google.com', 'accounts.google.com'] };
const random = () => crypto.randomBytes(32).toString('base64url');

// endpoints is only changed by the tests, which use a stand-in for Google.
function createGoogle({ id, secret, base, endpoints = GOOGLE }) {
  const redirect_uri = base + '/auth/google/callback';
  return {
    start() {
      const flow = { state: random(), nonce: random(), verifier: random() };
      const q = new URLSearchParams({ client_id: id, redirect_uri, response_type: 'code', scope: 'openid email profile', state: flow.state, nonce: flow.nonce, prompt: 'select_account',
        code_challenge: crypto.createHash('sha256').update(flow.verifier).digest('base64url'), code_challenge_method: 'S256' });
      return { flow, url: endpoints.authorize + '?' + q };
    },
    // The ID token comes straight from Google over https, so its claims are checked here but not its signature (OpenID Connect Core 3.1.3.7).
    async finish(code, flow) {
      const r = await fetch(endpoints.token, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000), body: new URLSearchParams({ client_id: id, client_secret: secret, code, code_verifier: flow.verifier, grant_type: 'authorization_code', redirect_uri }) });
      if (!r.ok) throw new Error('Google refused the sign-in code: ' + r.status);
      const c = JSON.parse(Buffer.from(String((await r.json()).id_token).split('.')[1], 'base64url').toString());
      if (!endpoints.issuers.includes(c.iss) || c.aud !== id || !(c.exp * 1000 > Date.now()) || c.nonce !== flow.nonce || typeof c.sub !== 'string' || !c.sub) throw new Error('Google sent an answer that does not match this sign-in');
      return { googleId: c.sub, name: String(c.given_name || c.name || ''), email: String(c.email || '') };
    },
  };
}
module.exports = { createGoogle };
