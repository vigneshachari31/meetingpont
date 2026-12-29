(function () {
  const net = window.MH_NET, osm = window.MH_OSM, I = window.MH_ICONS, SHOTS = window.MH_PHOTOS, E = MH.createEngine(net, osm, window.MH_ROADS, window.MH_TIMES);
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const COLORS = ['#2F6FED', '#D9531E', '#1B8F63', '#A83BB8', '#8A6A00', '#0088A0', '#CC2F63', '#5F6E22'];
  const R = MH_ROOM(E); let room = null; // the latest view of a shared room, or null when planning alone
  const MAX = COLORS.length, clock = d => d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toUpperCase();
  const rs = n => '₹' + Math.round(n).toLocaleString('en-IN');
  const dist = k => k < 0.95 ? Math.max(50, Math.round(k * 20) * 50) + ' m' : k.toFixed(1) + ' km';
  const CAT = { cafe: 'Café', restaurant: 'Restaurant', food_court: 'Food court', cinema: 'Cinema', library: 'Library', mall: 'Mall', gaming: 'Gaming', beach: 'Beach', park: 'Park', sight: 'Sight', coworking: 'Coworking' };

  // Official line colours, calmed down so they sit together. Anything new falls back to its own colour.
  const CALM = { '#C8102E': '#B85045', '#7A5230': '#8C6A4F', '#0B7A4B': '#3A7C60', '#0091B3': '#2F778F', '#1565C0': '#416AA8', '#D99A00': '#8F6714', '#D7263D': '#B04D61', '#00A19B': '#287A75' }, calm = c => CALM[c] || c;
  // A real photo, or nothing. The tile behind it shows an icon, so a missing photo still looks finished.
  // The description comes from the photo's own title on Wikimedia, so it never claims more than we know.
  const titled = p => { try { return decodeURIComponent(p[1].split('File:')[1]).replace(/\.\w+$/, '').replace(/_/g, ' ').replace(/( - panoramio.*| \(\d+\))$/, ''); } catch { return ''; } };
  const img = (p, lazy, of) => p ? `<img src="${esc(p[0])}" alt="${esc(`Photo of ${of}: ${titled(p)}`)}" ${lazy ? 'loading="lazy"' : ''}>` : '';
  // Load and error do not bubble, so listen on the way down. Inline handlers are blocked by the page's safety rules.
  document.addEventListener('load', e => { if (e.target.tagName === 'IMG') e.target.classList.add('in'); }, true);
  document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.remove(); }, true);
  const shot = v => `<span class="shot">${I[v.cat] || I.pin}${img(SHOTS.venues[v.name], true, v.name)}</span>`;
  const small = matchMedia('(max-width:860px)');
  let view = 'plan';

  const { find } = MH_PLACES(net, osm);

  // ---------- state ----------
  let uid = 1;
  const person = (name, key, extra = {}) => {
    const s = key && osm.stations[key], used = state ? state.people.map(p => p.color) : [];
    return { id: uid++, name, place: s ? s[0] : '', lat: s ? s[1] : null, lon: s ? s[2] : null, color: COLORS.find(c => !used.includes(c)) || COLORS[0], ...structuredClone(MH.DEFAULTS), ...extra };
  };
  let state = null;
  state = { people: [], purpose: 'hangout', hours: 3, spend: 300, mode: 'balanced', weights: { ...MH.MODES.balanced.weights }, area: 0, venue: null };
  const sampleGroup = () => { state.people = []; for (const [n, k] of [['Aarav', 'Borivali'], ['Riya', 'Malad'], ['Kabir', 'Andheri'], ['Meera', 'Panvel']]) state.people.push(person(n, 'rail:' + k, { maxTime: 120 })); return state.people; };
  const blank = () => { state.people = []; state.people.push(person('')); state.people.push(person('')); };
  const next = new Date(); next.setDate(next.getDate() + ((7 - next.getDay()) % 7 || 7)); next.setHours(15, 0, 0, 0);
  const pad = n => String(n).padStart(2, '0');
  $('#date').value = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`; $('#time').value = '15:00';
  $('#purpose').value = 'hangout';
  const SHORT = { hangout: 'Hang out', meal: 'Food', study: 'Study', business: 'Work', outdoors: 'Park', sights: 'Sights' };
  $('#purposes').insertAdjacentHTML('beforeend', Object.entries(MH.PURPOSES).map(([k, p]) => `<label title="${p.label}"><input type="radio" name="purpose" value="${k}">${I[k]}${SHORT[k] || p.label}</label>`).join(''));
  const syncPurpose = () => { const on = $(`#purposes [value="${$('#purpose').value}"]`); if (on) on.checked = true; }; syncPurpose();
  $('#purposes').addEventListener('change', e => { $('#purpose').value = e.target.value; e.target.closest('label').scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); $('#purpose').dispatchEvent(new Event('input')); });
  $('#hours').value = 3; $('#spend').value = 300;
  const when = () => { const d = new Date($('#date').value + 'T' + ($('#time').value || '15:00')); return isNaN(d) ? next : d; };

  // ---------- map ----------
  const M = MH_MAP('map', E.stations.map(s => ({ ...s, color: calm(s.color) }))), hasMap = !!M; let picking = null, example = null, mapUp = false;
  if (hasMap) {
    M.map.on('click', e => { if (picking) { const p = picking; stopPick(); setPlace(p, { n: 'Pinned spot', lat: e.lngLat.lat, lon: e.lngLat.lng }); } });
    for (const [k, i, t, f] of [['in', 'plus', 'Zoom in', () => M.map.zoomIn()], ['out', 'minus', 'Zoom out', () => M.map.zoomOut()], ['fit', 'gps', 'Show all', () => M.refit()], ['full', 'fit', 'Full map', () => fullMap(!document.body.classList.contains('mapfull'))]]) { const b = $(`[data-map=${k}]`); b.innerHTML = I[i] + t; b.onclick = f; }
    // Without a mouse: arrow keys move the map, Enter picks the middle.
    M.map.getCanvas().addEventListener('keydown', e => { if (!picking) return; if (e.key === 'Escape') { stopPick(); drawMap(); } if (e.key === 'Enter') { e.preventDefault(); const p = picking, c = M.map.getCenter(); stopPick(); setPlace(p, { n: 'Pinned spot', lat: c.lat, lon: c.lng }); $('#find').focus({ preventScroll: true }); } });
    const slow = setTimeout(() => { $('#mapnote').textContent = 'The map is taking a while. Everything else works without it.'; }, 9000);
    M.map.once('load', () => { mapUp = true; clearTimeout(slow); $('#mapnote').hidden = true; });
  } else { $('.mapctl').hidden = $('#mapnote').hidden = true; $('#map').innerHTML = '<p class="nomap">The map could not load. Check your internet connection. Recommendations still work.</p>'; }
  function startPick(p) { picking = p; $('#pickbar span').textContent = `Tap the map where ${p.name || 'this person'} starts`; $('#pickbar').hidden = false; $('#example').hidden = true; $('#map').classList.add('picking'); M.map.getCanvas().focus({ preventScroll: true }); if (small.matches || wide()) $('.mapwrap').scrollIntoView({ block: 'center', behavior: 'smooth' }); }
  function stopPick() { picking = null; $('#pickbar').hidden = true; $('#map').classList.remove('picking'); }
  $('#pickbar button').onclick = () => { stopPick(); drawMap(); };

  const lngLat = s => [s.lon, s.lat];
  // Road legs get a gentle bow: we know the two ends, not the exact streets.
  const bow = (a, b) => { const [x1, y1] = lngLat(a), [x2, y2] = lngLat(b), cx = (x1 + x2) / 2 - (y2 - y1) * .16, cy = (y1 + y2) / 2 + (x2 - x1) * .16; return Array.from({ length: 13 }, (_, i) => { const t = i / 12; return [(1 - t) ** 2 * x1 + 2 * t * (1 - t) * cx + t * t * x2, (1 - t) ** 2 * y1 + 2 * t * (1 - t) * cy + t * t * y2]; }); };
  const trips = (js, group) => js.map((j, i) => ({ color: group[i].color, legs: j.legs.map(l => l.type === 'ride' ? { kind: 'ride', pts: l.stops.map(lngLat) } : l.type === 'walk' ? { kind: 'walk', pts: [lngLat(l.from), lngLat(l.to)] } : { kind: 'road', pts: bow(l.from, l.to) }) }));
  const peek = v => M.peek(v, `${SHOTS.venues[v.name] ? shot(v) : ''}<b>${esc(v.name)}</b><small>${CAT[v.cat]}, ${dist(v.km)} from the centre</small>`);
  // With results on a wide screen, the page is one column and the map becomes a small box beside everyone's trips.
  const wide = () => document.body.classList.contains('broad');
  function layout() {
    const on = !small.matches && view !== 'plan' && !!(res && res.top && res.top.length), map = $('.mapwrap');
    document.body.classList.toggle('broad', on);
    $('[data-map=full]').hidden = view === 'plan' || !(res && res.top && res.top.length);
    if (on !== !!map.closest('.beside')) { if (on) $('.beside').prepend(map); else $('.col').after(map); }
    if (view === 'plan' || !(res && res.top && res.top.length)) fullMap(false);
    if (intro.next && view === 'results') { intro.next = false; setFull(true); document.body.classList.add('intro'); }
    if (hasMap) M.map.scrollZoom[on && !document.body.classList.contains('mapfull') ? 'disable' : 'enable'](); // so the wheel scrolls the page past the small map
  }
  // The same map over the whole screen. Everything behind it is switched off until it closes.
  function setFull(on) {
    const b = $('[data-map=full]'); if (on === document.body.classList.contains('mapfull')) return false; if (!on) endShow();
    document.body.classList.toggle('mapfull', on); b.innerHTML = (on ? I.close : I.fit) + (on ? 'Close map' : 'Full map'); b.setAttribute('aria-expanded', on);
    for (const x of document.querySelectorAll('.nav, #roombar, #plan-view, .trip-bar, #sliders, #results, #r-dock, #sources')) x.inert = on;
    return true;
  }
  const fullMap = on => { if (setFull(on)) drawMap(); };
  // After "Find our spot": the whole screen shows everyone's lines running to the meeting point, then the map shrinks into its place on the page.
  const SMALL = { top: 52, bottom: 44, left: 64, right: 48 }, intro = { wait: false, next: false, timer: 0, anim: null, landing: false };
  function endShow() { clearTimeout(intro.timer); if (intro.anim) { intro.anim.onfinish = null; intro.anim.cancel(); intro.anim = null; } $('#found').hidden = true; document.body.classList.remove('intro'); }
  async function revealSpot() {
    // Someone quick can get here before the map is drawn. Give it a moment, then go on without it.
    if (intro.wait) return; intro.wait = true; for (let i = 0; hasMap && !mapUp && i < 25; i++) await new Promise(r => setTimeout(r, 100)); intro.wait = false; if (view !== 'plan' || !res) return;
    intro.next = mapUp && !document.hidden && !matchMedia('(prefers-reduced-motion:reduce)').matches && !!(res && res.top.length);
    go('results', true); intro.next = false; if (!document.body.classList.contains('intro')) return heading();
    const r = res.top[state.area]; $('#found span').innerHTML = `Meet around <b>${esc(r.area.name)}</b>`; $('#found').hidden = false; $('#found button').focus({ preventScroll: true });
    intro.timer = setTimeout(shrink, 3000);
  }
  function shrink() {
    if (!document.body.classList.contains('intro') || intro.anim) return; clearTimeout(intro.timer);
    const c = document.body.classList, w = $('.mapwrap'); c.remove('mapfull'); const r = w.getBoundingClientRect(); c.add('mapfull'); $('#found').hidden = true;
    const { width: W, height: H } = w.getBoundingClientRect(), ms = 850; M.aim(r, SMALL, ms);
    intro.anim = w.animate([{ transform: 'none', clipPath: 'inset(0px 0px round 0px)' }, { transform: `translate(${r.left + r.width / 2 - W / 2}px,${r.top + r.height / 2 - H / 2}px)`, clipPath: `inset(${(H - r.height) / 2}px ${(W - r.width) / 2}px round ${small.matches ? 0 : 14}px)` }], { duration: ms, easing: 'cubic-bezier(.5,0,.2,1)', fill: 'forwards' });
    intro.anim.onfinish = () => { intro.landing = true; fullMap(false); intro.landing = false; heading(); };
  }
  const heading = () => { const h = $('#r-head h2'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); } };
  $('.mapwrap').addEventListener('click', e => { if (!e.target.closest('#example')) shrink(); });
  addEventListener('keydown', e => { if (e.key === 'Escape' && document.body.classList.contains('intro')) return shrink(); if (e.key === 'Escape' && !picking && document.body.classList.contains('mapfull')) { fullMap(false); $('[data-map=full]').focus({ preventScroll: true }); } });
  function drawMap() {
    layout(); if (!hasMap) return;
    const people = room ? room.people : state.people, onResults = view !== 'plan' && res && res.top && res.top.length;
    // Before anyone is added, the map explains the idea with an example group.
    const demo = view === 'plan' && !room && !picking && !document.body.classList.contains('joining') && !people.some(p => p.lat != null);
    if (demo && !example) { const keep = state.people, g = sampleGroup(); state.people = keep; example = E.recommend(g, { when: next, purpose: 'hangout', spend: 300, weights: MH.MODES.balanced.weights }); example.group = g; }
    $('#example').hidden = !demo;
    const R0 = demo ? example : onResults ? res : null, sel = R0 && R0.top[demo ? 0 : state.area], js = demo ? sel.journeys : onResults ? current() : null, marks = [], pts = [];
    if (demo) $('#example span').textContent = `Example: ${example.group.map(p => p.name).join(', ').replace(/, (?=[^,]*$)/, ' and ')} meet in ${sel.area.name}.`;
    M.setRoutes(js && js.every(Boolean) ? trips(js, R0.group) : [], js ? JSON.stringify([R0.group.map(p => [p.lat, p.lon, p.color]), sel.area.id, state.venue && !demo && state.venue.id, js.map(j => j && j.min)]) : '', document.body.classList.contains('intro') ? 1500 : 900);
    for (const p of demo ? example.group : people) if (p.lat != null) { pts.push([p.lat, p.lon]); marks.push({ key: (demo ? 'x' : 'p') + p.id, lat: p.lat, lon: p.lon, cls: '', z: 4, title: p.name || 'Start', html: `<div class="pin" style="--c:${p.color}">${initial(p)}</div>` }); }
    if (R0) (demo ? [sel] : R0.top).forEach((r, i) => { const on = r === sel; pts.push([r.area.lat, r.area.lon]);
      const to = on && (demo ? r.venues.list.find(v => v.id === r.place) : target(r)), at = to || r.area;
      if (on) marks.push({ key: 'core' + r.area.id, lat: at.lat, lon: at.lon, cls: '', z: 5, title: '', html: '<span class="core"></span>' });
      marks.push({ key: 'a' + r.area.id + on, lat: at.lat, lon: at.lon, cls: on ? 'on' : '', z: on ? 6 : 3, anchor: 'bottom', on, title: `${r.area.name}, longest trip ${r.m.longest} minutes`, html: `<span class="apin" ${on ? 'style="margin-bottom:20px"' : ''}>${esc(!on && small.matches ? i + 1 : on && state.venue && !demo ? state.venue.name : r.area.name)}</span>`, click: demo ? null : () => to && !state.venue ? takeVenue(to.id) : choose(i) }); });
    if (onResults) for (const v of sel.venues.list) if ((target(sel) || {}).id !== v.id) marks.push({ key: 'v' + v.id, lat: v.lat, lon: v.lon, cls: '', z: 2, title: v.name, html: `<span class="vpin">${I[v.cat] || I.pin}</span>`, click: () => { M.peek(null); takeVenue(v.id); }, hover: on => on ? peek(v) : M.peek(null) });
    M.setMarkers(marks); M.peek(null);
    const full = document.body.classList.contains('mapfull'), m = small.matches || wide() && !full, near = onResults && state.venue ? [[state.venue.lat, state.venue.lon], [sel.area.lat, sel.area.lon], ...sel.venues.list.map(v => [v.lat, v.lon])] : pts;
    M.fit(near.length === 1 ? [...near, [19.02, 72.84], [19.2, 72.97]] : near, m + view + full + JSON.stringify(near.map(p => p.map(x => (+x).toFixed(3)))), m ? { ...SMALL, bottom: demo ? 100 : SMALL.bottom } : { top: 90, bottom: 90, left: demo || view === 'plan' ? 150 : 90, right: 90 }, near === pts ? 13 : 15.5, intro.landing ? 0 : 900);
  }
  small.addEventListener('change', () => { fullMap(false); drawMap(); });
  let sized; addEventListener('resize', () => { if (document.body.classList.contains('intro')) fullMap(false); clearTimeout(sized); sized = setTimeout(() => { if (hasMap && wide()) M.refit(); }, 200); });

  // ---------- views ----------
  function go(v, push) {
    if (v === view) return; view = v; document.body.dataset.view = v; $('.col').scrollTop = 0; scrollTo(0, 0);
    if (push) history.pushState({ v }, '', location.href); if (v === 'results' && res) render(true); else drawMap();
  }
  onpopstate = e => { if (!room) go(e.state && e.state.v === 'results' && res ? 'results' : 'plan'); };
  const edit = () => history.state && history.state.v === 'results' ? history.back() : go('plan');
  $('#back').innerHTML = I.back + 'Edit'; $('#back').onclick = $('#summary').onclick = edit;
  $('#planner').onsubmit = e => {
    e.preventDefault(); if (room) return; const need = state.people.filter(p => p.lat == null), have = state.people.length - need.length;
    document.querySelectorAll('.person').forEach(li => li.classList.toggle('miss', have < 2 && need.some(p => String(p.id) === li.dataset.id)));
    if (have < 2) { $('#plan-err').textContent = have ? 'Add one more starting point.' : 'Add at least two starting points.'; const f = $('.person.miss [data-f=place]'); if (f) f.focus(); else $('#add').click(); return; }
    // Let the button say so first: on an older phone the search can take a second.
    const b = $('#find'); b.disabled = true; b.innerHTML = '<i class="spin"></i>Finding your spot';
    setTimeout(async () => { try { update(); await revealSpot(); } catch (x) { $('#plan-err').textContent = 'Something went wrong while searching. Please try again.'; console.error(x); } b.disabled = false; b.textContent = 'Find our spot'; }, 40);
  };

  // ---------- the signed-in person ----------
  // Their name and usual limits go in the first row, saved places top the place search, and saved friends are one tap away.
  let me = null, login = false, sample = false;
  function usual() { const p = state.people[0]; if (!me || room || code || sample || !p || p.name || p.lat != null) return; Object.assign(p, structuredClone(me.settings), { name: me.user.name }); }
  const regular = f => ({ name: f.name, place: f.place, lat: f.lat, lon: f.lon }), known = (list, n) => list.some(x => x.name.trim().toLowerCase() === n.trim().toLowerCase());
  const unsaved = () => state.people.slice(1).filter(p => p.name.trim() && p.lat != null && !known(me.friends, p.name));
  function renderRegulars() {
    const box = $('#regulars'), left = me && !room && !code && !sample ? me.friends.filter(f => !known(state.people, f.name)) : [], space = me && MAX - state.people.filter(p => p.name || p.lat != null).length > 0, add = space ? left : [], more = me && !room && !code && !sample && unsaved().length > 0 && me.friends.length < 12;
    box.hidden = !add.length && !more;
    box.innerHTML = (add.length ? '<span>Your group</span>' + add.map(f => `<button type="button" class="chip" data-friend="${esc(f.name)}" aria-label="Add ${esc(f.name)}">${esc(f.name)}</button>`).join('') + (add.length > 1 ? '<button type="button" class="chip" data-friend="">Add all</button>' : '') : '') + (more ? '<button type="button" class="text" data-keep>Save these friends</button>' : '');
  }
  $('#regulars').onclick = async e => {
    const b = e.target.closest('button'); if (!b) return;
    if ('keep' in b.dataset) { b.disabled = true; const list = [...me.friends, ...unsaved().map(p => regular({ ...p, name: p.name.trim() }))].slice(0, 12); try { await MH_ME.call('PUT', '/friends', { list }); me.friends = list; toast('Saved to your usual group', 'ok'); } catch (x) { toast(x.message); } return renderRegulars(); }
    for (const f of me.friends) if ((b.dataset.friend === '' || b.dataset.friend === f.name) && !known(state.people, f.name)) {
      let p = state.people.slice(1).find(p => !p.name && p.lat == null); if (!p) { if (state.people.length >= MAX) break; state.people.push(p = person('')); } Object.assign(p, regular(f));
    }
    renderPeople(); update();
  };
  MH_ME.ready.then(a => { login = a.login; if (!a.user) return; me = a; if (!room && !code) { usual(); renderPeople(); } });

  // ---------- people ----------
  const initial = p => /^Person \d$/.test(p.name) ? p.name.slice(-1) : esc((p.name || '').trim()[0] || String(state.people.indexOf(p) + 1 || '·')).toUpperCase(), face = p => `<span class="face" style="--c:${p.color}" aria-hidden="true">${initial(p)}</span>`;
  const MODE = { rail: 'Local train', metro: 'Metro', hire: 'Auto or taxi', car: 'Own car', bike: 'Two-wheeler' }, open = new Set();
  const takes = p => `<span>${Object.keys(MODE).filter(k => p.modes[k]).slice(0, 3).map(k => I[k]).join('') || I.walk}</span>Travel`;
  function setPlace(p, o) { p.place = o.n; p.lat = o.lat; p.lon = o.lon; renderPeople(); update(); }
  function renderPeople() {
    $('#people').innerHTML = state.people.map((p, i) => { const n = esc(p.name || 'this person'); return `<li class="person" data-id="${p.id}" style="--c:${p.color}">
      <div class="main">${face(p)}<input data-f="name" value="${esc(p.name)}" placeholder="${i || room ? 'Friend' : 'You'}" aria-label="Name" maxlength="24" autocomplete="off">
      <div class="combo"><input data-f="place" value="${esc(p.place)}" placeholder="${i ? 'Starting from' : 'Station or area'}" aria-label="Where ${n} starts" role="combobox" aria-expanded="false" aria-autocomplete="list" autocomplete="off" autocorrect="off" spellcheck="false"><ul role="listbox" hidden></ul></div>
      <button class="modes" data-a="edit" type="button" aria-expanded="${open.has(p.id)}" aria-label="Travel options for ${n}" >${takes(p)}</button></div>
      ${open.has(p.id) ? `<div class="prefs"><p>Happy to take</p><div class="toggles">${Object.entries(MODE).map(([k, t]) => `<label><input type="checkbox" data-m="${k}" ${p.modes[k] ? 'checked' : ''}>${I[k]}${t}</label>`).join('')}</div>
      <div class="limits"><label>Longest trip (min)<input data-n="maxTime" type="number" min="10" max="240" step="5" value="${p.maxTime}"></label><label>Total budget (₹)<input data-n="budget" type="number" min="0" step="50" value="${p.budget}"></label>
      <label>Most walking (km)<input data-n="maxWalk" type="number" min="0.2" max="5" step="0.1" value="${p.maxWalk}"></label><label>Most changes<input data-n="maxChanges" type="number" min="0" max="6" value="${p.maxChanges}"></label></div>
      ${room || state.people.length < 2 ? '' : `<button class="text" data-a="remove" type="button">Remove ${n}</button>`}</div>` : ''}${room ? `<label class="hide"><input type="checkbox" data-h ${p.hidden ? 'checked' : ''}><span>Hide my start and route from the group<small>Others see a rough time only. Show it for the fairest result.</small></span></label>` : ''}</li>`; }).join('');
    $('#add').disabled = state.people.length >= MAX; $('#clear').hidden = !!room || !state.people.some(p => p.lat != null || p.name); $('#plan-err').textContent = ''; renderRegulars();
  }
  // After choosing a place from the list, move on to the next person still missing one.
  function pickPlace(p, o) {
    if (o.friend && !p.name) p.name = o.friend;
    setPlace(p, o);
    const next = state.people.find(x => x.lat == null), row = id => P.querySelector(`[data-id="${id}"]`);
    if (next) row(next.id).querySelector('[data-f=place]').focus();
    else if (room) row(p.id).querySelector('[data-a=edit]').focus();
    else $('#find').focus({ preventScroll: true });
  }
  const who = el => state.people.find(p => String(p.id) === el.closest('.person').dataset.id);
  let hits = [], active = -1;
  function list(input) {
    const ul = input.nextElementSibling, q = input.value.trim(), typed = q && q !== who(input).place, p = who(input), own = room || p === state.people[0];
    // Saved places for yourself, saved friends for everyone else. Typing "home" finds them too.
    const mine = !me ? [] : (own ? me.places : me.friends.filter(f => !known(state.people.filter(x => x !== p), f.name) && (!p.name || known([p], f.name)))).filter(s => !typed || s.name.toLowerCase().startsWith(q.toLowerCase())).map(s => ({ n: s.place, label: s.name, k: esc(s.place), lat: s.lat, lon: s.lon, i: 'pin', friend: own ? null : s.name }));
    const found = [...mine, ...(typed ? find(q) : [])];
    hits = [...found, ...(typed && found.length ? [] : [...(isSecureContext && navigator.geolocation ? [{ act: 'gps', n: 'Use current location', i: 'gps', k: '' }] : []), ...(hasMap ? [{ act: 'pick', n: 'Pick on the map', i: 'pin', k: '' }] : [])])];
    active = typed && found.length ? 0 : -1; ul.hidden = false; input.setAttribute('aria-expanded', true);
    ul.innerHTML = (typed && !found.length ? `<li class="none">Nothing called "${esc(q)}". Try the nearest station.</li>` : '') + hits.map((o, i) => `<li role="option" data-i="${i}" aria-selected="${i === active}">${I[o.i] || I.pin}<span>${esc(o.label || o.n)}</span><small>${o.k}</small></li>`).join('');
  }
  function take(p, h) {
    if (!h.act) return pickPlace(p, h); document.activeElement.blur();
    if (h.act === 'pick') return startPick(p);
    if (!navigator.geolocation) return toast('This browser cannot share a location'); toast('Finding you');
    navigator.geolocation.getCurrentPosition(g => pickPlace(p, { n: 'Current location', lat: g.coords.latitude, lon: g.coords.longitude }), () => toast('Could not get your location. Search for a place instead.'));
  }
  const P = $('#people');
  P.addEventListener('input', e => {
    const t = e.target, p = who(t);
    if (t.dataset.f === 'name') { p.name = t.value; t.previousElementSibling.textContent = (p.name.trim()[0] || String(state.people.indexOf(p) + 1)).toUpperCase(); later(); }
    if (t.dataset.f === 'place') { t.closest('.person').classList.remove('miss'); list(t); }
    if (t.dataset.n && t.value !== '' && t.checkValidity()) { p[t.dataset.n] = +t.value; later(); }
    if ('h' in t.dataset) { p.hidden = t.checked; update(); }
    if (t.dataset.m) { p.modes[t.dataset.m] = t.checked; t.closest('.person').querySelector('.modes').innerHTML = takes(p); update(); }
  });
  P.addEventListener('focusin', e => {
    if (e.target.dataset.f !== 'place') return; e.target.select(); list(e.target);
    // On a phone the keyboard covers half the screen. Move the box to the top so the suggestions stay in view.
    const box = e.target; if (small.matches && matchMedia('(pointer: coarse)').matches) setTimeout(() => { if (document.activeElement === box) scrollTo({ top: scrollY + box.closest('.main').getBoundingClientRect().top - 12 }); }, 300);
  });
  P.addEventListener('focusout', e => { const t = e.target; if (t.dataset.f === 'place') { t.nextElementSibling.hidden = true; t.setAttribute('aria-expanded', false); const p = who(t); if (p) t.value = p.place; } });
  P.addEventListener('mousedown', e => { const li = e.target.closest('.combo li'); if (li) { e.preventDefault(); if (li.dataset.i) take(who(li), hits[li.dataset.i]); } });
  P.addEventListener('keydown', e => {
    const t = e.target; if (t.dataset.f !== 'place' || t.nextElementSibling.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!hits.length) return; active = active < 0 ? (e.key === 'ArrowDown' ? 0 : hits.length - 1) : (active + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; [...t.nextElementSibling.querySelectorAll('[data-i]')].forEach((l, i) => { l.setAttribute('aria-selected', i === active); if (i === active) l.scrollIntoView({ block: 'nearest' }); }); }
    if (e.key === 'Enter' && hits[active]) { e.preventDefault(); take(who(t), hits[active]); }
    if (e.key === 'Escape') t.nextElementSibling.hidden = true;
  });
  P.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a, p = who(b);
    if (a === 'edit') { open.has(p.id) ? open.delete(p.id) : open.add(p.id); renderPeople(); P.querySelector(`[data-id="${p.id}"] [data-a=edit]`).focus(); }
    if (a === 'remove') { state.people = state.people.filter(x => x !== p); renderPeople(); update(); }
  });
  $('#add').onclick = () => { state.people.push(person('')); renderPeople(); update(); P.lastElementChild.querySelector('[data-f=place]').focus(); };
  $('#clear').onclick = () => { blank(); sample = false; usual(); open.clear(); renderPeople(); update(); };
  $('#example button').onclick = () => { sampleGroup(); sample = true; renderPeople(); update(); revealSpot(); };

  // ---------- plan inputs ----------
  for (const id of ['date', 'time', 'purpose', 'hours', 'spend']) $('#' + id).addEventListener('input', () => { state.purpose = $('#purpose').value; state.hours = +$('#hours').value; state.spend = Math.max(0, +$('#spend').value || 0); later(); });
  const LABEL = { longest: 'Longest trip', average: 'Average trip', uneven: 'Even trips', fare: 'Highest fare', comfort: 'Less walking' };
  function renderModes() {
    $('#mode').innerHTML = [...Object.entries(MH.MODES).map(([k, m]) => [k, m.label]), ['custom', 'My own mix']].map(([k, t]) => `<option value="${k}" ${state.mode === k ? 'selected' : ''}>${t}</option>`).join('');
    $('#sliders').hidden = state.mode !== 'custom';
    $('#sliders').innerHTML = Object.entries(LABEL).map(([k, t]) => `<label>${t}<input type="range" min="0" max="100" step="5" data-w="${k}" value="${Math.round((state.weights[k] || 0) * 100)}"><output>${Math.round((state.weights[k] || 0) * 100)}</output></label>`).join('');
  }
  $('#mode').addEventListener('change', e => { state.mode = e.target.value; if (state.mode === 'custom') state.weights = { ...MH.MODES.balanced.weights }; $('#sliders').hidden = state.mode !== 'custom'; if (state.mode === 'custom') { document.querySelectorAll('[data-w]').forEach(s => { s.value = state.weights[s.dataset.w] * 100; s.nextElementSibling.value = s.value; }); } update(); });
  $('#sliders').addEventListener('input', e => { state.weights[e.target.dataset.w] = e.target.value / 100; e.target.nextElementSibling.value = e.target.value; later(); });

  // ---------- results ----------
  let res = null, timer, stripKey = ''; const later = () => { clearTimeout(timer); timer = setTimeout(update, 180); };
  function update() {
    clearTimeout(timer);
    if (room) return save();
    const group = state.people.filter(p => p.lat != null).map((p, i) => ({ ...p, name: p.name.trim() || 'Person ' + (state.people.indexOf(state.people.find(x => x.id === p.id)) + 1) }));
    state.area = 0; state.venue = null;
    if (group.length < 2) { res = null; $('#results').innerHTML = $('#r-dock').innerHTML = ''; if (view === 'results') go('plan'); else drawMap(); return; }
    res = E.recommend(group, { when: when(), purpose: state.purpose, spend: state.spend, weights: state.mode === 'custom' ? state.weights : MH.MODES[state.mode].weights });
    res.group = group; if (view === 'plan') drawMap(); else render();
  }
  function choose(i) { if (i === state.area && !state.venue) return; state.area = i; state.venue = null; render(true); }
  function pickVenue(id) { state.venue = state.venue && state.venue.id === id ? null : res.top[state.area].venues.list.find(v => v.id === id); render(); }
  // Planning alone, choosing a place finishes the plan, so go up to the summary. In a room it is only a suggestion until it's final.
  const reveal = el => { const c = $('.col'), y = el.getBoundingClientRect().top, how = matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth'; if (small.matches) scrollTo({ top: scrollY + y - 72, behavior: how }); else c.scrollTo({ top: c.scrollTop + y - c.getBoundingClientRect().top - 64, behavior: how }); };
  function takeVenue(id) {
    fullMap(false); const box = $('.col'), y = box.scrollTop; pickVenue(id); box.scrollTop = y;
    const h = !room && state.venue && $('.plan h2'), b = document.querySelector(`[data-v="${id}"]`);
    if (h) { h.focus({ preventScroll: true }); reveal($('.plan')); } else if (b) { b.focus({ preventScroll: true }); if (!room) reveal($('#spots')); }
  }
  // Until someone picks a place, an area's times, routes and map point are for its fairest place.
  const target = r => state.venue || r.place != null && r.venues.list.find(v => v.id === r.place) || null;
  const current = () => !state.venue ? res.top[state.area].journeys : state.venue.journeys || E.toVenue(res, state.venue, state.spend);

  // Five numbers for a card or the summary. Fare, walking and changes are the most for any one person. Friends who hide their start are left out of those.
  const walked = j => Math.round(j.legs.reduce((t, l) => t + (l.type === 'walk' ? l.min : 0), 0));
  function numbers(js) {
    const m = E.measure(js), open = js.filter(j => !j.hidden), soft = open.length < js.length, mine = soft && open.length === 1 && res.group[js.indexOf(open[0])].me, most = f => Math.max(...open.map(f)), a = soft ? '~' : ''; // ~ is read out as "about"
    return [['Longest trip', `${a}${m.longest} min`], ['Average trip', `${a}${Math.round(m.average)} min`], ...(open.length ? [[mine ? 'Your fare' : 'Highest fare', rs(most(j => j.fare))], [mine ? 'Your walking' : 'Walking', most(walked) + ' min'], [mine ? 'Your changes' : 'Changes', most(j => j.changes)]] : [])];
  }
  const grid = list => `<span class="nums">${list.map(([k, v]) => `<span><i>${k}</i><b>${v}</b></span>`).join('')}</span>`;
  // Labels compare only the areas on screen, and only when one of them clearly wins.
  function badges() {
    const T = res.top, tags = T.map(() => []); tags[0].push(T[0].compromise ? 'Closest fit' : state.mode === 'balanced' ? 'Best overall' : 'Top pick');
    const win = (label, f) => { const v = T.map(f), best = Math.min(...v); if (T.length > 1 && v.filter(x => x === best).length === 1) tags[v.indexOf(best)].push(label); };
    win('Fastest', r => Math.round(r.m.average)); if (!T.some(blurry)) { win('Cheapest', r => r.m.totalFare); win('Most comfortable', r => Math.round(r.m.comfort)); }
    return tags;
  }
  function why(r) {
    const g = res.group, i = r.journeys.findIndex(j => j.min === r.m.longest), f = res.baselines.fastest, out = [];
    out.push(`The longest trip is ${about(r)}${r.m.longest} min (${esc(g[i].name)}), and the average is ${about(r)}${Math.round(r.m.average)} min.`);
    if (f.area.id !== r.area.id) {
      const k = f.journeys.findIndex(j => j.min === f.m.longest), extra = r.m.total - f.m.total, save = f.m.longest - r.m.longest;
      if (save > 0) out.push(`${esc(f.area.name)} would save the group ${extra} min in total, but ${esc(g[k].name)} would travel ${f.m.longest} min.`);
      else if (extra > 0 && f.m.gap > r.m.gap) out.push(`${esc(f.area.name)} would save the group ${extra} min in total, but the trips would be less even: ${f.m.shortest} min for one person and ${f.m.longest} min for another.`);
    } else out.push('It also has the lowest total travel time for the group.');
    return out.join(' ');
  }
  // The trip in one line: each part with its name and minutes. Waiting is whatever is left, so the parts always add up to the total.
  const VERB = { walk: 'Walk', hire: 'Auto or taxi', car: 'Drive', bike: 'Ride' };
  function route(j) {
    if (j.hidden) return '';
    const parts = [];
    for (const l of j.legs) {
      if (l.min < 0.5) continue; const last = parts[parts.length - 1];
      if (l.type !== 'ride' && last && last.type === l.type) last.min += l.min;
      else parts.push(l.type === 'ride' ? { type: 'ride', icon: l.line.mode === 'metro' ? 'metro' : 'rail', name: l.line.name, min: l.min, c: calm(l.line.color) } : { type: l.type, icon: l.type, name: VERB[l.type], min: l.min });
    }
    const wait = j.min - parts.reduce((t, p) => t + Math.round(p.min), 0);
    return `<span class="route">${parts.map(p => `<span class="${p.type}" ${p.c ? `style="--c:${p.c}"` : ''}>${I[p.icon]}${esc(p.name)} <b>${Math.round(p.min)} min</b></span>`).join('')}${wait > 0 ? `<span class="wait">Waiting <b>${wait} min</b></span>` : ''}</span>`;
  }
  const spot = (x, dest) => x.line ? esc(x.name) + (x.line.mode === 'metro' ? ' metro' : ' station') : dest;
  // Fast or slow: from the real train when there is one, otherwise from the line we planned with.
  const pace = l => l.dep != null ? (/^(WR|CR)-/.test(l.line.id) ? l.skips ? ' fast' : ' slow' : '') : /Fast|Slow/.test(l.line.service) ? ' ' + l.line.service.toLowerCase() : '';
  function steps(j, destName) {
    let t = E.times(j, when()).leave; const out = [], tick = m => { t = new Date(t.getTime() + m * 6e4); };
    for (const l of j.legs) {
      const start = t;
      if (l.type === 'ride') {
        const s = l.line.stops, up = l.to.seq > l.from.seq, key = l.line.mode + ':' + s[up ? s.length - 1 : 0], n = l.stops.length - 1, kind = pace(l), real = l.dep != null, wait = Math.round(l.wait);
        out.push([real && !l.every ? new Date(t.getTime() + l.wait * 6e4) : start, `${l.line.name}${kind} to ${esc(l.to.name)}`, `From ${esc(l.from.name)}, towards ${esc(real ? l.towards : osm.stations[key][0])}. ${n} stop${n > 1 ? 's' : ''}, ${Math.round(l.min)} min${real ? `. ${l.every ? `One about every ${Math.round(l.every)} min` : `Arrives ${clock(new Date(t.getTime() + (l.wait + l.min) * 6e4))}${wait >= 8 ? `, after a ${wait} min wait` : ''}`}.` : `, after a wait of about ${Math.max(1, wait)} min.`} ${l.fare ? 'Ticket about ' + rs(l.fare) + '.' : 'Same ticket.'}`, calm(l.line.color), l.line.mode === 'metro' ? 'metro' : 'rail']);
        tick(l.min + l.wait);
      } else {
        if (l.min >= 1) {
          const m = `${Math.round(l.min)} min`;
          if (l.type === 'walk') out.push([start, l.change ? (l.from.key === l.to.key ? `Change trains at ${esc(l.to.name)}` : `Walk across to ${spot(l.to)}`) : `Walk to ${spot(l.to, destName)}`, l.change ? m : `${dist(l.km)}, ${m}`, '', 'walk']);
          else out.push([start, `${l.label} to ${spot(l.to, destName)}`, `${l.km.toFixed(1)} km, ${m}, about ${rs(l.fare)}`, '#55564F', l.type]);
        }
        tick(l.min);
      }
    }
    out.push([t, `Arrive at ${destName}`, j.early >= 10 ? `${Math.round(j.early) + MH.ARRIVE_EARLY} min before you meet. The next train is too late.` : '', '', 'pin']);
    return `<ol class="steps">${out.map(([a, b, c, col, ic]) => `<li class="${ic === 'pin' ? 'end' : ic}" ${col ? `style="--c:${col}"` : ''}><span class="g">${I[ic]}</span><time>${clock(a)}</time><b>${b}</b>${c ? `<small>${c}</small>` : ''}</li>`).join('')}</ol>`;
  }
  // OpenStreetMap writes hours as "Mo-Fr 07:00-21:00". Make that readable without changing the meaning.
  const DAYS = { Mo: 'Mon', Tu: 'Tue', We: 'Wed', Th: 'Thu', Fr: 'Fri', Sa: 'Sat', Su: 'Sun', PH: 'holidays' };
  const hours = h => h === '24/7' ? 'Open 24 hours' : esc(h.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/gi, d => DAYS[d] || DAYS[d[0].toUpperCase() + d[1].toLowerCase()]).replace(/\b(mon|tue|wed|thu|fri|sat|sun)\b/g, d => d[0].toUpperCase() + d.slice(1)).replace(/^Mon-Sun(, ?holidays)? ?/, 'Daily ').replace(/,(?=\S)/g, ', ').replace(/\boff\b/g, 'closed'));
  // When a friend hides their start, group numbers are based on their rough area, so they are marked as rough.
  const blurry = r => r.journeys.some(j => j && j.hidden), about = r => blurry(r) ? 'about ' : '';
  const routeName = j => j.names ? j.names.join(', ') || 'Walk' : j.hidden ? '' : j.kind === 'transit' ? [...new Set(j.legs.filter(l => l.type !== 'walk').map(l => l.type === 'ride' ? l.line.name : l.label))].join(', ') : j.kind === 'walk' ? 'Walk' : j.legs[0].label;

  function detail(r) {
    const js = current(), to = target(r), destName = (to || r.area).name, D = esc(destName), end = new Date(when().getTime() + state.hours * 36e5);
    if (js.some(j => !j)) return `<div class="note">Someone in the group has no route to ${D} within their settings. Pick another place.</div>` + places(r);
    const g = res.group;
    const homes = js.map(j => j.hidden ? null : E.home(j, end)), stranded = homes.map((h, i) => h && h.last && !h.by ? `<li>${esc(g[i].name)}: leave by ${clock(h.last.leave)}, or take a taxi home</li>` : '').join('');
    const bad = js.flatMap((j, i) => j.issues.map(x => `<li>${esc(g[i].name)}: ${x.text}</li>`));
    const soft = js.some(j => j.hidden), shown = js.filter(j => !j.hidden), all = shown.map(j => j.fare * 2 + state.spend), range = a => Math.min(...a) === Math.max(...a) ? rs(a[0]) : `${rs(Math.min(...a))}–${Math.round(Math.max(...a)).toLocaleString('en-IN')}`;
    return `${state.venue && !planned() ? grid(numbers(js)) : ''}
      ${bad.length ? `<div class="note">Over someone's limit here:<ul>${bad.join('')}</ul></div>` : ''}
      ${stranded ? `<div class="note">The last train home goes before you finish at ${clock(end)}:<ul>${stranded}</ul></div>` : ''}
      <p class="why">${why(r)}${shown.length ? ` ${soft && shown.length === 1 ? 'You would spend' : 'Each person spends'} about ${range(all)} in total, with travel both ways and ${rs(state.spend)} there.` : ''}</p>${ballot(r)}
      <section class="journeys"><h3>Getting to ${D}</h3>${to && !state.venue ? `<p class="mute">The fairest place in ${esc(r.area.name)}. You can pick another below.</p>` : ''}
      ${js.map((j, i) => { const h = homes[i], back = h && h.by || new Date(end.getTime() + j.min * 6e4), late = back.getHours() < 5 || back.getHours() >= 23; return `<details class="trip" data-k="${esc(g[i].id)}"><summary>${face(g[i])}<span class="nm"><b>${esc(g[i].name)}</b><small>${j.hidden ? 'Start hidden' : 'Leave ' + clock(E.times(j, when()).leave)}</small></span><span class="cost"><b>${j.hidden ? 'About ' : ''}${j.min} min</b>${j.hidden ? '' : `<small>${rs(j.fare)}</small>`}</span>${I.down}${route(j)}</summary>
        ${j.hidden ? `<p class="foot mute">${esc(g[i].name)} keeps their start private, so this is a rough time from their part of the city. They see their own route, fare and leaving time.</p>` : `${steps(j, D)}
        <p class="foot mute">${rs(j.fare * 2 + state.spend)} for the outing: ${rs(j.fare * 2)} travel both ways, ${rs(state.spend)} there. ${h && !h.by ? 'No train home by this route when you finish.' : `Home by about ${clock(back)}.`}${h && h.last ? ` Last ${h.last.metro ? 'metro' : 'train'} home this way: leave by ${clock(h.last.leave)}.` : !h && late && j.kind === 'transit' ? ' That is late, so check the last train.' : ''}${j.alternatives.length ? ` Other ways: ${j.alternatives.map(a => `${routeName(a)}, ${a.min} min, ${rs(a.fare)}`).join('; ')}.` : ''}</p>`}</details>`; }).join('')}</section>
      ${places(r)}
      <details class="more" data-k="more"><summary>Compare the options${I.down}</summary>${scoreNote(r)}${compare()}</details>`;
  }
  function dock(r) {
    const to = target(r) || r.area, query = `${to.lat},${to.lon}`;
    return `<div class="dock"><button type="button" class="${planned() || room && !room.final ? 'line wide' : 'solid'}" data-share="wa">${planned() ? 'Send as text' : 'Share on WhatsApp'}</button><button type="button" class="line" data-share="copy" aria-label="Copy plan" title="Copy plan">${I.copy}Copy</button><a class="line" target="_blank" rel="noopener" aria-label="Open in Google Maps" title="Open in Google Maps" href="https://www.google.com/maps/dir/?api=1&destination=${query}&travelmode=transit">${I.map}Map</a></div>`;
  }
  // The longest trip anyone makes to this exact place, not just to the area.
  function reach(v) {
    const js = v.journeys; if (!js || js.some(j => !j)) return '<small class="trek">No route for someone</small>';
    const soft = js.some(j => j.hidden);
    return `<small class="trek">Longest trip <strong>${soft ? 'about ' : ''}${E.measure(js).longest} min</strong>${js.some(j => j.issues.length) ? ' <span class="over">Over a limit</span>' : ''}</small>`;
  }
  function places(r) {
    if (!r.venues.list.length) return `<h3 id="spots">Places in ${esc(r.area.name)}</h3><div class="empty">${I.pin}<b>No place found here</b>We don't know a place in ${esc(r.area.name)} for this activity. You can still meet at the station, or try another area.</div>`;
    return `<h3 id="spots">Places in ${esc(r.area.name)}</h3><p class="mute">${r.area.only ? 'The time' : 'Fairest first. The time'} is the longest trip anyone makes to that place.${room || state.venue ? '' : ' <b>Choose one to finish your plan and get a card for WhatsApp.</b>'}</p><ul class="venues">${r.venues.list.map(v => { const on = !!state.venue && state.venue.id === v.id, p = SHOTS.venues[v.name]; return `<li><button type="button" class="venue" data-v="${v.id}" aria-pressed="${on}">${shot(v)}<span><b>${esc(v.name)}</b><small>${v.cuisine ? esc(v.cuisine[0].toUpperCase() + v.cuisine.slice(1)) : CAT[v.cat]}, ${dist(v.km)} from the centre${v.wheelchair === 'yes' ? ', wheelchair access' : ''}</small><small>${v.hours ? hours(v.hours) : 'Hours not listed'}</small>${reach(v)}</span><span class="take">${on ? I.check + 'Chosen' : 'Choose'}</span></button>
      ${on ? `<div class="vlinks"><a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(v.name + ', ' + r.area.name + ', Maharashtra')}">Ratings and photos on Google Maps${I.out}</a>${p ? `<span class="mute">Photo: ${esc(p[2] || 'Wikimedia Commons')}, <a target="_blank" rel="noopener" href="${esc(p[1])}">${esc(p[3])}</a></span>` : ''}</div>` : ''}</li>`; }).join('')}</ul>
      <p class="mute">${r.venues.count > r.venues.list.length ? `Showing ${r.venues.list.length} of ${r.venues.count}. ` : ''}We don't have ratings or menu prices. Pick a place to check them on Google Maps.</p>`;
  }
  function compare() {
    const rows = [], seen = new Set(), add = (r, tag) => { const k = r.area.id; if (seen.has(k)) { rows.find(x => x.r.area.id === k).tags.push(tag); return; } seen.add(k); rows.push({ r, tags: [tag] }); };
    add(res.top[0], 'Our pick'); add(res.baselines.midpoint, 'Middle of the map'); add(res.baselines.fastest, 'Lowest total time');
    const longest = Math.min(...rows.map(x => x.r.m.longest));
    const side = [['Longest trip', r => r.m.longest, ' min'], ['Average trip', r => Math.round(r.m.average), ' min'], ['Shortest trip', r => r.m.shortest, ' min', 1], ['Gap between longest and shortest', r => r.m.gap, ' min'], ['Fares, whole group one way', r => r.m.totalFare, '₹'], ['Changes, whole group', r => r.m.changes, ''], ['Walking, whole group', r => +r.m.walkKm.toFixed(1), ' km'], ['Matching places', r => r.venues.count, '', 1]].filter(([t]) => !(res.top.some(blurry) && /whole group/.test(t)));
    return `<h3>Side by side</h3><div class="tablewrap"><table><thead><tr><th></th>${res.top.map(r => `<th>${esc(r.area.name)}</th>`).join('')}</tr></thead><tbody>${side.map(([t, f, u, plain]) => { const v = res.top.map(f), best = Math.min(...v), tie = v.every(x => x === best); return `<tr><th scope="row">${t}</th>${v.map(x => `<td class="${!plain && !tie && x === best ? 'best' : ''}">${u === '₹' ? rs(x) : x + u}</td>`).join('')}</tr>`; }).join('')}</tbody></table></div>
    <h3>Compared with simpler methods</h3><div class="tablewrap"><table><thead><tr><th>Method</th><th>Area</th><th>Longest trip</th><th>Total</th></tr></thead><tbody>${rows.map(({ r, tags }) => `<tr><th scope="row">${tags.join(', ')}</th><td>${esc(r.area.name)}</td><td class="${r.m.longest === longest ? 'best' : ''}">${r.m.longest} min</td><td>${r.m.total} min</td></tr>`).join('')}</tbody></table></div>`;
  }
  function scoreNote(r) {
    const w = state.mode === 'custom' ? state.weights : MH.MODES[state.mode].weights, sum = Object.values(w).reduce((a, b) => a + b, 0), L2 = { ...LABEL, groupFare: 'Total group fare', comfort: 'Walking and changes' };
    return `<p class="mute">${r.compromise ? '' : `${esc(r.area.name)} scores ${r.score} out of 100. `}The score counts ${sum ? Object.entries(w).filter(([, v]) => v > 0).map(([k, v]) => `${L2[k].toLowerCase()} ${Math.round(v / sum * 100)}%`).join(', ') : 'nothing weighted, so ranked by total time'}. 100 would be the best area on every factor.</p>`;
  }
  // The finished plan. Alone: as soon as a place is chosen. In a room: once the organiser makes it final.
  function planned() {
    const v = state.venue; if (!room) return !!v;
    return !!room.final && room.final.area === res.top[state.area].area.id && (room.final.venue == null ? !v : !!v && v.id === room.final.venue);
  }
  function plan() {
    const r = res.top[state.area], v = state.venue, js = current(), w = when(), end = new Date(w.getTime() + state.hours * 36e5);
    if (!planned() || js.some(j => !j)) return finalNote();
    const over = js.some(j => j.issues.length), late = js.some(j => { const h = j.hidden ? null : E.home(j, end); return h && h.last && !h.by; }), p = v && SHOTS.venues[v.name];
    const next = `<div class="next">${confirmed() ? ready() : `<div class="gets"><b>Confirm to get</b><ul><li>${I.check}A picture card of this plan to send on WhatsApp</li><li>${I.check}The plan saved in your profile${user ? '' : ', if you log in'}</li></ul></div><button type="button" class="solid" data-confirm>Confirm</button>`}${room ? '' : '<button type="button" class="line" data-change>Change place</button>'}</div>`;
    return `<section class="plan" aria-label="Your plan"><p class="done" tabindex="-1">${I.check}${room ? "It's decided" : confirmed() ? 'Plan confirmed' : 'Your plan is ready'}</p><div class="two-up">${confirmed() ? next : ''}<div class="facts">
      <div class="to"><div><h2 tabindex="-1">${esc(v ? v.name : r.area.name)}</h2><p>${v ? `${CAT[v.cat]} near ${esc(r.area.name)}, ${dist(v.km)} from the centre` : `Meet in this area. Times are to ${esc((target(r) || r.area).name)}.`}</p></div>${p ? shot(v) : ''}</div>
      <p class="at"><b>${w.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</b> ${clock(w)} to ${clock(end)}</p>
      ${grid(numbers(js))}
      <h3>When to leave</h3><ul class="leave">${js.map((j, i) => `<li>${face(res.group[i])}<span>${esc(res.group[i].name)}</span><b>${j.hidden ? `about ${j.min} min away` : clock(E.times(j, w).leave)}</b></li>`).join('')}</ul>
      ${over || late ? `<p class="note">${[over && "This goes over someone's limit.", late && 'Someone misses the last train home.'].filter(Boolean).join(' ')} Details are below.</p>` : ''}</div>${confirmed() ? '' : next}</div></section>`;
  }
  // Nothing to show: say why, and offer the one thing that is most likely to help.
  function nothing(names) {
    const stuck = !room && state.people.filter(p => p.lat != null && !p.modes.hire && names.includes(p.name.trim() || 'Person ' + (state.people.indexOf(p) + 1))), who = names.map(esc).join(' and ');
    return `<div id="r-head"><div class="empty">${names.length ? I.rail : I.pin}<h2>${names.length ? 'No route found' : 'No place found'}</h2><p>${names.length ? `We couldn't get ${who} to any area at this time. Trains stop late at night, so try an earlier time${stuck && stuck.length ? ', or allow autos and taxis' : ', or allow a longer walk'}.` : 'We have no place for this activity in any area you can all reach. Try another activity.'}</p>${room ? '' : `<div class="row">${stuck.length ? '<button type="button" class="solid" data-hire>Allow autos and taxis</button>' : ''}<button type="button" class="${stuck.length ? 'line' : 'solid'}" data-edit>${names.length ? 'Change the time' : 'Change the activity'}</button></div>`}</div></div>`;
  }
  function render(fresh) {
    const kept = remember(), w = when(), R1 = $('#results');
    $('#summary').innerHTML = `<span class="faces">${res.group.slice(0, 5).map(face).join('')}</span><span>${w.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' })}, ${clock(w)}</span>`; $('#summary').setAttribute('aria-label', 'Edit plan');
    const T = { time: 'travel time', budget: 'budget', walk: 'walking', changes: 'changes' }, n = res.group.length, count = ['', 'One', 'Two', 'Three'];
    if (!res.top.length) {
      const names = [...new Set(res.skipped.unreachable.flatMap(u => u.who))]; stripKey = '';
      R1.innerHTML = nothing(names); $('#r-dock').innerHTML = ''; drawMap(); return;
    }
    if (!$('#r-detail')) { stripKey = ''; R1.innerHTML = '<div id="r-head"></div><div class="strip"></div><p class="key mute"></p><p class="credit"></p><div id="r-detail"></div>'; fresh = true; }
    const cl = res.conflicts.slice(0, 3).map(c => `<li>${esc(c.who)}'s ${T[c.type]} limit (${c.areas} of ${res.total} areas)</li>`).join('');
    const summary = plan(), done = planned() && summary; $('#r-head').innerHTML = summary + (done ? '<h3>Other areas</h3>' : !res.feasible ? `<h2>Nothing fits everyone yet</h2><p>These come closest. What gets in the way most:</p><div class="note"><ul>${cl}</ul></div>` : res.feasible < 3 ? `<h2>${count[res.feasible]} fair spot${res.feasible > 1 ? 's' : ''} for the ${n} of you</h2><p>The rest go over someone's limit, but come close.</p>` : `<h2>Three fair spots for the ${n} of you</h2>`);
    // Photos stay in place between updates so choosing another area can glide open.
    const key = JSON.stringify(res.top.map(r => [r.area.id, r.m.longest, r.compromise, room && votesFor(x => x.area === r.area.id).map(p => p.id), r.journeys.map(j => j && [j.min, j.fare, j.hidden])]).concat(state.mode)), strip = $('.strip');
    if (key !== stripKey) { stripKey = key; fresh = true; const tags = badges(); strip.innerHTML = res.top.map((r, i) => { const n = r.journeys.every(Boolean) ? numbers(r.journeys) : [['Longest trip', r.m.longest + ' min']]; return `<button type="button" class="pick" data-i="${i}" aria-label="${esc([r.area.name, ...tags[i], ...(r.compromise ? ['over a limit'] : []), ...n.map(x => x.join(' ').replace('~', 'about '))].join(', '))}"><span class="pic">${img(SHOTS.areas[r.area.id], false, r.area.name)}<span class="on-it">${I.check}Selected</span>${tally(r)}<span class="cap"><i lang="mr">${esc((net.AREAS.find(a => a.id === r.area.id) || {}).mr || '')}</i>${esc(r.area.name)}</span></span><span class="tags">${tags[i].map((t, k) => `<span ${!i && !k ? 'class="first"' : ''}>${t}</span>`).join('')}${r.compromise ? '<span class="over">Over a limit</span>' : ''}</span>${grid(n)}</button>`; }).join(''); }
    [...strip.children].forEach((b, i) => b.setAttribute('aria-pressed', i === state.area));
    const chosen = strip.children[state.area]; if (fresh) strip.scrollTo({ left: chosen.offsetLeft - (strip.clientWidth - chosen.offsetWidth) / 2, behavior: 'smooth' });
    $('.key').innerHTML = `${res.top.length > 1 ? `<span class="swipe">Swipe to compare. </span>Labels compare these ${count[res.top.length].toLowerCase()} areas only. ` : ''}${res.top.some(r => r.place != null) ? "Trips are to each area's fairest place. " : ''}Fare, walking and changes are the most for any one person, one way.${res.top.some(blurry) ? ' Friends who hide their start are left out of those.' : ''}`;
    const r = res.top[state.area], ph = SHOTS.areas[r.area.id]; $('.credit').innerHTML = ph ? `Photo: <a href="${esc(ph[1])}" target="_blank" rel="noopener">${esc(ph[2] || 'Wikimedia Commons')}, ${esc(ph[3])}</a>` : '';
    const D = $('#r-detail'); D.classList.remove('swap'); D.innerHTML = detail(r); $('#r-dock').innerHTML = current().every(Boolean) ? dock(r) : ''; if (fresh) { void D.offsetWidth; D.classList.add('swap'); }
    restore(kept); drawMap(); drawCard();
  }
  // On a phone, the card you swipe to becomes the chosen area.
  let slide; $('#results').addEventListener('scroll', e => {
    const s = e.target; if (!small.matches || !s.classList || !s.classList.contains('strip')) return; clearTimeout(slide);
    slide = setTimeout(() => { const mid = s.scrollLeft + s.clientWidth / 2, off = [...s.children].map(c => Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid)), i = off.indexOf(Math.min(...off)); if (res && i !== state.area && i >= 0) choose(i); }, 160);
  }, true);
  $('#results').addEventListener('keydown', e => {
    const c = e.target.closest('.pick'), n = c && res.top.length, to = c && { ArrowRight: state.area + 1, ArrowLeft: state.area - 1, Home: 0, End: n - 1 }[e.key]; if (!c || to == null) return;
    e.preventDefault(); const i = Math.max(0, Math.min(n - 1, to)); choose(i); $('.strip').children[i].focus({ preventScroll: true });
  });
  $('#result-view').addEventListener('click', e => {
    if (e.target.closest('[data-change]')) return takeVenue(state.venue.id);
    if (e.target.closest('[data-confirm]')) return confirmPlan();
    if (e.target.closest('[data-keep]')) { if (sure.user) return keep(); try { sessionStorage.setItem('mh-plan', JSON.stringify(body())); } catch {} location.href = '/login?next=' + encodeURIComponent('/account#plans'); return; }
    if (e.target.closest('[data-card]')) return cardClick(e.target.closest('[data-card]'));
    if (e.target.closest('[data-edit]')) return edit();
    if (e.target.closest('[data-hire]')) { for (const p of state.people) if (p.lat != null) p.modes.hire = true; renderPeople(); update(); return toast('Autos and taxis are now allowed for everyone', 'ok'); }
    const a = e.target.closest('.pick'), v = e.target.closest('.venue'), s = e.target.closest('[data-share]');
    const b = e.target.closest('[data-vote],[data-final]');
    if (b) return act(b);
    if (a) { choose(+a.dataset.i); }
    if (v) takeVenue(+v.dataset.v);
    if (s) { const text = planText(s.dataset.share === 'wa'); if (s.dataset.share === 'wa') { window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener'); toast('WhatsApp is open. Choose a chat to send your plan.', 'ok'); } else copy(text, 'Plan copied. Paste it in any chat.'); }
  });
  for (const [ev, on] of [['mouseover', true], ['mouseout', false]]) $('#results').addEventListener(ev, e => { const b = e.target.closest('.venue'); if (!b || !hasMap) return; const v = res.top[state.area].venues.list.find(v => v.id === +b.dataset.v), m = [...document.querySelectorAll('.mk')].find(x => x.getAttribute('aria-label') === v.name); if (m) m.classList.toggle('hot', on); });
  // One line of directions for the message. The first station is never named, because it gives away where someone starts.
  function way(j, dest) {
    const rides = j.legs.some(l => l.type === 'ride'), out = [], at = x => x.name + (x.line.mode === 'metro' ? ' metro' : '');
    j.legs.forEach((l, i) => {
      if (l.type === 'ride') return out.push(`${l.line.name}${pace(l)} to ${at(l.to)}`);
      if (l.min < 1 || (l.change && l.from.key === l.to.key)) return;
      const how = l.type === 'walk' ? 'walk' : l.label.toLowerCase();
      out.push(l.change ? `walk across to ${at(l.to)}` : rides && i === 0 ? `${how} to the station` : `${how} to ${dest} (${dist(l.km)})`);
    });
    const t = out.join(', then '); return t && t[0].toUpperCase() + t.slice(1);
  }
  // Starting points are left out on purpose: the plan is for the whole group chat. WhatsApp shows *text* as bold.
  function finished() {
    const r = res.top[state.area], js = current(), w = when(), to = target(r), d = to || r.area;
    return { title: d.name, area: r.area.name, date: w, lat: d.lat, lon: d.lon, people: js.map((j, i) => {
      const g = res.group[i], p = { name: g.name, color: g.color, leave: '', min: null, fare: null, way: '', private: !!(room && g.me && g.hidden), trip: null }; if (!j || p.private) return p;
      if (j.hidden) return { ...p, min: j.min };
      // On the card's map a route begins at the first station, so it never shows the exact start.
      const from = j.legs.findIndex(l => l.type === 'ride');
      return { ...p, leave: clock(E.times(j, w).leave), min: j.min, fare: j.fare, way: way(j, d.name), trip: from < 0 ? null : trips([{ legs: j.legs.slice(from) }], [g])[0].legs };
    }) };
  }
  const planText = wa => MH_CARD.text(finished(), wa);

  // ---------- confirming ----------
  // sure: the plan the person confirmed. It stops counting as soon as anything in the plan changes.
  let sure = null, card = null, user = null; MH_ME.ready.then(a => { user = a.user; });
  const planKey = () => JSON.stringify(finished()), confirmed = () => room ? planned() : !!sure && planned() && sure.key === planKey();
  const body = () => { const f = finished(), r = res.top[state.area]; return { date: $('#date').value, time: $('#time').value, choice: { area: r.area.id, venue: state.venue ? state.venue.id : null }, people: f.people.map(({ name, color, leave, min, fare, way }) => ({ name, color: Math.max(0, COLORS.indexOf(color)), leave, min, fare, way })) }; };
  function ready() {
    const note = room ? '' : sure.saved ? `<p class="kept">${I.check}<span>Saved in <a href="/account#plans">My plans</a></span></p>` : sure.busy ? '<p class="kept">Saving to My plans</p>' : `<p class="kept"><span>${sure.user ? 'Not saved in My plans.' : 'Want to keep it? Log in to save it in My plans.'}</span><button type="button" class="text" data-keep>${sure.user ? 'Try again' : 'Log in'}</button></p>`;
    return `${note}<div class="card" data-state="${card && card.url ? 'done' : card && card.failed ? 'failed' : 'busy'}">${cardBody()}</div>`;
  }
  const cardBody = () => card && card.url ? `<img src="${card.url}" alt="The plan card: place, date and when each person leaves"><div class="row">${MH_CARD.buttons}</div><p class="mute">${MH_CARD.hint}</p>` : card && card.failed ? '<p class="mute">Could not make the card. You can still send the plan as text below.</p>' : '<p class="mute" role="status">Making your card for WhatsApp. This takes a few seconds.</p>';
  // One card per plan. Drawing takes a few seconds, because it waits for the map.
  async function drawCard() {
    if (!confirmed()) return; const key = planKey(); if (card && card.key === key) return;
    if (card && card.url) URL.revokeObjectURL(card.url); const mine = card = { key };
    try { mine.blob = await MH_CARD.make(finished()); mine.url = URL.createObjectURL(mine.blob); } catch { mine.failed = true; }
    if (card !== mine) return mine.url && URL.revokeObjectURL(mine.url);
    const el = $('.plan .card'); if (el) { el.dataset.state = mine.url ? 'done' : 'failed'; el.innerHTML = cardBody(); }
  }
  async function keep() {
    const mine = sure, b = body(), who = b.date + b.people.map(p => p.name); mine.busy = true; render();
    try { const { id } = await MH_ME.call('POST', '/plans', { ...b, id: keep.last && keep.last.who === who ? keep.last.id : undefined }); keep.last = { who, id }; mine.saved = true; toast('Plan confirmed and saved in My plans', 'ok'); }
    catch (e) { if (e.status === 401) mine.user = false; toast(e.message); }
    mine.busy = false; if (sure === mine && res) render();
  }
  async function confirmPlan() {
    const me = await MH_ME.ready; sure = { key: planKey(), user: !!me.user }; if (me.user) await keep(); else { render(); toast('Plan confirmed', 'ok'); }
    const h = $('.plan .done'); if (h) { h.focus({ preventScroll: true }); reveal($('.plan')); } // the card is right under it
  }
  async function cardClick(b) {
    if (!card || !card.blob) return; if (b.dataset.card === 'save') { MH_CARD.save(card.blob); return toast('Card saved. Attach it in WhatsApp.', 'ok'); }
    try { await MH_CARD.send(card.blob, planText(true)); } catch (e) { toast(e.message); }
  }
  let tt; function toast(m, ok) { const t = $('#toast'); t.innerHTML = (ok ? I.check : '') + esc(m); t.classList.toggle('good', !!ok); t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), Math.max(2800, m.length * 70)); }

  // Works on http:// addresses too, where browsers switch the clipboard API off.
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); return toast(done, 'ok'); } catch {}
    const t = document.createElement('textarea'); t.value = text; t.readOnly = true; t.style.cssText = 'position:fixed;top:0;opacity:0;font-size:16px'; document.body.append(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {} t.remove(); toast(ok ? done : 'Could not copy. Use WhatsApp instead.', ok);
  }
  // Someone else's change redraws the results. Keep open directions and keyboard focus where they were.
  function remember() {
    const f = document.activeElement, d = f && $('#result-view').contains(f) && Object.entries(f.dataset)[0];
    return { open: [...document.querySelectorAll('#results details[open]')].map(x => x.dataset.k), focus: d && `#result-view [data-${d[0]}="${CSS.escape(d[1])}"]` };
  }
  function restore(k) { document.querySelectorAll('#results details').forEach(x => { if (k.open.includes(x.dataset.k)) x.open = true; }); if (k.focus) { const f = document.querySelector(k.focus); if (f) f.focus({ preventScroll: true }); } }

  // ---------- shared rooms ----------
  const PLAN = ['date', 'time', 'purpose', 'hours', 'spend'];
  let lanUrl = null, sent = {}, saving = null, stream = null, fresh = 0;
  const code = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const planNow = () => ({ date: $('#date').value, time: $('#time').value, purpose: $('#purpose').value, hours: +$('#hours').value, spend: +$('#spend').value || 0, mode: state.mode, weights: state.weights });
  const details = p => ({ ...(p.lat != null ? { place: p.place, lat: p.lat, lon: p.lon } : {}), modes: p.modes, maxTime: p.maxTime, budget: p.budget, maxWalk: p.maxWalk, maxChanges: p.maxChanges, ...(room ? { name: p.name, hidden: p.hidden } : {}) });
  const link = () => (lanUrl && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? lanUrl : location.origin) + '/plan?room=' + room.code;

  function save() { clearTimeout(saving); saving = setTimeout(async () => {
    const jobs = [['me', details(state.people[0])]]; if (room.organiser && !room.final) jobs.push(['plan', planNow()]);
    for (const [k, body] of jobs) { const s = JSON.stringify(body); if (sent[k] === s) continue; sent[k] = s; try { await R.put(room.code, k, body); } catch (e) { sent[k] = null; toast(e.message); } }
  }, 250); }

  async function refresh() {
    const n = ++fresh; let v;
    try { v = await R.view(code); } catch (e) { if (n === fresh) { if (e.status === 404) { if (stream) stream.close(); stream = null; gone(e); } else if (!room) gone(e); else online(false); } return; }
    online(true);
    if (n !== fresh || (room && v.joined && v.version < room.version)) return;
    if (!v.joined) { room = null; await MH_ME.ready; return joinScreen(v); }
    const before = room; show(v); if (before) news(before, v);
  }
  // The room's own connection. A short drop is normal, so wait a moment before saying anything.
  let lost; function online(ok) {
    const box = $('#offline'); if (ok) { clearTimeout(lost); lost = null; if (!box.hidden) { box.hidden = true; toast('Back online', 'ok'); } return; }
    if (!lost) lost = setTimeout(() => { box.textContent = "We can't reach the room right now. You're seeing the last version, and we keep trying."; box.hidden = false; }, 4000);
  }
  function live() {
    const s = stream = R.listen(code, v => { if (!room || v > room.version) refresh(); }); let down = false;
    s.onopen = () => { if (down) refresh(); down = false; };
    s.onerror = () => { if (stream !== s) return; down = true; if (room) online(false); if (s.readyState === 2) setTimeout(() => { if (stream === s) { live(); refresh(); } }, 8000); };
  }
  // What friends just did, in one line.
  function news(a, b) {
    const was = new Map(a.people.map(p => [p.id, p])), now = new Set(b.people.map(p => p.id)), out = [], same = (x, y) => JSON.stringify(x || null) === JSON.stringify(y || null);
    for (const p of b.people) { if (p.me) continue; const o = was.get(p.id); if (!o) out.push(`${p.name} joined`); else if (!o.ready && p.ready) out.push(`${p.name} added a start`); if (p.vote && !same(o && o.vote, p.vote)) out.push(`${p.name} voted for ${choiceName(p.vote)}`); }
    for (const p of a.people) if (!p.me && !now.has(p.id)) out.push(`${p.name} left`);
    if (!same(a.final, b.final)) out.push(b.final ? `It's decided: ${choiceName(b.final)}` : 'Voting is open again');
    if (out.length) toast(out.slice(-2).join('. '), 'ok');
  }
  function show(v) {
    const first = !room, area = res && res.top && res.top[state.area] ? res.top[state.area].area.id : null, venue = state.venue && state.venue.id; room = v;
    $('#join').hidden = true; document.body.classList.remove('joining'); view = document.body.dataset.view = 'room';
    if (first) { state.people = [{ ...v.me }]; sent.me = JSON.stringify(details(state.people[0])); if (v.me.lat == null) open.add(v.me.id); renderPeople(); }
    if (first || !v.organiser || v.final) {
      for (const k of PLAN) $('#' + k).value = v.plan[k];
      state.purpose = v.plan.purpose; state.hours = v.plan.hours; state.spend = v.plan.spend; state.mode = v.plan.mode; state.weights = { ...v.plan.weights }; syncPurpose(); renderModes(); sent.plan = JSON.stringify(planNow());
    }
    const lock = !v.organiser || !!v.final;
    document.querySelectorAll(PLAN.map(k => '#' + k).join() + ',#mode,#sliders input').forEach(x => x.disabled = lock); document.querySelectorAll('#purposes input').forEach(x => x.disabled = lock);
    $('#locknote').hidden = !lock; $('#locknote').textContent = v.final ? 'This plan is final.' : 'The organiser sets the date, time and activity.';
    $('#who-actions').hidden = $('#clear').hidden = true;
    // Once it's decided, the plan comes before the form.
    const form = $('#plan-view'), out = $('#result-view'), above = !!(out.compareDocumentPosition(form) & 4); if (above !== !!v.final) { if (v.final) form.before(out); else form.after(out); }
    renderBar(); renderOthers();
    const ready = v.people.filter(p => p.ready).length;
    if (!v.res) { res = null; state.venue = null; $('#r-dock').innerHTML = ''; $('#results').innerHTML = `<div class="empty">${I.hangout}<h3>${ready ? 'One more to go' : 'Waiting for starting points'}</h3>${ready} of ${v.people.length} ${v.people.length === 1 ? 'person has' : 'people have'} added a start. Your spots appear here once two have.</div>`; return drawMap(); }
    res = { ...v.res, group: v.res.groupIds.map(id => v.people.find(p => p.id === id)) };
    const want = first && v.final ? v.final.area : area, i = res.top.findIndex(t => t.area.id === want); state.area = Math.max(0, i); state.venue = null;
    const vid = first && v.final ? v.final.venue : venue; if (i >= 0 && vid != null) state.venue = res.top[i].venues.list.find(x => x.id === vid) || null;
    render(first);
  }
  function renderBar() {
    const local = /^(localhost|127\.0\.0\.1)$/.test(new URL(link()).hostname);
    $('#roombar').hidden = false;
    $('#roombar').innerHTML = `<div class="top"><h2>${esc(room.title)}</h2><button type="button" class="text" data-r="leave">Leave</button></div>
      <p class="mute">Send this link. Anyone who opens it can join.</p><div class="linkbox"><input readonly value="${esc(link())}" aria-label="Invite link"><button type="button" class="${room.people.length < 2 ? 'solid' : 'line'}" data-r="copy">Copy link</button><button type="button" class="line" data-r="wa">WhatsApp</button></div>
      ${local ? '<p class="note plain">This link only opens on this computer. For friends on the same Wi-Fi, start the site with <b>node backend/server.cjs --lan</b>.</p>' : ''}
      <p class="mute">Everything here is deleted ${room.organiser ? '2 days after the meetup, or <button type="button" class="text inline" data-r="wipe">delete the room now</button>' : '2 days after the meetup'}. <a href="/privacy">Privacy</a></p>`;
  }
  function renderOthers() {
    $('#others').hidden = false;
    $('#others').innerHTML = room.people.filter(p => !p.me).map(p => `<li>${face(p)}<b>${esc(p.name)}</b><span class="mute">${!p.ready ? 'Has not added a start yet' : p.hidden ? 'Ready, start hidden' : 'From ' + esc(p.place)}</span>${room.organiser ? `<button type="button" class="text" data-r="kick" data-id="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">Remove</button>` : ''}</li>`).join('') || '<li class="mute">Nobody else has joined yet. Send them the link.</li>';
  }
  const votesFor = f => room.people.filter(p => p.vote && f(p.vote));
  const choiceName = c => { const t = res && res.top.find(t => t.area.id === c.area), v = t && c.venue != null && t.venues.list.find(v => v.id === c.venue), a = net.AREAS.find(a => a.id === c.area).name; return v ? `${v.name}, ${a}` : a; };
  function tally(r) { if (!room) return ''; const v = votesFor(x => x.area === r.area.id); return v.length ? `<span class="dots" title="Votes: ${v.map(p => esc(p.name)).join(', ')}">${v.map(p => `<i style="--c:${p.color}"></i>`).join('')}</span>` : ''; }
  function ballot(r) {
    if (!room) return '';
    const v = votesFor(x => x.area === r.area.id), voters = v.length ? `<p class="mute voters">${v.length} vote${v.length > 1 ? 's' : ''}: ${v.map(p => esc(p.name)).join(', ')}</p>` : '';
    const c = { area: r.area.id, venue: state.venue ? state.venue.id : null }, same = x => x && x.area === c.area && x.venue === c.venue, name = esc(state.venue ? state.venue.name : r.area.name), mine = room.people.find(p => p.me).vote;
    if (room.final) return voters + (room.organiser ? '<div class="row ballot"><button type="button" class="line" data-final="open">Reopen voting</button></div>' : '');
    return `${voters}<div class="row ballot"><button type="button" class="${same(mine) ? 'line' : 'solid'}" data-vote="${same(mine) ? 'off' : 'on'}">${same(mine) ? 'Remove my vote' : (mine ? 'Move my vote to ' : 'Vote for ') + name}</button>${room.organiser ? `<button type="button" class="line" data-final="set">Make ${name} final</button>` : ''}</div>`;
  }
  function finalNote() { return room && room.final ? `<div class="final"><b>It's decided: ${esc(choiceName(room.final))}</b><span>${when().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(when())}. Your directions are below.</span></div>` : ''; }
  async function act(b) {
    const c = { area: res.top[state.area].area.id, venue: state.venue ? state.venue.id : null };
    try { if (b.dataset.vote) await R.put(room.code, 'vote', { choice: b.dataset.vote === 'on' ? c : null }); else await R.put(room.code, 'final', { choice: b.dataset.final === 'set' ? c : null }); await refresh(); toast(b.dataset.vote ? b.dataset.vote === 'on' ? 'Your vote is in' : 'Your vote is removed' : b.dataset.final === 'set' ? 'The plan is final. Everyone in the room can see it.' : 'Voting is open again', 'ok'); } catch (e) { toast(e.message); }
  }
  function ask(title, text, yes) { const d = $('#ask'); d.querySelector('h2').textContent = title; d.querySelector('p').textContent = text; d.querySelector('.stop-btn').textContent = yes; d.returnValue = ''; d.showModal(); return new Promise(ok => { d.onclose = () => ok(d.returnValue === 'yes'); d.querySelectorAll('button').forEach(b => b.onclick = () => d.close(b.value)); }); }
  async function roomClick(e) {
    const b = e.target.closest('[data-r]'); if (!b) return; const a = b.dataset.r;
    if (a === 'copy') copy(link(), 'Link copied. Send it to your friends.');
    if (a === 'wa') window.open('https://wa.me/?text=' + encodeURIComponent(`Join "${room.title}" on MeetHalfway. Add where you're coming from and vote on where we meet: ${link()}`), '_blank', 'noopener');
    if (a === 'leave' && await ask('Leave this room?', 'Your name, starting point and vote are deleted from it.', 'Leave')) { try { await R.remove(room.code, 'me'); location.href = '/plan'; } catch (x) { toast(x.message); } }
    if (a === 'wipe' && await ask('Delete this room?', "Everyone's names, starting points and votes are deleted now. This cannot be undone.", 'Delete room')) { try { await R.destroy(room.code); location.href = '/plan'; } catch (x) { toast(x.message); } }
    if (a === 'kick' && await ask('Remove this person?', 'Their starting point and vote go too. They can join again with the link.', 'Remove')) { try { await R.remove(room.code, b.dataset.id); } catch (x) { toast(x.message); } }
  }
  $('#roombar').addEventListener('click', roomClick); $('#others').addEventListener('click', roomClick);
  function gone(msg) { room = null; document.body.classList.add('joining'); $('#join').hidden = false; 
    const [title, text] = msg.status === 404 ? ['This room is no longer here', 'Rooms are deleted 2 days after the meetup, or when the organiser deletes them. If the meetup is still ahead, check the link with your friend.'] : msg.status ? ["We couldn't open this room", esc(msg.message) + '.'] : ["We can't reach MeetHalfway", 'Your internet may be off, or the site is having a problem. The room itself is safe.'];
    $('#join').innerHTML = `<div class="empty">${msg.status === 404 ? I.pin : I.gps}<h2>${title}</h2><p>${text}</p><div class="row">${msg.status === 404 ? '' : '<button type="button" class="solid" id="again">Try again</button>'}<a class="${msg.status === 404 ? 'solid' : 'line'}" href="/plan">Plan a new meetup</a></div></div>`; if ($('#again')) $('#again').onclick = () => location.reload(); }
  function joinScreen(v) {
    if (document.body.classList.contains('joining') && $('#join form')) return;
    document.body.classList.add('joining'); $('#join').hidden = false; const d = new Date(v.plan.date + 'T' + v.plan.time); drawMap();
    $('#join').innerHTML = `<h2>You're invited to ${esc(v.title)}</h2><p>${d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(d)}. ${MH.PURPOSES[v.plan.purpose].label}.</p><p class="mute">Already in: ${v.names.map(esc).join(', ')}</p>
      ${v.full ? '<p class="note">This room is full.</p>' : `<form><label>Your name<input name="who" maxlength="24" required autocomplete="given-name"></label><p class="err" role="alert"></p><button class="solid">Join</button></form><p class="mute">Next you add where you're coming from. Your start and route stay hidden from the group unless you choose to show them. <a href="/privacy">Privacy</a></p>`}`;
    const f = $('#join form'); if (f && me) f.who.value = me.user.name;
    if (!me && login) $('#join').insertAdjacentHTML('beforeend', `<p class="mute">Joined this room while logged in? <a href="/login?next=${encodeURIComponent(location.pathname + location.search)}">Log in</a> to open it.</p>`);
    if (f) f.onsubmit = async e => { e.preventDefault(); f.querySelector('button').disabled = true; try { await R.join(code, { name: f.who.value, details: me ? me.settings : {} }); await refresh(); } catch (x) { f.querySelector('.err').textContent = x.message; f.querySelector('button').disabled = false; } };
  }
  const dlg = $('#create'), form = dlg.querySelector('form');
  $('#invite').onclick = () => { form.who.value = ''; if (!sample) form.who.value = state.people[0] && state.people[0].name || (me ? me.user.name : ''); form.querySelector('.err').textContent = ''; dlg.showModal(); };
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  form.onsubmit = async e => { e.preventDefault(); const go = form.querySelector('.solid'); go.disabled = true;
    try { const c = await R.create({ name: form.who.value, title: form.title.value, plan: planNow(), details: sample || !state.people[0] ? {} : details(state.people[0]) }); location.href = '/plan?room=' + c; }
    catch (x) { form.querySelector('.err').textContent = x.message; go.disabled = false; } };


  // ---------- theme, sources, start ----------
  let saved = null; try { saved = localStorage.getItem('mh-look'); } catch {}
  function theme(t) { document.documentElement.dataset.theme = t; const b = $('#theme'); b.innerHTML = t === 'dark' ? I.sun + 'Light' : I.moon + 'Dark'; b.setAttribute('aria-label', t === 'dark' ? 'Light mode' : 'Dark mode'); document.querySelector('meta[name=theme-color]').content = t === 'dark' ? '#131411' : '#F7F5F0'; if (hasMap) M.theme(t); }
  $('#theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; theme(t); try { localStorage.setItem('mh-look', t); } catch {} };
  const K = { sourced: 'From a source', estimate: 'Estimated', unavailable: 'Not available' };
  $('#sources').innerHTML = `<details class="more"><summary>Where the numbers come from${I.down}</summary><ul>${net.SOURCES.map(s => `<li><b>${s.what}.</b> ${K[s.kind]}: ${s.url ? `<a href="${s.url}" target="_blank" rel="noopener">${s.note}</a>` : s.note}</li>`).join('')}</ul><p class="mute">Map data collected ${osm.built}. Area photos from Wikimedia Commons.</p></details><p class="legal"><a href="/privacy">Privacy and deleting your data</a> · <a href="/terms">Terms</a> · <a href="/contact">Contact</a></p>`;
  theme(saved === 'dark' ? 'dark' : 'light');
  renderModes();
  if (code) {
    state.people = []; // no sample group in a shared room
    document.body.classList.add('joining'); $('#join').hidden = false; $('#join').innerHTML = '<span class="sr" role="status">Opening the room</span><div class="bone" style="height:96px"></div><div class="bone" style="width:70%"></div><div class="bone" style="width:45%"></div>';
    R.info().then(i => { lanUrl = i.lanUrl; if (room) renderBar(); }, () => {});
    live();
    refresh();
  } else { history.replaceState(null, ''); blank(); renderPeople(); update(); if (/[?&]invite\b/.test(location.search)) MH_ME.ready.then(() => $('#invite').click()); }
})();
