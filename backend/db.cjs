/* Storage in SQLite, using the driver built into Node. Rooms are saved here; accounts.cjs uses the same connection. */
const fs = require('fs'), path = require('path'), { DatabaseSync } = require('node:sqlite');

function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000; PRAGMA secure_delete = ON;');
  // The first version of the account tables had no passwords and was never used. Replace it, but only while it is empty.
  const cols = db.prepare("SELECT name FROM pragma_table_info('users')").all().map(c => c.name);
  if (cols.length && !cols.includes('password') && !db.prepare('SELECT COUNT(*) AS n FROM users').get().n) db.exec('DROP TABLE saved; DROP TABLE history; DROP TABLE links; DROP TABLE sessions; DROP TABLE users;');
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  // Rooms made before the ranking counted how even the trips are.
  if (!db.prepare("SELECT 1 FROM pragma_table_info('rooms') WHERE name = 'w_uneven'").get()) db.exec('ALTER TABLE rooms ADD COLUMN w_uneven REAL NOT NULL DEFAULT 0');

  db.exec('UPDATE people SET lat = ROUND(lat, 3), lon = ROUND(lon, 3) WHERE lat <> ROUND(lat, 3) OR lon <> ROUND(lon, 3)');

  const upsert = (table, key, cols) => db.prepare(`INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map(c => ':' + c).join(', ')}) ON CONFLICT(${key}) DO UPDATE SET ${cols.filter(c => c !== key).map(c => `${c} = excluded.${c}`).join(', ')}`);
  const q = {
    room: db.prepare('SELECT * FROM rooms WHERE code = ?'),
    people: db.prepare('SELECT p.*, v.area AS vote_area, v.venue AS vote_venue FROM people p LEFT JOIN votes v ON v.person_id = p.id WHERE p.room_code = ? ORDER BY p.rowid'),
    // Finished meetups about to be deleted, for the people who have an account.
    ending: db.prepare('SELECT l.user_id, r.*, p.is_organiser FROM rooms r JOIN links l ON l.room_code = r.code JOIN people p ON p.id = l.person_id WHERE r.meet_date < ? AND (r.updated_at < ? OR (r.meet_date < ? AND r.updated_at < ?))'),
    remember: db.prepare('INSERT OR REPLACE INTO history (user_id, room_code, title, meet_date, meet_time, place, organiser) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    count: db.prepare('SELECT COUNT(*) AS n FROM rooms'),
    old: db.prepare('DELETE FROM rooms WHERE updated_at < ? OR (meet_date < ? AND updated_at < ?)'),
    dropRoom: db.prepare('DELETE FROM rooms WHERE code = ?'),
    dropPerson: db.prepare('DELETE FROM people WHERE id = ?'),
    dropVote: db.prepare('DELETE FROM votes WHERE person_id = ?'),
    saveRoom: upsert('rooms', 'code', ['code', 'title', 'meet_date', 'meet_time', 'purpose', 'hours', 'spend', 'rank_mode', 'w_longest', 'w_average', 'w_fare', 'w_comfort', 'w_uneven', 'final_area', 'final_venue', 'version', 'updated_at']),
    savePerson: upsert('people', 'id', ['id', 'room_code', 'token_hash', 'is_organiser', 'name', 'color', 'place', 'lat', 'lon', 'hide_start', 'use_rail', 'use_metro', 'use_hire', 'use_car', 'use_bike', 'max_time', 'budget', 'max_walk', 'max_changes']),
    saveVote: upsert('votes', 'person_id', ['person_id', 'area', 'venue']),
  };
  const choice = (area, venue) => area == null ? null : { area, venue };

  return {
    load(code) {
      const r = q.room.get(code); if (!r) return null;
      const rows = q.people.all(code), boss = rows.find(p => p.is_organiser);
      return {
        code: r.code, title: r.title, version: r.version, touched: r.updated_at, organiser: boss ? boss.id : null, final: choice(r.final_area, r.final_venue),
        plan: { date: r.meet_date, time: r.meet_time, purpose: r.purpose, hours: r.hours, spend: r.spend, mode: r.rank_mode, weights: { longest: r.w_longest, average: r.w_average, fare: r.w_fare, comfort: r.w_comfort, uneven: r.w_uneven } },
        people: rows.map(p => ({
          id: p.id, token: p.token_hash, name: p.name, color: p.color, vote: choice(p.vote_area, p.vote_venue), place: p.place, lat: p.lat, lon: p.lon, hidden: !!p.hide_start,
          modes: { rail: !!p.use_rail, metro: !!p.use_metro, hire: !!p.use_hire, car: !!p.use_car, bike: !!p.use_bike }, maxTime: p.max_time, budget: p.budget, maxWalk: p.max_walk, maxChanges: p.max_changes,
        })),
      };
    },
    // All or nothing: a room is never left half saved.
    save(r) {
      const w = r.plan.weights;
      db.exec('BEGIN IMMEDIATE');
      try {
        q.saveRoom.run({ code: r.code, title: r.title, meet_date: r.plan.date, meet_time: r.plan.time, purpose: r.plan.purpose, hours: r.plan.hours, spend: r.plan.spend, rank_mode: r.plan.mode, w_longest: w.longest, w_average: w.average, w_fare: w.fare, w_comfort: w.comfort, w_uneven: w.uneven, final_area: r.final?.area ?? null, final_venue: r.final?.venue ?? null, version: r.version, updated_at: r.touched });
        for (const old of q.people.all(r.code)) if (!r.people.some(p => p.id === old.id)) q.dropPerson.run(old.id);
        for (const p of r.people) {
          q.savePerson.run({ id: p.id, room_code: r.code, token_hash: p.token, is_organiser: +(p.id === r.organiser), name: p.name, color: p.color, place: p.place, lat: p.lat, lon: p.lon, hide_start: +p.hidden, use_rail: +p.modes.rail, use_metro: +p.modes.metro, use_hire: +p.modes.hire, use_car: +p.modes.car, use_bike: +p.modes.bike, max_time: p.maxTime, budget: p.budget, max_walk: p.maxWalk, max_changes: p.maxChanges });
          if (p.vote) q.saveVote.run({ person_id: p.id, area: p.vote.area, venue: p.vote.venue }); else q.dropVote.run(p.id);
        }
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    remove: code => { q.dropRoom.run(code); },
    removeOld(unchanged, metBefore, recent, today, placeName) {
      for (const r of q.ending.all(today, unchanged, metBefore, recent)) q.remember.run(r.user_id, r.code, r.title, r.meet_date, r.meet_time, placeName(r.final_area, r.final_venue), r.is_organiser);
      q.old.run(unchanged, metBefore, recent);
    },
    raw: db,
    count: () => q.count.get().n,
    close: () => db.close(),
  };
}
module.exports = { openDb };
