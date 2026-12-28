(function () {
  const net = window.MH_NET, osm = window.MH_OSM, E = MH.createEngine(net, osm);
  const $ = s => document.querySelector(s);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const COLORS = ['#2F6FED', '#D9531E', '#1B8F63', '#A83BB8', '#8A6A00', '#0088A0', '#CC2F63', '#5F6E22'];
  const R = MH_ROOM(E); let room = null; // the latest view of a shared room, or null when planning alone
  const MAX = COLORS.length, clock = d => d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toUpperCase();
  const rs = n => '₹' + Math.round(n).toLocaleString('en-IN');
  const dist = k => k < 0.95 ? Math.max(50, Math.round(k * 20) * 50) + ' m' : k.toFixed(1) + ' km';
  const CAT = { cafe: 'Café', restaurant: 'Restaurant', food_court: 'Food court', cinema: 'Cinema', library: 'Library', mall: 'Mall', gaming: 'Gaming', beach: 'Beach', park: 'Park', sight: 'Sight', coworking: 'Coworking' };

  const ico = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = {
    tune: ico('<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>'), down: '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    sun: ico('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>'), moon: ico('<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z"/>'),
    copy: ico('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>'), map: ico('<path d="m9 4-5 2v14l5-2 6 2 5-2V4l-5 2-6-2ZM9 4v14M15 6v14"/>'),
    cafe: ico('<path d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V9ZM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3v2M12 3v2"/>'), restaurant: ico('<path d="M7 3v18M4 3v4a3 3 0 0 0 6 0V3M17 21v-7M17 14c-2 0-3-2-3-5s1.5-6 3-6v11Z"/>'), cinema: ico('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3V9Z"/>'),
    mall: ico('<path d="M5 8h14l1 12H4L5 8ZM9 10V7a3 3 0 0 1 6 0v3"/>'), library: ico('<path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2ZM12 6v14"/>'), park: ico('<path d="M12 21v-7M12 3 6 10h3l-4 5h14l-4-5h3l-6-7Z"/>'),
    beach: ico('<path d="M3 15c2 0 2 1.5 4.5 1.5S10 15 12 15s2.5 1.5 4.5 1.500S19 15 21 15M3 20c2 0 2 1 4.5 1S10 20 12 20s2.5 1 4.5 1S19 20 21 20"/><circle cx="12" cy="8" r="3.5"/>'), sight: ico('<path d="m12 4 2.4 5 5.6.700-4.1 3.8 1.1 5.5-5-2.700L7 19l1.1-5.500L4 9.7 9.6 9 12 4Z"/>'), coworking: ico('<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M9 8V5h6v3M3 13h18"/>'), gaming: ico('<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v3M5.5 12.500h3"/><circle cx="16.5" cy="12.5" r="1"/>'),
  }; I.food_court = I.restaurant;

  // ---------- searchable places ----------
  const INDEX = [
    ...E.stations.map(s => ({ n: s.name, k: s.mode === 'metro' ? 'Metro station' : 'Railway station', lat: s.lat, lon: s.lon, w: 0 })),
    ...osm.places.map(p => ({ n: p[0], k: p[1], lat: p[2], lon: p[3], w: p[1] === 'Area' ? 1 : 2 })),
    ...osm.venues.map(v => ({ n: v[0], k: CAT[v[1]], lat: v[2], lon: v[3], w: 3 })),
  ].map(p => ({ ...p, l: p.n.toLowerCase() }));
  function find(q) {
    q = q.trim().toLowerCase(); if (!q) return [];
    return INDEX.filter(p => p.l.includes(q)).sort((a, b) => (a.l.startsWith(q) ? 0 : 4) + a.w - (b.l.startsWith(q) ? 0 : 4) - b.w || a.l.length - b.l.length).slice(0, 8);
  }

  // ---------- state ----------
  let uid = 1;
  const person = (name, key, extra = {}) => {
    const s = key && osm.stations[key], used = state ? state.people.map(p => p.color) : [];
    return { id: uid++, name, place: s ? s[0] : '', lat: s ? s[1] : null, lon: s ? s[2] : null, color: COLORS.find(c => !used.includes(c)) || COLORS[0], ...structuredClone(MH.DEFAULTS), ...extra };
  };
  let state = null;
  state = { people: [], purpose: 'hangout', hours: 3, spend: 300, mode: 'balanced', weights: { ...MH.MODES.balanced.weights }, area: 0, venue: null };
  for (const [n, k] of [['Aarav', 'Borivali'], ['Riya', 'Malad'], ['Kabir', 'Andheri'], ['Meera', 'Panvel']]) state.people.push(person(n, 'rail:' + k, { maxTime: 120 }));
  const next = new Date(); next.setDate(next.getDate() + ((7 - next.getDay()) % 7 || 7)); next.setHours(15, 0, 0, 0);
  const pad = n => String(n).padStart(2, '0');
  $('#date').value = `${next.getFullYear()}-${pad(next.getMonth() + 1)}-${pad(next.getDate())}`; $('#time').value = '15:00';
  $('#purpose').innerHTML = Object.entries(MH.PURPOSES).map(([k, p]) => `<option value="${k}">${p.label}</option>`).join('');
  $('#hours').value = 3; $('#spend').value = 300;
  const when = () => { const d = new Date($('#date').value + 'T' + ($('#time').value || '15:00')); return isNaN(d) ? next : d; };

  // ---------- map ----------
  const hasMap = !!window.L; let map, tiles, layers, stationLayer, picking = null;
  function setTiles() { if (hasMap && !tiles) tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, className: 'tiles', attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(map); }
  if (hasMap) {
    map = L.map('map', { zoomControl: false }).setView([19.08, 72.89], 11); L.control.zoom({ position: 'bottomright' }).addTo(map);
    stationLayer = L.layerGroup(); layers = L.layerGroup().addTo(map);
    for (const s of E.stations) L.circleMarker([s.lat, s.lon], { radius: 4, color: s.color, weight: 2, fillColor: '#fff', fillOpacity: 1 }).bindTooltip(esc(s.name) + (s.mode === 'metro' ? ' metro' : '')).addTo(stationLayer);
    const vis = () => map.getZoom() >= 13 ? stationLayer.addTo(map) : stationLayer.remove();
    map.on('zoomend', vis);
    map.on('click', e => { if (picking) { const p = picking; stopPick(); setPlace(p, { n: 'Pinned spot', lat: e.latlng.lat, lon: e.latlng.lng }); } });
  } else $('#map').innerHTML = '<p class="nomap">The map could not load. Check your internet connection. Recommendations still work.</p>';
  function startPick(p) { picking = p; $('#pickbar span').textContent = `Click the map to set where ${p.name || 'this person'} starts`; $('#pickbar').hidden = false; map.getContainer().style.cursor = 'crosshair'; if (innerWidth <= 860) scrollTo({ top: 0 }); }
  function stopPick() { picking = null; $('#pickbar').hidden = true; map.getContainer().style.cursor = ''; }
  $('#pickbar button').onclick = stopPick;

  function drawMap(res, js) {
    if (!hasMap) return; layers.clearLayers(); const pts = [];
    // Shared track: nudge each person's line sideways so nobody's route hides another's.
    const nudge = (line, i) => { const el = line.getElement(), k = (i - (js.length - 1) / 2) * 5; if (el) el.style.transform = `translate(${k}px,${k * .7}px)`; };
    if (js) js.forEach((j, i) => {
      const c = res.group[i].color;
      for (const l of j.legs) {
        const line = l.type === 'ride' ? l.stops.map(s => [s.lat, s.lon]) : [[l.from.lat, l.from.lon], [l.to.lat, l.to.lon]];
        if (l.type === 'ride') nudge(L.polyline(line, { color: '#fff', weight: 8, opacity: .9, interactive: false }).addTo(layers), i);
        nudge(L.polyline(line, { color: c, weight: l.type === 'ride' ? 5 : 4, dashArray: l.type === 'walk' ? '1 8' : l.type === 'ride' ? null : '9 8', interactive: false }).addTo(layers), i);
      }
    });
    if (res && res.top[state.area]) for (const v of res.top[state.area].venues.list) { const on = state.venue && state.venue.id === v.id; L.circleMarker([v.lat, v.lon], { radius: on ? 10 : 6, color: '#101418', weight: 2, fillColor: '#FFD21F', fillOpacity: 1 }).bindTooltip(esc(v.name)).on('click', () => pickVenue(v.id)).addTo(layers); }
    for (const p of room ? room.people : state.people) if (p.lat != null) { pts.push([p.lat, p.lon]); L.marker([p.lat, p.lon], { icon: L.divIcon({ className: '', html: `<div class="pin" style="--c:${p.color}">${initial(p)}</div>`, iconSize: [30, 30] }), title: p.name }).addTo(layers); }
    if (res) res.top.forEach((r, i) => { const on = i === state.area; pts.push([r.area.lat, r.area.lon]);
      L.marker([r.area.lat, r.area.lon], { zIndexOffset: on ? 900 : 500, title: r.area.name, icon: L.divIcon({ className: '', html: `<div class="apin ${on ? 'on' : ''}">${esc(r.area.name)}</div>`, iconSize: [0, 0] }) }).on('click', () => choose(i)).addTo(layers); });
    const wide = innerWidth > 860, key = wide + JSON.stringify(pts.map(p => p.map(x => x.toFixed(3))));
    if (pts.length && key !== drawMap.key) { drawMap.key = key; map.fitBounds(pts, { paddingTopLeft: [wide ? 510 : 45, 55], paddingBottomRight: [wide ? 70 : 45, 55], maxZoom: 14, animate: false }); }
  }

  // ---------- people ----------
  const initial = p => esc((p.name || '').trim()[0] || '?').toUpperCase(), face = p => `<span class="face" style="--c:${p.color}" aria-hidden="true">${initial(p)}</span>`;
  const open = new Set();
  function setPlace(p, o) { p.place = o.n; p.lat = o.lat; p.lon = o.lon; renderPeople(); update(); }
  function renderPeople() {
    $('#people').innerHTML = state.people.map(p => `<li class="person" data-id="${p.id}" style="--c:${p.color}">
      <div class="main">${face(p)}<input data-f="name" value="${esc(p.name)}" placeholder="Name" aria-label="Name" maxlength="24">
      <div class="combo"><input data-f="place" value="${esc(p.place)}" placeholder="Starting from" aria-label="Where ${esc(p.name || 'this person')} starts" role="combobox" aria-expanded="false" aria-autocomplete="list" autocomplete="off"><ul role="listbox" hidden></ul></div>
      <button class="icon" data-a="edit" type="button" aria-expanded="${open.has(p.id)}" aria-label="Travel options for ${esc(p.name || 'this person')}" title="Travel options">${I.tune}</button></div>
      ${open.has(p.id) ? `<div class="edit"><div class="checks">${[['rail', 'Local train'], ['metro', 'Metro'], ['hire', 'Auto / taxi'], ['car', 'Own car'], ['bike', 'Two-wheeler']].map(([k, t]) => `<label><input type="checkbox" data-m="${k}" ${p.modes[k] ? 'checked' : ''}>${t}</label>`).join('')}</div>
      <div class="limits"><label>Longest trip, one way (min)<input data-n="maxTime" type="number" min="10" max="240" step="5" value="${p.maxTime}"></label><label>Budget for the outing (₹)<input data-n="budget" type="number" min="0" step="50" value="${p.budget}"></label>
      <label>Most walking (km)<input data-n="maxWalk" type="number" min="0.2" max="5" step="0.1" value="${p.maxWalk}"></label><label>Most changes<input data-n="maxChanges" type="number" min="0" max="6" value="${p.maxChanges}"></label></div>
      <div class="actions">${hasMap ? '<button class="quiet" data-a="pick" type="button">Pick start on map</button>' : ''}<button class="quiet" data-a="gps" type="button">Use my current location</button>${room ? '' : '<button class="quiet" data-a="remove" type="button">Remove</button>'}</div></div>` : ''}${room ? `<label class="hide"><input type="checkbox" data-h ${p.hidden ? 'checked' : ''}>Hide my start and route from the group</label>` : ''}</li>`).join('');
    $('#add').disabled = state.people.length >= MAX;
  }
  // After choosing a place from the list, move on to the next person still missing one.
  function pickPlace(p, o) {
    setPlace(p, o);
    const next = state.people.find(x => x.lat == null), row = id => P.querySelector(`[data-id="${id}"]`);
    if (next) row(next.id).querySelector(next.name ? '[data-f=place]' : '[data-f=name]').focus();
    else if (room) row(p.id).querySelector('[data-a=edit]').focus();
    else $('#add').focus();
  }
  const who = el => state.people.find(p => String(p.id) === el.closest('.person').dataset.id);
  let hits = [], active = -1;
  function list(input, items) {
    const ul = input.nextElementSibling; hits = items; active = items.length ? 0 : -1; ul.hidden = !input.value.trim();
    input.setAttribute('aria-expanded', !ul.hidden);
    ul.innerHTML = items.length ? items.map((o, i) => `<li role="option" data-i="${i}" aria-selected="${i === 0}">${esc(o.n)}<small>${o.k}</small></li>`).join('') : '<li>No match. Try a station or area, or pick on the map.</li>';
  }
  const P = $('#people');
  P.addEventListener('input', e => {
    const t = e.target, p = who(t);
    if (t.dataset.f === 'name') { p.name = t.value; t.previousElementSibling.textContent = (p.name.trim()[0] || '?').toUpperCase(); later(); }
    if (t.dataset.f === 'place') list(t, find(t.value));
    if (t.dataset.n && t.value !== '' && t.checkValidity()) { p[t.dataset.n] = +t.value; later(); }
    if ('h' in t.dataset) { p.hidden = t.checked; update(); }
    if (t.dataset.m) { p.modes[t.dataset.m] = t.checked; update(); }
  });
  P.addEventListener('focusin', e => { if (e.target.dataset.f === 'place') e.target.select(); });
  P.addEventListener('focusout', e => { const t = e.target; if (t.dataset.f === 'place') { t.nextElementSibling.hidden = true; t.setAttribute('aria-expanded', false); t.value = who(t).place; } });
  P.addEventListener('mousedown', e => { const li = e.target.closest('.combo li'); if (li) { e.preventDefault(); if (li.dataset.i) pickPlace(who(li), hits[li.dataset.i]); } });
  P.addEventListener('keydown', e => {
    const t = e.target; if (t.dataset.f !== 'place' || t.nextElementSibling.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!hits.length) return; active = (active + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; [...t.nextElementSibling.children].forEach((l, i) => { l.setAttribute('aria-selected', i === active); if (i === active) l.scrollIntoView({ block: 'nearest' }); }); }
    if (e.key === 'Enter' && hits[active]) { e.preventDefault(); pickPlace(who(t), hits[active]); }
    if (e.key === 'Escape') t.nextElementSibling.hidden = true;
  });
  P.addEventListener('click', e => {
    const b = e.target.closest('[data-a]'); if (!b) return; const a = b.dataset.a, p = who(b);
    if (a === 'edit') { open.has(p.id) ? open.delete(p.id) : open.add(p.id); renderPeople(); P.querySelector(`[data-id="${p.id}"] [data-a=edit]`).focus(); }
    if (a === 'remove') { state.people = state.people.filter(x => x !== p); renderPeople(); update(); }
    if (a === 'pick') startPick(p);
    if (a === 'gps') { if (!navigator.geolocation) return toast('This browser cannot share a location'); navigator.geolocation.getCurrentPosition(g => setPlace(p, { n: 'Current location', lat: g.coords.latitude, lon: g.coords.longitude }), () => toast('Could not get your location. Search for a place instead.')); }
  });
  $('#add').onclick = () => { state.people.push(person('')); renderPeople(); update(); P.lastElementChild.querySelector('input').focus(); };
  $('#clear').onclick = () => { state.people = []; state.people.push(person('')); state.people.push(person('')); open.clear(); renderPeople(); update(); $('#clear').hidden = true; P.querySelector('input').focus(); };

  // ---------- plan inputs ----------
  for (const id of ['date', 'time', 'purpose', 'hours', 'spend']) $('#' + id).addEventListener('input', () => { state.purpose = $('#purpose').value; state.hours = +$('#hours').value; state.spend = Math.max(0, +$('#spend').value || 0); later(); });
  const LABEL = { longest: 'Longest trip', average: 'Average trip', fare: 'Highest fare', comfort: 'Less walking' };
  function renderModes() {
    $('#mode').innerHTML = [...Object.entries(MH.MODES).map(([k, m]) => [k, m.label]), ['custom', 'My own mix']].map(([k, t]) => `<option value="${k}" ${state.mode === k ? 'selected' : ''}>${t}</option>`).join('');
    $('#sliders').hidden = state.mode !== 'custom';
    $('#sliders').innerHTML = Object.entries(LABEL).map(([k, t]) => `<label>${t}<input type="range" min="0" max="100" step="5" data-w="${k}" value="${Math.round((state.weights[k] || 0) * 100)}"><output>${Math.round((state.weights[k] || 0) * 100)}</output></label>`).join('');
  }
  $('#mode').addEventListener('change', e => { state.mode = e.target.value; if (state.mode === 'custom') state.weights = { ...MH.MODES.balanced.weights }; $('#sliders').hidden = state.mode !== 'custom'; if (state.mode === 'custom') { document.querySelectorAll('[data-w]').forEach(s => { s.value = state.weights[s.dataset.w] * 100; s.nextElementSibling.value = s.value; }); } update(); });
  $('#sliders').addEventListener('input', e => { state.weights[e.target.dataset.w] = e.target.value / 100; e.target.nextElementSibling.value = e.target.value; later(); });

  // ---------- results ----------
  let res = null, timer; const later = () => { clearTimeout(timer); timer = setTimeout(update, 180); };
  function update() {
    clearTimeout(timer);
    if (room) return save();
    const group = state.people.filter(p => p.lat != null).map((p, i) => ({ ...p, name: p.name.trim() || 'Person ' + (state.people.indexOf(state.people.find(x => x.id === p.id)) + 1) }));
    state.area = 0; state.venue = null;
    if (group.length < 2) { res = null; $('#results').innerHTML = '<p class="empty">Add where at least two people start from. The best areas show up here straight away.</p>'; drawMap(null); return; }
    res = E.recommend(group, { when: when(), purpose: state.purpose, spend: state.spend, weights: state.mode === 'custom' ? state.weights : MH.MODES[state.mode].weights });
    res.group = group; render();
  }
  function choose(i) { state.area = i; state.venue = null; render();  }
  function pickVenue(id) { state.venue = state.venue && state.venue.id === id ? null : res.top[state.area].venues.list.find(v => v.id === id); render(); }
  const current = () => !state.venue ? res.top[state.area].journeys : room ? state.venue.journeys : E.toVenue(res, state.venue, state.spend);

  function why(r) {
    const g = res.group, i = r.journeys.findIndex(j => j.min === r.m.longest), f = res.baselines.fastest, out = [];
    out.push(`The longest trip is ${r.m.longest} min (${esc(g[i].name)}), and the average is ${Math.round(r.m.average)} min.`);
    if (f.area.id !== r.area.id) {
      const k = f.journeys.findIndex(j => j.min === f.m.longest), extra = r.m.total - f.m.total, save = f.m.longest - r.m.longest;
      if (save > 0) out.push(`${esc(f.area.name)} would save the group ${extra} min in total, but ${esc(g[k].name)} would travel ${f.m.longest} min.`);
    } else out.push('It also has the lowest total travel time for the group.');
    return out.join(' ');
  }
  function bar(j, max) {
    if (j.hidden) return `<div class="bar" aria-hidden="true"><i class="secret" style="width:${j.min / max * 100}%"></i></div>`;
    const seg = (cls, min, c) => min < 0.5 ? '' : `<i class="${cls}" style="width:${min / max * 100}%;${c ? '--c:' + c : ''}"></i>`;
    return `<div class="bar" aria-hidden="true">${j.legs.map(l => l.type === 'ride' ? seg('wait', l.wait) + seg('ride', l.min, l.line.color) : seg(l.type, l.min)).join('')}</div>`;
  }
  const spot = (x, dest) => x.line ? esc(x.name) + (x.line.mode === 'metro' ? ' metro' : ' station') : dest;
  function steps(j, destName) {
    let t = E.times(j, when()).leave; const out = [], tick = m => { t = new Date(t.getTime() + m * 6e4); };
    for (const l of j.legs) {
      const start = t;
      if (l.type === 'ride') {
        const s = l.line.stops, up = l.to.seq > l.from.seq, key = l.line.mode + ':' + s[up ? s.length - 1 : 0], n = l.stops.length - 1, kind = /Fast|Slow/.test(l.line.service) ? ' ' + l.line.service.toLowerCase() : '';
        out.push([start, `${l.line.name}${kind} to ${esc(l.to.name)}`, `From ${esc(l.from.name)}, towards ${esc(osm.stations[key][0])}. ${n} stop${n > 1 ? 's' : ''}, ${Math.round(l.min)} min, after a wait of about ${Math.max(1, Math.round(l.wait))} min. ${l.fare ? 'Ticket about ' + rs(l.fare) + '.' : 'Same ticket.'}`, l.line.color]);
        tick(l.min + l.wait);
      } else {
        if (l.min >= 1) {
          const m = `${Math.round(l.min)} min`;
          if (l.type === 'walk') out.push([start, l.change ? (l.from.key === l.to.key ? `Change trains at ${esc(l.to.name)}` : `Walk across to ${spot(l.to)}`) : `Walk to ${spot(l.to, destName)}`, l.change ? m : `${dist(l.km)}, ${m}`]);
          else out.push([start, `${l.label} to ${spot(l.to, destName)}`, `${l.km.toFixed(1)} km, ${m}, about ${rs(l.fare)}`, l.type === 'hire' ? '#FFD21F' : 'var(--ink)']);
        }
        tick(l.min);
      }
    }
    out.push([t, `Arrive at ${destName}`, '']);
    return `<ol class="steps">${out.map(([a, b, c, col]) => `<li ${col ? `style="--c:${col}"` : ''}><time>${clock(a)}</time><b>${b}</b>${c ? `<small>${c}</small>` : ''}</li>`).join('')}</ol>`;
  }
  // OpenStreetMap writes hours as "Mo-Fr 07:00-21:00". Make that readable without changing the meaning.
  const DAYS = { Mo: 'Mon', Tu: 'Tue', We: 'Wed', Th: 'Thu', Fr: 'Fri', Sa: 'Sat', Su: 'Sun', PH: 'holidays' };
  const hours = h => h === '24/7' ? 'Open 24 hours' : esc(h.replace(/\b(Mo|Tu|We|Th|Fr|Sa|Su|PH)\b/g, d => DAYS[d]).replace(/^Mon-Sun(, ?holidays)? ?/, 'Daily ').replace(/,(?=\S)/g, ', ').replace(/\boff\b/g, 'closed'));
  const routeName = j => j.names ? j.names.join(', ') || 'Walk' : j.hidden ? '' : j.kind === 'transit' ? [...new Set(j.legs.filter(l => l.type !== 'walk').map(l => l.type === 'ride' ? l.line.name : l.label))].join(', ') : j.kind === 'walk' ? 'Walk' : j.legs[0].label;

  function detail(r) {
    const js = current(), destName = state.venue ? state.venue.name : r.area.name, D = esc(destName), end = new Date(when().getTime() + state.hours * 36e5);
    if (js.some(j => !j)) return `<div class="note">Someone in the group has no route to ${D} within their settings. Pick another place.</div>` + places(r);
    const m = E.measure(js), max = Math.max(m.longest, ...res.top.map(t => t.m.longest)), g = res.group;
    const bad = js.flatMap((j, i) => j.issues.map(x => `<li>${esc(g[i].name)}: ${x.text}</li>`)), low = Math.min(...js.map(j => j.fare));
    const query = state.venue ? `${state.venue.lat},${state.venue.lon}` : `${r.area.lat},${r.area.lon}`;
    return `<div class="board"><div class="mr" lang="mr">${esc(r.area.mr || '')}</div><div class="en ${r.area.name.length > 14 ? 'long' : ''}">${esc(r.area.name)}</div>
        <div class="facts"><div><b>${m.longest} min</b><span>longest trip</span></div><div><b>${Math.round(m.average)} min</b><span>average</span></div><div><b>${low === m.maxFare ? rs(low) : `${rs(low)}–${m.maxFare}`}</b><span>one-way fare</span></div></div></div>
      ${bad.length ? `<div class="note">Over someone's limit here:<ul>${bad.join('')}</ul></div>` : ''}
      <p class="why">${why(r)}</p>${ballot(r)}
      <h3>${state.venue ? `Getting to ${D}` : 'How everyone gets there'}</h3>
      ${js.map((j, i) => { const back = new Date(end.getTime() + j.min * 6e4), late = back.getHours() < 5 || back.getHours() >= 23; return `<details class="trip" data-k="${esc(g[i].id)}"><summary>${face(g[i])}<span class="nm"><b>${esc(g[i].name)}</b><small>Leave ${clock(E.times(j, when()).leave)}</small></span><span class="cost"><b>${j.min} min</b><small>${rs(j.fare)}</small></span>${I.down}${bar(j, max)}</summary>
        ${j.hidden ? '<p class="foot mute">This person keeps their start and route private.</p>' : steps(j, D)}
        <p class="foot mute">${rs(j.fare * 2 + state.spend)} for the outing: ${rs(j.fare * 2)} travel both ways, ${rs(state.spend)} there. Home by about ${clock(back)}.${late ? ' That is late, so check the last train.' : ''}${j.alternatives.length ? ` Other ways: ${j.alternatives.map(a => `${routeName(a)}, ${a.min} min, ${rs(a.fare)}`).join('; ')}.` : ''}</p></details>`; }).join('')}
      ${places(r)}
      <details class="more" data-k="more"><summary>Why ${esc(r.area.name)}? Compare the options${I.down}</summary>${scoreNote(r)}${compare()}</details>
      <div class="dock"><button type="button" class="solid" data-share="wa">Share on WhatsApp</button><button type="button" class="line" data-share="copy" aria-label="Copy plan" title="Copy plan">${I.copy}</button><a class="line" target="_blank" rel="noopener" aria-label="Open in Google Maps" title="Open in Google Maps" href="https://www.google.com/maps/dir/?api=1&destination=${query}&travelmode=transit">${I.map}</a></div>`;
  }
  function places(r) {
    return `<h3>Places in ${esc(r.area.name)}</h3><ul>${r.venues.list.map(v => `<li><button type="button" class="venue" data-v="${v.id}" aria-pressed="${!!state.venue && state.venue.id === v.id}"><span class="ic">${I[v.cat] || ''}</span><span><b>${esc(v.name)}</b><small>${v.cuisine ? esc(v.cuisine[0].toUpperCase() + v.cuisine.slice(1)) : CAT[v.cat]}${v.wheelchair === 'yes' ? ', wheelchair access' : ''}</small>${v.hours ? `<small>${hours(v.hours)}</small>` : ''}</span><span class="far">${dist(v.km)}</span></button></li>`).join('')}</ul>
      <p class="mute">${r.venues.count > r.venues.list.length ? `${r.venues.list.length} of ${r.venues.count} shown. ` : ''}No ratings or prices yet, so check a place is open before you go.</p>`;
  }
  function compare() {
    const rows = [], seen = new Set(), add = (r, tag) => { const k = r.area.id; if (seen.has(k)) { rows.find(x => x.r.area.id === k).tags.push(tag); return; } seen.add(k); rows.push({ r, tags: [tag] }); };
    add(res.top[0], 'Our pick'); add(res.baselines.midpoint, 'Middle of the map'); add(res.baselines.fastest, 'Lowest total time');
    const longest = Math.min(...rows.map(x => x.r.m.longest));
    return `<h3>Compared with simpler methods</h3><div class="tablewrap"><table><thead><tr><th>Method</th><th>Area</th><th>Longest trip</th><th>Total</th></tr></thead><tbody>${rows.map(({ r, tags }) => `<tr><th scope="row">${tags.join(', ')}</th><td>${esc(r.area.name)}</td><td>${r.m.longest === longest ? `<b>${r.m.longest} min</b>` : r.m.longest + ' min'}</td><td>${r.m.total} min</td></tr>`).join('')}</tbody></table></div>
    <h3>Side by side</h3><div class="tablewrap"><table><thead><tr><th></th>${res.top.map(r => `<th>${esc(r.area.name)}</th>`).join('')}</tr></thead><tbody>${[['Longest trip', r => r.m.longest + ' min'], ['Average trip', r => Math.round(r.m.average) + ' min'], ['Shortest trip', r => r.m.shortest + ' min'], ['Fares, whole group one way', r => rs(r.m.totalFare)], ['Changes, whole group', r => r.m.changes], ['Walking, whole group', r => r.m.walkKm.toFixed(1) + ' km'], ['Matching places', r => r.venues.count]].map(([t, f]) => `<tr><th scope="row">${t}</th>${res.top.map(r => `<td>${f(r)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  function scoreNote(r) {
    const w = state.mode === 'custom' ? state.weights : MH.MODES[state.mode].weights, sum = Object.values(w).reduce((a, b) => a + b, 0), L2 = { ...LABEL, groupFare: 'Total group fare', comfort: 'Walking and changes' };
    return `<p class="mute">${r.compromise ? '' : `${esc(r.area.name)} scores ${r.score} out of 100. `}The score counts ${sum ? Object.entries(w).filter(([, v]) => v > 0).map(([k, v]) => `${L2[k].toLowerCase()} ${Math.round(v / sum * 100)}%`).join(', ') : 'nothing weighted, so ranked by total time'}. 100 would be the best area on every factor.</p>`;
  }
  function render() {
    const kept = remember();
    const T = { time: 'travel time', budget: 'budget', walk: 'walking', changes: 'changes' };
    if (!res.top.length) {
      const names = [...new Set(res.skipped.unreachable.flatMap(u => u.who))];
      $('#results').innerHTML = `<div class="note">${names.length ? `No route found for ${names.map(esc).join(' and ')}. Try allowing autos and taxis, or a longer walk.` : 'No area has a place for this activity. Try another one.'}</div>`; drawMap(res); return;
    }
    let head = finalNote();
    if (!res.feasible) head += `<div class="note">No area fits everyone's limits. These come closest. What gets in the way most:<ul>${res.conflicts.slice(0, 3).map(c => `<li>${esc(c.who)}'s ${T[c.type]} limit (${c.areas} of ${res.total} areas)</li>`).join('')}</ul></div>`;
    else if (res.feasible < 3) head += `<div class="note">Only ${res.feasible} area${res.feasible > 1 ? 's fit' : ' fits'} everyone's limits. The rest are the closest compromises.</div>`;
    $('#results').innerHTML = head + `<div class="tabs">${res.top.map((r, i) => `<button type="button" class="pick" data-i="${i}" aria-pressed="${i === state.area}"><b>${i + 1}. ${esc(r.area.name)}</b>${tally(r)}<small>${r.m.longest} min max${r.compromise ? ', over a limit' : ''}</small></button>`).join('')}</div>` + detail(res.top[state.area]); restore(kept);
    drawMap(res, current().some(j => !j) ? null : current(), null);
  }
  $('#results').addEventListener('click', e => {
    const a = e.target.closest('.pick'), v = e.target.closest('.venue'), s = e.target.closest('[data-share]');
    const b = e.target.closest('[data-vote],[data-final]');
    if (b) return act(b);
    if (a) { choose(+a.dataset.i); document.querySelectorAll('.pick')[state.area].focus({ preventScroll: true }); }
    if (v) { const id = +v.dataset.v, y = $('.panel').scrollTop; pickVenue(id); $('.panel').scrollTop = y; const b = document.querySelector(`[data-v="${id}"]`); if (b) b.focus({ preventScroll: true }); }
    if (s) { const text = planText(); if (s.dataset.share === 'wa') window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener'); else copy(text, 'Plan copied'); }
  });
  // Starting points are left out on purpose: the plan is for the whole group chat.
  function planText() {
    const r = res.top[state.area], js = current(), w = when(), name = state.venue ? `${state.venue.name}, ${r.area.name}` : r.area.name, d = state.venue || r.area;
    return [`Meeting at ${name}`, `${w.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(w)}`, '', ...js.map((j, i) => j ? `${res.group[i].name}: leave ${clock(E.times(j, w).leave)}, about ${j.min} min, ${rs(j.fare)}${j.hidden ? '' : ` (${routeName(j)})`}` : `${res.group[i].name}: no route found`), '', `Map: https://www.google.com/maps/search/?api=1&query=${d.lat},${d.lon}`, 'Times and fares are estimates. Planned with MeetHalfway.'].join('\n');
  }
  let tt; function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); }

  // Works on http:// addresses too, where browsers switch the clipboard API off.
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); return toast(done); } catch {}
    const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'position:fixed;opacity:0'; document.body.append(t); t.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch {} t.remove(); toast(ok ? done : 'Could not copy. Use WhatsApp instead.');
  }
  // Someone else's change redraws the results. Keep open directions and keyboard focus where they were.
  function remember() {
    const f = document.activeElement, d = f && $('#results').contains(f) && Object.entries(f.dataset)[0];
    return { open: [...document.querySelectorAll('#results details[open]')].map(x => x.dataset.k), focus: d && `#results [data-${d[0]}="${CSS.escape(d[1])}"]` };
  }
  function restore(k) { document.querySelectorAll('#results details').forEach(x => { if (k.open.includes(x.dataset.k)) x.open = true; }); if (k.focus) { const f = document.querySelector(k.focus); if (f) f.focus({ preventScroll: true }); } }

  // ---------- shared rooms ----------
  const PLAN = ['date', 'time', 'purpose', 'hours', 'spend'];
  let lanUrl = null, sent = {}, saving = null, stream = null, fresh = 0;
  const code = (new URLSearchParams(location.search).get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const planNow = () => ({ date: $('#date').value, time: $('#time').value, purpose: $('#purpose').value, hours: +$('#hours').value, spend: +$('#spend').value || 0, mode: state.mode, weights: state.weights });
  const details = p => ({ ...(p.lat != null ? { place: p.place, lat: p.lat, lon: p.lon } : {}), modes: p.modes, maxTime: p.maxTime, budget: p.budget, maxWalk: p.maxWalk, maxChanges: p.maxChanges, ...(room ? { name: p.name, hidden: p.hidden } : {}) });
  const link = () => (lanUrl && /^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? lanUrl : location.origin) + '/?room=' + room.code;

  function save() { clearTimeout(saving); saving = setTimeout(async () => {
    const jobs = [['me', details(state.people[0])]]; if (room.organiser && !room.final) jobs.push(['plan', planNow()]);
    for (const [k, body] of jobs) { const s = JSON.stringify(body); if (sent[k] === s) continue; sent[k] = s; try { await R.put(room.code, k, body); } catch (e) { sent[k] = null; toast(e.message); } }
  }, 250); }

  async function refresh() {
    const n = ++fresh; let v;
    try { v = await R.view(code); } catch (e) { if (n === fresh) { if (e.status === 404) { if (stream) stream.close(); gone(e.message); } else if (!room) gone(e.message); else toast(e.message); } return; }
    if (n !== fresh || (room && v.joined && v.version < room.version)) return;
    if (!v.joined) { room = null; return joinScreen(v); }
    show(v);
  }
  function show(v) {
    const first = !room, area = res && res.top && res.top[state.area] ? res.top[state.area].area.id : null, venue = state.venue && state.venue.id; room = v;
    $('#join').hidden = true; document.body.classList.remove('joining');
    if (first) { state.people = [{ ...v.me }]; sent.me = JSON.stringify(details(state.people[0])); if (v.me.lat == null) open.add(v.me.id); renderPeople(); }
    if (first || !v.organiser || v.final) {
      for (const k of PLAN) $('#' + k).value = v.plan[k];
      state.purpose = v.plan.purpose; state.hours = v.plan.hours; state.spend = v.plan.spend; state.mode = v.plan.mode; state.weights = { ...v.plan.weights }; renderModes(); sent.plan = JSON.stringify(planNow());
    }
    const lock = !v.organiser || !!v.final;
    document.querySelectorAll(PLAN.map(k => '#' + k).join() + ',#mode,#sliders input').forEach(x => x.disabled = lock);
    $('.plan').title = lock ? (v.final ? 'The plan is final' : 'Set by the organiser') : '';
    $('#who-actions').hidden = $('#clear').hidden = true;
    renderBar(); renderOthers();
    const ready = v.people.filter(p => p.ready).length;
    if (!v.res) { res = null; state.venue = null; $('#results').innerHTML = `<p class="empty">${ready} of ${v.people.length} ${v.people.length === 1 ? 'person has' : 'people have'} added a start. The best areas show here once two have.</p>`; return drawMap(null); }
    res = { ...v.res, group: v.res.groupIds.map(id => v.people.find(p => p.id === id)) };
    const want = first && v.final ? v.final.area : area, i = res.top.findIndex(t => t.area.id === want); state.area = Math.max(0, i); state.venue = null;
    const vid = first && v.final ? v.final.venue : venue; if (i >= 0 && vid != null) state.venue = res.top[i].venues.list.find(x => x.id === vid) || null;
    render();
  }
  function renderBar() {
    const local = /^(localhost|127\.0\.0\.1)$/.test(new URL(link()).hostname);
    $('#roombar').hidden = false;
    $('#roombar').innerHTML = `<div class="row-head"><h2>${esc(room.title)}</h2><button type="button" class="quiet" data-r="leave">Leave</button></div>
      <p class="mute">Send this link to your friends. Opening it lets them join.</p><div class="linkbox"><input readonly value="${esc(link())}" aria-label="Invite link"><button type="button" class="solid" data-r="copy">Copy link</button><button type="button" class="line" data-r="wa">WhatsApp</button></div>
      ${local ? '<p class="note">This link only opens on this computer. For friends on the same Wi-Fi, start the site with <b>node serve.cjs --lan</b>.</p>' : ''}`;
  }
  function renderOthers() {
    $('#others').hidden = false;
    $('#others').innerHTML = room.people.filter(p => !p.me).map(p => `<li>${face(p)}<b>${esc(p.name)}</b><span class="mute">${!p.ready ? 'Has not added a start yet' : p.hidden ? 'Ready, start hidden' : 'From ' + esc(p.place)}</span>${room.organiser ? `<button type="button" class="quiet" data-r="kick" data-id="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">Remove</button>` : ''}</li>`).join('') || '<li class="mute">Nobody else has joined yet.</li>';
  }
  const votesFor = f => room.people.filter(p => p.vote && f(p.vote));
  const choiceName = c => { const t = res && res.top.find(t => t.area.id === c.area), v = t && c.venue != null && t.venues.list.find(v => v.id === c.venue), a = net.AREAS.find(a => a.id === c.area).name; return v ? `${v.name}, ${a}` : a; };
  function tally(r) { if (!room) return ''; const v = votesFor(x => x.area === r.area.id); return v.length ? `<span class="dots" title="Votes: ${v.map(p => esc(p.name)).join(', ')}">${v.map(p => `<i style="--c:${p.color}"></i>`).join('')}</span>` : ''; }
  function ballot(r) {
    if (!room) return '';
    const v = votesFor(x => x.area === r.area.id), voters = v.length ? `<p class="mute">${v.length} vote${v.length > 1 ? 's' : ''}: ${v.map(p => esc(p.name)).join(', ')}</p>` : '';
    const c = { area: r.area.id, venue: state.venue ? state.venue.id : null }, same = x => x && x.area === c.area && x.venue === c.venue, name = esc(state.venue ? state.venue.name : r.area.name), mine = room.people.find(p => p.me).vote;
    if (room.final) return voters + (room.organiser ? '<div class="actions ballot"><button type="button" class="line" data-final="open">Reopen voting</button></div>' : '');
    return `${voters}<div class="actions ballot"><button type="button" class="${same(mine) ? 'line' : 'solid'}" data-vote="${same(mine) ? 'off' : 'on'}">${same(mine) ? 'Remove my vote' : (mine ? 'Move my vote to ' : 'Vote for ') + name}</button>${room.organiser ? `<button type="button" class="line" data-final="set">Make ${name} final</button>` : ''}</div>`;
  }
  function finalNote() { return room && room.final ? `<div class="final"><b>It's decided: ${esc(choiceName(room.final))}</b><span>${when().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(when())}. Your directions are below.</span></div>` : ''; }
  async function act(b) {
    const c = { area: res.top[state.area].area.id, venue: state.venue ? state.venue.id : null };
    try { if (b.dataset.vote) await R.put(room.code, 'vote', { choice: b.dataset.vote === 'on' ? c : null }); else await R.put(room.code, 'final', { choice: b.dataset.final === 'set' ? c : null }); await refresh(); } catch (e) { toast(e.message); }
  }
  async function roomClick(e) {
    const b = e.target.closest('[data-r]'); if (!b) return; const a = b.dataset.r;
    if (a === 'copy') copy(link(), 'Link copied');
    if (a === 'wa') window.open('https://wa.me/?text=' + encodeURIComponent(`Join "${room.title}" on MeetHalfway. Add where you're coming from and vote on where we meet: ${link()}`), '_blank', 'noopener');
    if (a === 'leave' && confirm('Leave this room? Your details and vote will be removed.')) { try { await R.remove(room.code, 'me'); location.href = '/'; } catch (x) { toast(x.message); } }
    if (a === 'kick' && confirm('Remove this person from the room?')) { try { await R.remove(room.code, b.dataset.id); } catch (x) { toast(x.message); } }
  }
  $('#roombar').addEventListener('click', roomClick); $('#others').addEventListener('click', roomClick);
  function gone(msg) { room = null; document.body.classList.add('joining'); $('#join').hidden = false; $('#join').innerHTML = `<h2>Could not open this room</h2><p>${esc(msg)}.</p><p><a href="/">Plan a new meetup</a></p>`; }
  function joinScreen(v) {
    if (document.body.classList.contains('joining') && $('#join form')) return;
    document.body.classList.add('joining'); $('#join').hidden = false; const d = new Date(v.plan.date + 'T' + v.plan.time); drawMap(null);
    $('#join').innerHTML = `<h2>You're invited to ${esc(v.title)}</h2><p>${d.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}, ${clock(d)}. ${MH.PURPOSES[v.plan.purpose].label}.</p><p class="mute">Already in: ${v.names.map(esc).join(', ')}</p>
      ${v.full ? '<p class="note">This room is full.</p>' : `<form><label>Your name<input name="who" maxlength="24" required autocomplete="given-name"></label><p class="err" role="alert"></p><button class="solid">Join</button></form><p class="mute">Next you add where you're coming from. Your start and route stay hidden from the group unless you choose to show them.</p>`}`;
    const f = $('#join form'); if (f) f.onsubmit = async e => { e.preventDefault(); f.querySelector('button').disabled = true; try { await R.join(code, { name: f.who.value }); await refresh(); } catch (x) { f.querySelector('.err').textContent = x.message; f.querySelector('button').disabled = false; } };
  }
  const dlg = $('#create'), form = dlg.querySelector('form'); let sample = true;
  $('#invite').onclick = () => { if (!sample) form.who.value = state.people[0] ? state.people[0].name : ''; form.querySelector('.err').textContent = ''; dlg.showModal(); };
  dlg.querySelector('[data-close]').onclick = () => dlg.close();
  form.onsubmit = async e => { e.preventDefault(); const go = form.querySelector('.solid'); go.disabled = true;
    try { const c = await R.create({ name: form.who.value, title: form.title.value, plan: planNow(), details: sample || !state.people[0] ? {} : details(state.people[0]) }); location.href = '/?room=' + c; }
    catch (x) { form.querySelector('.err').textContent = x.message; go.disabled = false; } };
  $('#clear').addEventListener('click', () => { sample = false; });

  // ---------- theme, sources, start ----------
  let saved = null; try { saved = localStorage.getItem('mh-look'); } catch {}
  function theme(t) { document.documentElement.dataset.theme = t; const b = $('#theme'); b.innerHTML = t === 'dark' ? I.sun : I.moon; b.title = t === 'dark' ? 'Light mode' : 'Dark mode'; b.setAttribute('aria-label', b.title); setTiles(); }
  $('#theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; theme(t); try { localStorage.setItem('mh-look', t); } catch {} };
  const K = { sourced: 'From a source', estimate: 'Estimated', unavailable: 'Not available' };
  $('#sources').innerHTML = `<details class="more"><summary>Where the numbers come from${I.down}</summary><ul>${net.SOURCES.map(s => `<li><b>${s.what}.</b> ${K[s.kind]}: ${s.url ? `<a href="${s.url}" target="_blank" rel="noopener">${s.note}</a>` : s.note}</li>`).join('')}</ul><p class="mute">Map data collected ${osm.built}.</p></details>`;
  theme(saved === 'dark' ? 'dark' : 'light');
  renderModes();
  if (code) {
    state.people = []; // no sample group in a shared room
    document.body.classList.add('joining');
    R.info().then(i => { lanUrl = i.lanUrl; if (room) renderBar(); }, () => {});
    stream = R.listen(code, v => { if (!room || v > room.version) refresh(); });
    refresh();
  } else { renderPeople(); update(); }
  if (hasMap) new ResizeObserver(() => map.invalidateSize()).observe($('#map'));
})();
