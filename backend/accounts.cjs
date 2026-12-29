/* Optional accounts: sessions, saved places, the usual group, settings and "My plans". */
const crypto = require('crypto'), { promisify } = require('util'), scrypt = promisify(crypto.scrypt);
const DAY = 864e5, SESSION = 30 * DAY, KEEP_HISTORY = 365, UNUSED = 730 * DAY, MAX_PLANS = 100, MAX = { 0: 10, 1: 12 };
const hash = t => crypto.createHash('sha256').update(String(t)).digest('hex');

/* Passwords: scrypt with a random salt, slow on purpose so a stolen database is hard to guess from. */
const COST = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 * 1024 }, MIN = 10, FAILS = 10, WAIT = 15 * 6e4;
const derive = (password, salt) => scrypt(password.normalize('NFKC'), salt, 32, COST);
async function lock(password) { const salt = crypto.randomBytes(16); return salt.toString('base64url') + '.' + (await derive(password, salt)).toString('base64url'); }
async function opens(password, stored) { const [salt, key] = stored.split('.').map(x => Buffer.from(x, 'base64url')); return crypto.timingSafeEqual(await derive(password, salt), key); }
const NOBODY = lock(crypto.randomBytes(16).toString('hex')); // checked when there is no such account, so both answers take equally long
const EASY = /^(.)\1+$|^(0?1234567890?|9876543210?|qwertyuiop|asdfghjkl|password|iloveyou|letmein|welcome|admin|meethalfway|mumbai|india)[\d\W]*$/i;

function createAccounts(rooms) {
  const { raw: db, Oops, cleanDetails, cleanPlan, cleanChoice, text, placeName, spot } = rooms.inner;
  const q = Object.fromEntries(Object.entries({
    byGoogle: 'SELECT * FROM users WHERE google_id = ?',
    byEmail: 'SELECT * FROM users WHERE email = ? AND password IS NOT NULL',
    add: 'INSERT INTO users (id, google_id, password, name, email, settings, created_at, seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', password: 'UPDATE users SET password = ? WHERE id = ?',
    seen: 'UPDATE users SET email = ?, seen_at = ? WHERE id = ?',
    session: 'SELECT s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?',
    addSession: 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
    renew: 'UPDATE sessions SET expires_at = ? WHERE token_hash = ?', touch: 'UPDATE users SET seen_at = ? WHERE id = ?',
    end: 'DELETE FROM sessions WHERE token_hash = ?', endAll: 'DELETE FROM sessions WHERE user_id = ?',
    settings: 'UPDATE users SET name = ?, settings = ? WHERE id = ?',
    link: 'INSERT OR IGNORE INTO links (user_id, room_code, person_id) VALUES (?, ?, ?)',
    linked: 'SELECT person_id FROM links WHERE user_id = ? AND room_code = ?', links: 'SELECT room_code, person_id FROM links WHERE user_id = ?',
    live: 'SELECT r.code, r.title, r.meet_date, r.meet_time, r.final_area, r.final_venue, p.is_organiser, (SELECT COUNT(*) FROM people x WHERE x.room_code = r.code) AS n FROM links l JOIN rooms r ON r.code = l.room_code JOIN people p ON p.id = l.person_id WHERE l.user_id = ? ORDER BY r.meet_date, r.meet_time',
    past: 'SELECT * FROM history WHERE user_id = ? ORDER BY meet_date DESC, meet_time DESC',
    forget: 'DELETE FROM history WHERE user_id = ? AND room_code = ?',
    plans: 'SELECT * FROM plans WHERE user_id = ? ORDER BY meet_date, meet_time', planCount: 'SELECT COUNT(*) AS n FROM plans WHERE user_id = ?', dropPlan: 'DELETE FROM plans WHERE id = ? AND user_id = ?', oldPlans: 'DELETE FROM plans WHERE meet_date < ?',
    addPlan: 'INSERT INTO plans (id, user_id, meet_date, meet_time, area, venue, people, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', newPlan: 'UPDATE plans SET meet_date = ?, meet_time = ?, area = ?, venue = ?, people = ? WHERE id = ? AND user_id = ?',
    saved: 'SELECT friend, name, place, lat, lon FROM saved WHERE user_id = ? ORDER BY position', clear: 'DELETE FROM saved WHERE user_id = ? AND friend = ?',
    save: 'INSERT INTO saved (user_id, friend, position, name, place, lat, lon) VALUES (?, ?, ?, ?, ?, ?, ?)',
    drop: 'DELETE FROM users WHERE id = ?',
    oldSessions: 'DELETE FROM sessions WHERE expires_at < ?', oldHistory: 'DELETE FROM history WHERE meet_date < ?', oldUsers: 'DELETE FROM users WHERE seen_at < ?',
  }).map(([k, s]) => [k, db.prepare(s)]));
  const fails = new Map(); // wrong passwords per email address, kept in memory for 15 minutes
  const prune = () => { const now = Date.now(); for (const [k, f] of fails) if (f.until < now) fails.delete(k); q.oldSessions.run(now); const last = new Date(now - KEEP_HISTORY * DAY).toISOString().slice(0, 10); q.oldHistory.run(last); q.oldPlans.run(last); q.oldUsers.run(now - UNUSED); };
  prune(); const timer = setInterval(prune, 36e5); timer.unref();
  const prefs = s => { const { modes, maxTime, budget, maxWalk, maxChanges } = cleanDetails(s); return { modes, maxTime, budget, maxWalk, maxChanges }; };

  const address = s => typeof s === 'string' ? s.trim().toLowerCase() : '';
  function session(id) { const now = Date.now(), token = crypto.randomBytes(32).toString('base64url'); q.addSession.run(hash(token), id, now + SESSION); q.touch.run(now, id); return token; }
  function good(password, email) {
    if (typeof password !== 'string' || [...password].length < MIN) throw new Oops(400, `Use at least ${MIN} characters for the password`);
    if (password.length > 200) throw new Oops(400, 'That password is too long');
    if (EASY.test(password) || password.toLowerCase() === email || password.toLowerCase() === email.split('@')[0]) throw new Oops(400, 'That password is too easy to guess. Try a few random words');
  }
  // One place for every password check, so guessing is slowed down everywhere.
  async function check(email, password) {
    const k = hash(email), now = Date.now(); let f = fails.get(k); if (!f || f.until < now) f = { n: 0, until: now + WAIT };
    if (f.n >= FAILS) throw new Oops(429, 'Too many wrong passwords. Please try again in 15 minutes');
    f.n++; fails.set(k, f); // counted before checking, so many tries at once don't slip through
    const u = q.byEmail.get(email), ok = await opens(typeof password === 'string' ? password.slice(0, 200) : '', u ? u.password : await NOBODY);
    if (!u || !ok) return null; fails.delete(k); return u;
  }

  return {
    async signUp({ name, email, password }) {
      name = text(name, 24); email = address(email); if (!name) throw new Oops(400, 'Please enter your name');
      if (email.length > 254 || !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]{2,}$/.test(email)) throw new Oops(400, 'Please enter a working email address'); good(password, email);
      const taken = () => new Oops(409, 'This email already has an account. Log in instead'); if (q.byEmail.get(email)) throw taken();
      const id = crypto.randomBytes(12).toString('hex'), locked = await lock(password), now = Date.now(); if (q.byEmail.get(email)) throw taken();
      q.add.run(id, null, locked, name, email, JSON.stringify(prefs({})), now, now); return session(id);
    },
    async logIn({ email, password }) { const u = await check(address(email), password); if (!u) throw new Oops(401, 'Wrong email or password'); return session(u.id); },
    // Logs out every device; the person who changed it gets a new session.
    async changePassword(user, { current, next }) {
      if (!user.password) throw new Oops(400, 'You log in with Google, so there is no password here');
      good(next, user.email); if (!await check(user.email, current)) throw new Oops(400, 'Your current password is not right');
      const locked = await lock(next); q.password.run(locked, user.id); q.endAll.run(user.id); return session(user.id);
    },
    SESSION, close: () => clearInterval(timer),
    signIn({ googleId, name, email }) {
      const now = Date.now(); let u = q.byGoogle.get(googleId);
      if (u) q.seen.run(email.slice(0, 254), now, u.id);
      else { u = { id: crypto.randomBytes(12).toString('hex') }; q.add.run(u.id, googleId, null, text(name, 24) || 'Me', email.slice(0, 254), JSON.stringify(prefs({})), now, now); }
      return session(u.id);
    },
    // Who this cookie belongs to. fresh: the session was extended, so the cookie should be too.
    who(token) {
      if (!token) return null; const now = Date.now(), h = hash(token), u = q.session.get(h, now); if (!u) return null;
      const fresh = u.expires_at - now < SESSION - DAY; if (fresh) { q.renew.run(now + SESSION, h); q.touch.run(now, u.id); } return { ...u, fresh };
    },
    signOut(token, user, everywhere) { if (everywhere) q.endAll.run(user.id); else q.end.run(hash(token)); },
    link(user, code, personId) { q.link.run(user.id, code, personId); },
    personIn(user, code) { const l = q.linked.get(user.id, String(code).toUpperCase()); return l ? l.person_id : null; },
    // Rooms joined in this browser before signing in. The private key for each room proves it is theirs.
    claim(user, list) {
      if (!Array.isArray(list)) throw new Oops(400, 'Bad request'); const done = [];
      for (const x of list.slice(0, 50)) { const id = x && typeof x.code === 'string' && rooms.personFor(x.code, x.token); if (id) { q.link.run(user.id, x.code.toUpperCase(), id); if (q.linked.get(user.id, x.code.toUpperCase())?.person_id === id) done.push(x.code); } }
      return { done };
    },
    view(user) {
      const all = q.saved.all(user.id), pick = f => all.filter(s => s.friend === f).map(({ name, place, lat, lon }) => ({ name, place, lat, lon }));
      return {
        user: { name: user.name, email: user.email, password: !!user.password }, settings: prefs(JSON.parse(user.settings)), places: pick(0), friends: pick(1),
        plans: [...q.live.all(user.id).map(r => ({ code: r.code, title: r.title, date: r.meet_date, time: r.meet_time, place: placeName(r.final_area, r.final_venue), organiser: !!r.is_organiser, people: r.n, open: true })),
          ...q.past.all(user.id).map(r => ({ code: r.room_code, title: r.title, date: r.meet_date, time: r.meet_time, place: r.place, organiser: !!r.organiser, open: false })),
          ...q.plans.all(user.id).map(r => ({ id: r.id, date: r.meet_date, time: r.meet_time, ...spot(r.area, r.venue), people: JSON.parse(r.people), solo: true, open: true })).filter(p => p.title)],
      };
    },
    settings(user, body) { q.settings.run(text(body.name, 24) || user.name, JSON.stringify(prefs(body)), user.id); },
    // friend: 0 for places, 1 for the usual group. The whole list is replaced at once.
    save(user, friend, list) {
      if (!Array.isArray(list)) throw new Oops(400, 'Bad request'); if (list.length > MAX[friend]) throw new Oops(400, `You can save up to ${MAX[friend]}`);
      const rows = list.map(x => { const d = cleanDetails({ place: x?.place, lat: x?.lat ?? null, lon: x?.lon ?? null }), name = text(x?.name, 24); if (!name) throw new Oops(400, 'Please give it a name'); if (d.lat == null) throw new Oops(400, 'Please pick a place from the list'); return [name, d.place, d.lat, d.lon]; });
      db.exec('BEGIN IMMEDIATE'); try { q.clear.run(user.id, friend); rows.forEach((r, i) => q.save.run(user.id, friend, i, ...r)); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    // A plan made alone. With the id of one of their own plans, that plan is replaced.
    keepPlan(user, body) {
      const { date, time } = cleanPlan(body), at = cleanChoice(body.choice), list = body.people; if (!at || date !== body.date || time !== body.time) throw new Oops(400, 'Bad request');
      if (!Array.isArray(list) || list.length < 2 || list.length > 8) throw new Oops(400, 'Bad request');
      const whole = (v, max) => Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v) : null;
      const people = JSON.stringify(list.map(p => { const name = text(p?.name, 24), leave = /^\d{1,2}:\d\d [AP]M$/.test(p?.leave) ? p.leave : ''; if (!name) throw new Oops(400, 'Bad request'); return { name, color: whole(p.color, 7) ?? 0, leave, min: whole(p.min, 1440), fare: whole(p.fare, 1e5), way: text(p.way, 300) }; }));
      if (typeof body.id === 'string' && q.newPlan.run(date, time, at.area, at.venue, people, body.id, user.id).changes) return { id: body.id };
      const same = q.plans.all(user.id).find(r => r.meet_date === date && r.meet_time === time && r.area === at.area && r.venue === at.venue && r.people === people); if (same) return { id: same.id }; // confirmed twice
      if (q.planCount.get(user.id).n >= MAX_PLANS) throw new Oops(400, `You can save up to ${MAX_PLANS} plans. Remove an old one first`);
      const id = crypto.randomBytes(9).toString('base64url'); q.addPlan.run(id, user.id, date, time, at.area, at.venue, people, Date.now()); return { id };
    },
    dropPlan(user, id) { q.dropPlan.run(String(id), user.id); },
    forget(user, code) { q.forget.run(user.id, String(code)); },
    // Leaves every room too, so nothing about them stays behind.
    remove(user) { for (const l of q.links.all(user.id)) rooms.remove(l.room_code, { id: l.person_id }, 'me'); q.drop.run(user.id); },
  };
}
module.exports = { createAccounts };
