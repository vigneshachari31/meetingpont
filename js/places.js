/* Finding a station, area or place by name, with spelling mistakes allowed. Shared by the planner and the account page. */
window.MH_PLACES = function (net, osm) {
  const I = window.MH_ICONS, esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt() + ';');
  const CAT = { cafe: 'Café', restaurant: 'Restaurant', food_court: 'Food court', cinema: 'Cinema', library: 'Library', mall: 'Mall', gaming: 'Gaming', beach: 'Beach', park: 'Park', sight: 'Sight', coworking: 'Coworking' };
  const keys = [...new Set(net.LINES.flatMap(l => l.stops.map(s => l.mode + ':' + s)))].filter(k => osm.stations[k]);
  // Old names and other spellings people type.
  const ALSO = { CSMT: 'CST VT Victoria Terminus Mumbai CST', Prabhadevi: 'Elphinstone Road', 'Bhivandi Road': 'Bhiwandi', Ambarnath: 'Ambernath', 'Uran City': 'Uran', 'Kharbhav': 'Kharbao', 'Baman-Dongri': 'Bamandongri', Ranjanpada: 'Shemtikhar', 'Kelve Road': 'Kelva', Juichandra: 'Juchandra' };
  const plain = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const INDEX = [
    ...keys.map(k => { const s = osm.stations[k], metro = k.startsWith('metro:'); return { n: s[0], k: metro ? 'Metro station' : 'Railway station', i: metro ? 'metro' : 'rail', lat: s[1], lon: s[2], w: 0 }; }),
    ...osm.places.map(p => ({ n: p[0], k: p[1], lat: p[2], lon: p[3], w: p[1] === 'Area' ? 1 : 2 })),
    ...osm.venues.map(v => ({ n: v[0], k: CAT[v[1]], i: v[1], lat: v[2], lon: v[3], w: 3 })),
    { n: 'Lokmanya Tilak Terminus (LTT)', k: 'Railway terminus', i: 'rail', lat: 19.0695, lon: 72.8920, w: 1 },
    { n: 'Bandra Terminus', k: 'Railway terminus', i: 'rail', lat: 19.0627, lon: 72.8413, w: 1 },
  ].map(p => ({ ...p, l: plain(p.n + ' ' + (ALSO[p.n] || '')) })).map(p => ({ ...p, t: p.l.split(' '), c: p.l.replace(/ /g, '') }));
  // Letters that must change to turn a into b. Two swapped neighbours count as one mistake.
  function typos(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return 9;
    let p2, p = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const r = [i];
      for (let j = 1; j <= b.length; j++) {
        r[j] = Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1]));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) r[j] = Math.min(r[j], p2[j - 2] + 1);
      }
      p2 = p; p = r;
    }
    return p[b.length];
  }
  const near = (q, p) => { const max = q.length >= 7 ? 2 : q.length >= 4 ? 1 : 0; return Math.min(9, ...p.t.map(w => Math.min(typos(q, w, max), w.length > q.length ? typos(q, w.slice(0, q.length), max) : 9))) <= max; };
  function find(q) {
    q = plain(q); if (!q) return []; const words = q.split(' '), c = q.replace(/ /g, '');
    // Whole words first, so "khar" means Khar Road and not Khardi.
    const fit = p => ((p.l + ' ').startsWith(q + ' ') ? 0 : p.c.startsWith(c) ? 0.5 : 4) + p.w;
    const rank = list => list.sort((a, b) => fit(a) - fit(b) || a.l.length - b.l.length).slice(0, 8);
    const exact = INDEX.filter(p => p.c.includes(c) || words.every(w => p.l.includes(w)));
    if (exact.length) return rank(exact);
    // Nothing spelled that way, so allow a mistake or two: "goregoan" finds Goregaon.
    const score = p => typos(c, p.c.slice(0, c.length), 3) + p.w / 4;
    return INDEX.filter(p => words.every(w => p.l.includes(w) || near(w, p))).map(p => [score(p), p]).sort((a, b) => a[0] - b[0] || a[1].l.length - b[1].l.length).slice(0, 8).map(x => x[1]);
  }

  // Turns a plain text box followed by an empty <ul> into a place search. pick(place) is called with the choice, or null once the text changes.
  function attach(input, pick) {
    const ul = input.nextElementSibling; let hits = [], on = 0;
    const shut = () => { ul.hidden = true; input.setAttribute('aria-expanded', false); };
    const take = h => { input.value = h.n; shut(); pick(h); };
    const mark = () => [...ul.querySelectorAll('[data-i]')].forEach((l, i) => l.setAttribute('aria-selected', i === on));
    input.addEventListener('input', () => {
      pick(null); hits = find(input.value); on = 0; if (!input.value.trim()) return shut();
      ul.innerHTML = hits.length ? hits.map((h, i) => `<li role="option" data-i="${i}">${I[h.i] || I.pin}<span>${esc(h.n)}</span><small>${h.k}</small></li>`).join('') : '<li class="none">Nothing with that name. Try the nearest station.</li>'; ul.hidden = false; input.setAttribute('aria-expanded', true); mark();
    });
    input.addEventListener('blur', shut);
    ul.addEventListener('mousedown', e => { const li = e.target.closest('[data-i]'); e.preventDefault(); if (li) take(hits[li.dataset.i]); });
    input.addEventListener('keydown', e => {
      if (ul.hidden) return;
      if (e.key === 'Escape') shut();
      if (e.key === 'Enter' && hits[on]) { e.preventDefault(); take(hits[on]); }
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && hits.length) { e.preventDefault(); on = (on + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; mark(); }
    });
  }
  return { find, attach };
};
