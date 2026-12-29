/* The map: a custom style on OpenFreeMap vector tiles, animated routes and our own markers. Knows nothing about planning. */
window.MH_MAP = function (id, stations) {
  if (!window.maplibregl) return null;
  const gl = window.maplibregl, still = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const PAL = {
    light: { sea: '#F7F5F0', land: '#EAE7DE', green: '#D9E0CB', road: '#FFFFFF', main: '#FFFFFF', edge: '#DAD6CA', rail: '#BDB8AB', text: '#3F3D37', soft: '#625F56', halo: '#F2EFE7', case: '#FFFFFF' },
    dark: { sea: '#131411', land: '#1E201C', green: '#232B20', road: '#30342D', main: '#40453C', edge: '#1E201C', rail: '#6A6F64', text: '#E3E1D8', soft: '#AFAEA4', halo: '#1A1C18', case: '#131411' },
  };
  const FC = f => ({ type: 'FeatureCollection', features: f });
  const stops = FC(stations.map(s => ({ type: 'Feature', properties: { n: s.name, c: s.color }, geometry: { type: 'Point', coordinates: [s.lon, s.lat] } })));
  let routes = FC([]), theme = 'light';
  const name = ['coalesce', ['get', 'name:en'], ['get', 'name_en'], ['get', 'name:latin'], ['get', 'name']];
  const z = (...a) => ['interpolate', ['exponential', 1.5], ['zoom'], ...a];
  function style() {
    const p = PAL[theme], road = ['match', ['get', 'class']], line = (id, classes, color, width, min = 0, extra = {}) => ({ id, type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: min, filter: ['match', ['get', 'class'], classes, true, false], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': color, 'line-width': width, ...extra } });
    const label = (id, filter, size, color, min, max, font = 'Noto Sans Regular') => ({ id, type: 'symbol', source: 'omt', 'source-layer': 'place', minzoom: min, maxzoom: max, filter, layout: { 'text-field': name, 'text-font': [font], 'text-size': size, 'text-max-width': 7, 'text-padding': 8 }, paint: { 'text-color': color, 'text-halo-color': p.halo, 'text-halo-width': 1.4 } });
    const cls = (...c) => ['match', ['get', 'class'], c, true, false], pick = k => ['==', ['get', 'k'], k];
    const route = (id, k, paint, layout = {}) => ({ id, type: 'line', source: 'routes', filter: pick(k), layout: { 'line-join': 'round', 'line-cap': 'round', ...layout }, paint: { 'line-offset': ['get', 'o'], ...paint } });
    return { version: 8, glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf', transition: { duration: 200 },
      sources: { omt: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' }, routes: { type: 'geojson', data: routes }, stops: { type: 'geojson', data: stops } },
      layers: [
        { id: 'land', type: 'background', paint: { 'background-color': p.land } },
        { id: 'wood', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: cls('wood', 'grass', 'wetland'), paint: { 'fill-color': p.green, 'fill-opacity': .75 } },
        { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': p.green } },
        { id: 'sea', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': p.sea } },
        line('minor', ['minor', 'service', 'tertiary'], p.road, z(12, .4, 16, 5), 12),
        line('main-edge', ['primary', 'secondary', 'trunk', 'motorway'], p.edge, z(9, 1, 16, 14), 11),
        line('main', ['primary', 'secondary', 'trunk', 'motorway'], p.main, z(9, .7, 12, 2, 16, 11)),
        line('rail', ['rail', 'transit'], p.rail, z(9, .8, 16, 2.5), 9),
        route('case', 'ride', { 'line-color': p.case, 'line-width': z(9, 6, 14, 10) }),
        route('ride', 'ride', { 'line-color': ['get', 'c'], 'line-width': z(9, 3.4, 14, 6) }),
        route('road', 'road', { 'line-color': ['get', 'c'], 'line-width': z(9, 2.6, 14, 4.5), 'line-dasharray': [2, 1.8] }, { 'line-cap': 'butt' }),
        route('walk', 'walk', { 'line-color': ['get', 'c'], 'line-width': z(9, 2.6, 14, 4.5), 'line-dasharray': [.1, 1.8] }),
        { id: 'stop', type: 'circle', source: 'stops', minzoom: 12.2, paint: { 'circle-radius': z(12, 2.5, 15, 5), 'circle-color': p.case, 'circle-stroke-color': ['get', 'c'], 'circle-stroke-width': 2 } },
        { id: 'stop-name', type: 'symbol', source: 'stops', minzoom: 13.2, layout: { 'text-field': ['get', 'n'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-offset': [0, .9], 'text-anchor': 'top' }, paint: { 'text-color': p.text, 'text-halo-color': p.halo, 'text-halo-width': 1.6 } },
        { id: 'street', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 14, layout: { 'symbol-placement': 'line', 'text-field': name, 'text-font': ['Noto Sans Regular'], 'text-size': 11 }, paint: { 'text-color': p.soft, 'text-halo-color': p.halo, 'text-halo-width': 1.2 } },
        label('hood', cls('suburb', 'neighbourhood', 'quarter'), 11.5, p.soft, 11.3, 16),
        label('town', cls('town', 'village'), 12.5, p.soft, 9.5, 14),
        label('city', cls('city'), z(8, 13, 12, 17), p.text, 5, 13, 'Noto Sans Bold'),
      ] };
  }
  const map = new gl.Map({ container: id, style: style(), center: [72.92, 19.09], zoom: 9.9, minZoom: 8, maxZoom: 17, attributionControl: false, dragRotate: false, pitchWithRotate: false, cooperativeGestures: false });
  map.touchZoomRotate.disableRotation();
  map.addControl(new gl.AttributionControl({ compact: innerWidth <= 860 }), 'bottom-right');

  // Catmull-Rom through the stations, so a train line bends the way track does.
  function curve(p) {
    if (p.length < 3) return p; const out = [];
    for (let i = 0; i < p.length - 1; i++) { const a = p[i - 1] || p[i], b = p[i], c = p[i + 1], d = p[i + 2] || c;
      for (let s = 0; s < 6; s++) { const t = s / 6, f = k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t); out.push([f(0), f(1)]); } }
    out.push(p[p.length - 1]); return out;
  }
  const len = p => p.reduce((s, x, i) => i ? s + Math.hypot(x[0] - p[i - 1][0], x[1] - p[i - 1][1]) : 0, 0);
  function cut(p, want) { const out = [p[0]]; let d = 0; for (let i = 1; i < p.length; i++) { const l = Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); if (d + l >= want) { const f = l ? (want - d) / l : 0; out.push([p[i - 1][0] + (p[i][0] - p[i - 1][0]) * f, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * f]); return out; } d += l; out.push(p[i]); } return out; }
  let run = 0, routeKey = '';
  const push = () => { const s = map.getSource('routes'); if (s) s.setData(routes); };
  /* trips: [{ color, legs: [{ kind: ride|road|walk, pts: [[lon,lat]] }] }]. Draws each one from its start to the meeting point. */
  function setRoutes(trips, key, ms = 900) {
    if (key === routeKey) return; routeKey = key; const me = ++run;
    const all = trips.map((t, i) => { const legs = t.legs.map(l => { const pts = l.kind === 'ride' ? curve(l.pts) : l.pts; return { ...l, pts, len: len(pts) }; }); return { ...t, legs, o: (i - (trips.length - 1) / 2) * 5, total: legs.reduce((s, l) => s + l.len, 0) }; });
    const at = f => { const out = []; for (const t of all) { let left = t.total * f; for (const l of t.legs) { if (left <= 0) break; if (l.len) out.push({ type: 'Feature', properties: { k: l.kind, c: t.color, o: t.o }, geometry: { type: 'LineString', coordinates: left >= l.len ? l.pts : cut(l.pts, left) } }); left -= l.len; } } routes = FC(out); push(); };
    if (still || !all.length || document.hidden) return at(1);
    const t0 = performance.now(), step = now => { if (me !== run) return; const t = Math.min(1, (now - t0) / ms); at(1 - Math.pow(1 - t, 3)); if (t < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step); setTimeout(() => { if (me === run) at(1); }, ms + 200);
  }

  const live = new Map();
  /* items: [{ key, lat, lon, html, cls, z, title, click, hover }]. Keeps unchanged markers so they do not re-animate. */
  function setMarkers(items) {
    const want = new Set(items.map(i => i.key)), had = document.activeElement, focused = [...live.values()].some(m => m.getElement() === had) && had.getAttribute('aria-label');
    for (const [k, m] of live) if (!want.has(k)) { m.remove(); live.delete(k); }
    for (const it of items) {
      let m = live.get(it.key);
      if (!m) { const el = document.createElement(it.click ? 'button' : 'div'); if (it.click) el.type = 'button'; m = new gl.Marker({ element: el, anchor: it.anchor || 'center' }).setLngLat([it.lon, it.lat]).addTo(map); live.set(it.key, m); el.addEventListener('click', e => { if (m.it.click) { e.stopPropagation(); m.it.click(); } }); for (const [ev, on] of [['mouseenter', 1], ['focus', 1], ['mouseleave', 0], ['blur', 0]]) el.addEventListener(ev, () => m.it.hover && m.it.hover(on)); }
      const el = m.getElement(); m.it = it; m.setLngLat([it.lon, it.lat]);
      if (el.dataset.html !== it.html) { el.dataset.html = it.html; el.innerHTML = it.html; }
      for (const c of [...el.classList]) if (!c.startsWith('maplibregl')) el.classList.remove(c);
      el.classList.add('mk', ...it.cls.split(' ').filter(Boolean)); el.style.zIndex = it.z || 1; el.setAttribute('aria-label', it.title); if (it.click && it.on != null) el.setAttribute('aria-pressed', it.on);
      if (focused && it.title === focused && !document.contains(had)) el.focus({ preventScroll: true }); // the chosen marker is redrawn: keep a keyboard user on it
    }
  }
  const pop = new gl.Popup({ closeButton: false, closeOnClick: false, offset: 20, maxWidth: '260px', className: 'peek' });
  let viewKey = '', last = null;
  function fit(pts, key, pad, maxZoom = 13.5, ms = 900) {
    if (!pts.length || key === viewKey) return; const first = !viewKey; viewKey = key;
    map.resize(); const b = new gl.LngLatBounds(); pts.forEach(p => b.extend([p[1], p[0]])); last = [b, pad, maxZoom];
    map.fitBounds(b, { padding: pad, maxZoom, duration: first || still ? 0 : ms });
  }
  // Moves the camera of a full-screen map to what a box the size of `r` will show, so the box can take over without a jump.
  function aim(r, pad, ms) {
    if (!last) return; const W = map.getContainer().clientWidth, H = map.getContainer().clientHeight, x = Math.max(0, (W - r.width) / 2), y = Math.max(0, (H - r.height) / 2);
    const c = map.cameraForBounds(last[0], { padding: { left: pad.left + x, right: pad.right + x, top: pad.top + y, bottom: pad.bottom + y }, maxZoom: last[2] });
    if (c) map.easeTo({ center: c.center, zoom: c.zoom, duration: ms });
  }
  return { map, setRoutes, setMarkers, fit, aim,
    refit() { map.resize(); if (last) map.fitBounds(last[0], { padding: last[1], maxZoom: last[2], duration: still ? 0 : 600 }); },
    theme(t) { if (t === theme) return; theme = t; map.setStyle(style()); },
    peek(at, html) { if (at) pop.setLngLat([at.lon, at.lat]).setHTML(html).addTo(map); else pop.remove(); } };
};
