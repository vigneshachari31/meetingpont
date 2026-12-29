/* The plan card: a picture of a finished plan to send in a chat, and the same plan as text. Used by the planner and by My plans.
 * plan: { title, area, date: Date, lat, lon, people: [{ name, color, leave, min, fare, way, private, trip }] }
 * leave is a clock time, or empty for a rough time. Starts are never shown: a drawn route begins at the first station. */
window.MH_CARD = (function () {
  const W = 1080, MAP = 700, INK = '#17181A', LIME = '#C8F23C', SOFT = '#C9C7BF', FONT = '"Plus Jakarta Sans", sans-serif';
  const day = d => d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }), clock = d => d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toUpperCase(), rs = n => '₹' + Math.round(n).toLocaleString('en-IN');
  const cost = p => `About ${p.min} min${p.fare == null ? '' : ', ' + rs(p.fare)}`;

  // WhatsApp shows *text* as bold.
  function text(plan, wa) {
    const b = x => wa ? `*${x.replace(/\*/g, '')}*` : x;
    const row = p => { const n = b(p.name + ':'); return p.private ? `${n} keeps their time private` : p.min == null ? `${n} no route found` : !p.leave ? `${n} about ${p.min} min` : `${n} leave ${p.leave}, about ${p.min} min, ${rs(p.fare)}${p.way ? '\n' + p.way : ''}`; };
    return `${b('Meeting at ' + (plan.title === plan.area ? plan.title : `${plan.title}, ${plan.area}`))}\n${day(plan.date)}, ${clock(plan.date)}\n\n${plan.people.map(row).join('\n\n')}\n\nMap: https://www.google.com/maps/search/?api=1&query=${plan.lat},${plan.lon}\nTimes and fares are estimates. Planned with MeetHalfway.`;
  }

  const wait = ms => new Promise(ok => setTimeout(ok, ms));
  // Draws the real map off screen and copies it. If the map cannot load, the card is still made, without it.
  async function drawMap(c, plan) {
    c.fillStyle = '#EAE7DE'; c.fillRect(0, 0, W, MAP);
    const box = document.createElement('div'); box.style.cssText = `position:fixed;left:-2000px;top:0;width:${W / 2}px;height:${MAP / 2}px`; box.setAttribute('aria-hidden', 'true'); box.inert = true; document.body.append(box);
    let M = null; const routes = plan.people.filter(p => p.trip), pts = [[plan.lat, plan.lon], ...routes.flatMap(p => p.trip.flatMap(l => l.pts.map(([x, y]) => [y, x])))];
    try {
      M = window.MH_MAP && MH_MAP(box, []); if (!M) return null; const map = M.map, idle = ms => Promise.race([new Promise(ok => map.once('idle', ok)), wait(ms)]);
      map.setPixelRatio(2); M.fit(pts, 'card', { top: 78, bottom: 44, left: 70, right: 70 }, routes.length ? 13.5 : 14.5); await idle(9000);
      M.setRoutes(routes.map(p => ({ color: p.color, legs: p.trip })), 'card'); await wait(1300); await idle(1500);
      await Promise.race([new Promise(ok => { map.once('render', () => { c.drawImage(map.getCanvas(), 0, 0, W, MAP); ok(); }); map.triggerRepaint(); }), wait(2000)]);
      const at = (lon, lat) => { const p = map.project([lon, lat]); return [p.x * 2, p.y * 2]; };
      return { at };
    } catch { return null; } finally { if (M) setTimeout(() => { M.map.remove(); box.remove(); }, 0); else box.remove(); }
  }
  function circle(c, x, y, r, color) { c.fillStyle = color; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill(); }
  function badge(c, x, y, r, p) { circle(c, x, y, r, p.color); c.fillStyle = '#fff'; c.font = `800 ${Math.round(r)}px ${FONT}`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(([...p.name.trim()][0] || '?').toUpperCase(), x, y + 2); c.textAlign = 'left'; c.textBaseline = 'alphabetic'; }
  // Breaks text into lines that fit, and ends the last allowed line with dots.
  function lines(c, s, width, max) {
    const out = ['']; for (const w of s.split(' ')) { const next = (out[out.length - 1] + ' ' + w).trim(); if (c.measureText(next).width <= width || !out[out.length - 1]) out[out.length - 1] = next; else out.push(w); }
    const cut = l => { while (l.length > 1 && c.measureText(l + '…').width > width) l = l.slice(0, -1); return l.trimEnd() + '…'; };
    const some = out.slice(0, max).map(l => c.measureText(l).width > width ? cut(l) : l); if (out.length > max) some[max - 1] = cut(some[max - 1]); return some;
  }

  async function make(plan) {
    await Promise.all([600, 700, 800].map(w => document.fonts.load(`${w} 30px "Plus Jakarta Sans"`))).catch(() => {});
    const k = document.createElement('canvas'), c = k.getContext('2d'), roomy = plan.people.length <= 4, X = 60, R = W - 60, INNER = R - 140;
    // Measure first, so the card is exactly as tall as the group needs.
    let size = 64; do c.font = `800 ${size}px ${FONT}`; while (c.measureText(plan.title).width > R - X && --size > 46);
    const title = lines(c, plan.title, R - X, 2);
    c.font = `600 28px ${FONT}`; const rows = plan.people.map(p => ({ p, way: p.way && p.leave && !p.private ? lines(c, p.way, INNER, roomy ? 3 : 1) : [] })), tall = r => 100 + r.way.length * 38 + 26;
    k.width = W; k.height = MAP + 62 + title.length * (size + 8) + 80 + rows.reduce((t, r) => t + tall(r), 0) + 80;
    const m = await drawMap(c, plan);
    if (m) {
      for (const p of plan.people) if (p.trip) { const [x, y] = m.at(...p.trip[0].pts[0]); circle(c, x, y, 33, '#fff'); badge(c, x, y, 28, p); }
      const [x, y] = m.at(plan.lon, plan.lat); circle(c, x, y, 48, 'rgba(200,242,60,.45)'); circle(c, x, y, 30, INK); circle(c, x, y, 18, LIME);
      // The place's name goes beside its marker, on the first side that is on the map and clear of the logo and the people.
      c.font = `800 30px ${FONT}`; const [name] = lines(c, plan.title, 460, 1), w = c.measureText(name).width + 44, mid = Math.min(W - w - 24, Math.max(24, x - w / 2)), taken = plan.people.filter(p => p.trip).map(p => m.at(...p.trip[0].pts[0]));
      const clash = ([l, t]) => (l < 24 || l + w > W - 24 || t < 20 || t + 58 > MAP - 16 ? 100 : 0) + (l < 384 && t < 136 ? 100 : 0) + taken.filter(([a, b]) => a > l - 40 && a < l + w + 40 && b > t - 40 && b < t + 98).length;
      const [left, top] = [[mid, y - 116], [mid, y + 58], [x + 60, y - 29], [x - 60 - w, y - 29]].reduce((a, b) => clash(b) < clash(a) ? b : a);
      c.fillStyle = INK; c.beginPath(); c.roundRect(left, top, w, 58, 14); c.fill(); c.fillStyle = '#fff'; c.fillText(name, left + 22, top + 40);
    }
    c.fillStyle = '#fff'; c.beginPath(); c.roundRect(40, 40, 328, 80, 20); c.fill();
    c.save(); c.translate(62, 60); c.scale(1.55, 1.55); c.strokeStyle = INK; c.lineWidth = 4.4; c.lineCap = c.lineJoin = 'round'; c.stroke(new Path2D('M4 23V5l12 10L28 5v18')); c.restore(); circle(c, 62 + 16 * 1.55, 60 + 15 * 1.55, 7.2, '#A9DB12');
    c.fillStyle = INK; c.font = `800 33px ${FONT}`; c.fillText('MeetHalfway', 124, 92);
    c.fillStyle = INK; c.fillRect(0, MAP, W, k.height - MAP);
    let y = MAP + 40; c.fillStyle = '#fff'; c.font = `800 ${size}px ${FONT}`; for (const l of title) { y += size + 8; c.fillText(l, X, y - 8); }
    y += 46; c.fillStyle = LIME; c.font = `800 35px ${FONT}`; const when = `${day(plan.date)}, ${clock(plan.date)}`; c.fillText(when, X, y);
    if (plan.area !== plan.title) { const [a] = lines(c, plan.area, R - X - c.measureText(when).width - 30, 1); c.textAlign = 'right'; c.fillText(a, R, y); c.textAlign = 'left'; }
    y += 34;
    for (const r of rows) {
      const { p } = r; c.fillStyle = 'rgba(255,255,255,.17)'; c.fillRect(X, y, R - X, 2); badge(c, X + 28, y + 52, 28, p);
      const side = p.private ? '' : p.min == null ? 'No route found' : p.leave ? 'Leave ' + p.leave : `About ${p.min} min`; c.font = `800 34px ${FONT}`; c.fillStyle = '#fff'; c.textAlign = 'right'; c.fillText(side, R, y + 64); c.textAlign = 'left';
      c.fillText(lines(c, p.name, INNER - c.measureText(side).width - 24, 1)[0], 140, y + 64);
      c.font = `600 28px ${FONT}`; c.fillStyle = SOFT; let t = y + 104; for (const l of r.way) { c.fillText(l, 140, t); t += 38; }
      c.fillText(p.private ? 'Keeps their time private' : p.min == null ? '' : p.leave ? cost(p) : 'Start is private, so this is a rough time', 140, t); y += tall(r);
    }
    c.font = `600 21px ${FONT}`; c.fillStyle = '#A8A69E'; c.fillText('Times and fares are estimates.', X, k.height - 34); if (m) { c.textAlign = 'right'; c.fillText('Map © OpenStreetMap, OpenMapTiles', R, k.height - 34); }
    return new Promise((ok, no) => k.toBlob(b => b ? ok(b) : no(new Error('Could not make the card')), 'image/png'));
  }

  const file = blob => new File([blob], 'meethalfway-plan.png', { type: 'image/png' });
  // Browsers let a page hand a picture to WhatsApp only on https (or on this computer).
  const canSend = (() => { try { return !!navigator.canShare && navigator.canShare({ files: [file(new Blob(['x'], { type: 'image/png' }))] }); } catch { return false; } })();
  function save(blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'meethalfway-plan.png'; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 6e4); }
  // True when it was handed over; false when the person closed the list.
  async function send(blob, words) { try { await navigator.share({ files: [file(blob)], text: words }); return true; } catch (e) { if (e.name === 'AbortError') return false; throw new Error('Could not open the share list. Save the picture instead.'); } }
  // The picture and its buttons. id tells several cards on one page apart.
  const buttons = canSend ? '<button type="button" class="solid" data-card="send">Send card</button><button type="button" class="line" data-card="save">Save picture</button>' : '<button type="button" class="solid" data-card="save">Save card</button>';
  const hint = canSend ? 'Choose WhatsApp in the list that opens.' : 'Then attach it in WhatsApp. On a phone, you can also press and hold the picture to share it.';
  return { make, text, send, save, canSend, buttons, hint, clock };
})();
