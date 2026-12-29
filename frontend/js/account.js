/* The account page: My plans, Places and friends, Settings. */
(function () {
  const root = document.querySelector('#account'), $ = s => document.querySelector(s), I = window.MH_ICONS, P = MH_PLACES(window.MH_NET, window.MH_OSM);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const COLORS = ['#2F6FED', '#D9531E', '#1B8F63', '#A83BB8', '#8A6A00', '#0088A0', '#CC2F63', '#5F6E22'];
  const MODE = { rail: 'Local train', metro: 'Metro', hire: 'Auto or taxi', car: 'Own car', bike: 'Two-wheeler' };
  const TABS = { plans: 'My plans', saved: 'Places and friends', settings: 'Settings' };
  const KINDS = [
    { key: 'places', title: 'Your places', about: 'Pick these first when you add your start.', none: 'No places saved yet.', name: 'What you call it', eg: 'Home', max: 10 },
    { key: 'friends', title: 'Your usual group', about: 'Add them to a new plan with one tap. Save their start only if they are fine with it.', none: 'No friends saved yet.', name: 'Name', eg: 'Riya', max: 12 },
  ];
  let me = null, tt; const cards = {};
  const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 2600); };
  const tab = () => TABS[location.hash.slice(1)] ? location.hash.slice(1) : 'plans';
  const toLogin = () => location.replace('/login?next=' + encodeURIComponent('/account' + location.hash));
  async function run(job, done) { try { await job(); if (done) toast(done); return true; } catch (e) { if (e.status === 401) toLogin(); else toast(e.message); return false; } }
  function ask(title, text, yes) { const d = $('#ask'); d.querySelector('h2').textContent = title; d.querySelector('p').textContent = text; d.querySelector('.stop-btn').textContent = yes; d.returnValue = ''; d.showModal(); return new Promise(ok => { d.onclose = () => ok(d.returnValue === 'yes'); d.querySelectorAll('button').forEach(b => b.onclick = () => d.close(b.value)); }); }

  // ---------- my plans ----------
  // Rooms this browser joined without an account. They are added only when asked, because the browser may be shared.
  function loose() { const have = new Set(me.plans.filter(p => p.open && !p.solo).map(p => p.code)); try { return Object.keys(localStorage).filter(k => k.startsWith('mh-room-')).map(k => ({ code: k.slice(8), token: localStorage.getItem(k) })).filter(x => !have.has(x.code)); } catch { return []; } }
  // A plan made alone, with its card. Routes are not saved, so the card's map shows the place only.
  const whole = p => ({ title: p.title, area: p.area, date: new Date(p.date + 'T' + p.time), lat: p.lat, lon: p.lon, people: p.people.map(x => ({ ...x, color: COLORS[x.color] })) });
  // The open plan shows its details beside its card. The others are one row each.
  function solo(p, when, line) {
    const c = cards[p.id], id = esc(p.id), area = p.title === p.area ? '' : p.area;
    if (!c) return `<li class="panel"><div>${when}<span><b>Meet at ${esc(p.title)}</b><span class="mute">${esc(line)}</span><span>${esc([area, p.people.map(x => x.name).join(', ')].filter(Boolean).join(' · '))}</span></span><button type="button" class="line" data-open="${id}" aria-expanded="false" aria-label="View the plan for ${esc(p.title)}">View</button></div></li>`;
    const people = p.people.map(x => `<li><span class="face" style="--c:${COLORS[x.color]}" aria-hidden="true">${esc([...x.name][0].toUpperCase())}</span><b>${esc(x.name)}</b><span><b>${x.leave ? 'Leave ' + esc(x.leave) : ''}</b>${x.min == null ? 'No route found' : `${x.min} min${x.fare == null ? '' : ', ₹' + x.fare}`}</span></li>`).join('');
    return `<li class="panel ticket" data-id="${id}" data-state="${c.url ? 'done' : c.failed ? 'failed' : 'busy'}">
      <div class="top"><p class="day">${esc(new Date(p.date + 'T' + p.time).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' }))}, ${esc(line.split(', ').pop())}</p><h3>${esc(p.title)}</h3>${area ? `<p class="mute">${esc(area)}</p>` : ''}</div>
      <ul class="crew" aria-label="When to leave">${people}</ul>
      <div class="cardpic">${c.url ? `<img src="${c.url}" alt="The plan card: place, date and when each person leaves">` : `<p class="mute" role="status">${c.failed ? 'Could not make the card. Close this plan and open it again.' : 'Making your card. This takes a few seconds.'}</p>`}</div>
      <div class="acts"><div class="row">${c.url ? MH_CARD.buttons : MH_CARD.buttons.replace(/<button/g, '<button disabled')}<a class="line" href="https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lon}" target="_blank" rel="noopener">Open in Maps</a></div><p class="mute">${MH_CARD.hint}</p>
      <div class="row ends"><button type="button" class="text" data-open="${id}" aria-expanded="true">Close</button><button type="button" class="text" data-unplan="${id}">Remove this plan</button></div></div></li>`;
  }
  function shut(id) { if (cards[id] && cards[id].url) URL.revokeObjectURL(cards[id].url); delete cards[id]; }
  // One plan is open at a time.
  async function openCard(id, quiet) {
    const was = !!cards[id]; Object.keys(cards).forEach(shut);
    if (!was) { const c = cards[id] = {}; const made = MH_CARD.make(whole(me.plans.find(p => p.id === id))); draw(); focusOn(id, quiet); try { c.blob = await made; c.url = URL.createObjectURL(c.blob); } catch { c.failed = true; } if (cards[id] !== c) return c.url && URL.revokeObjectURL(c.url); if (tab() !== 'plans') return; const held = root.contains(document.activeElement) && document.activeElement.dataset.open === id; draw(); if (held) focusOn(id); return; }
    draw(); focusOn(id, quiet);
  }
  function focusOn(id, quiet) { const b = root.querySelector(`[data-open="${CSS.escape(id)}"]`); if (b && !quiet) b.focus({ preventScroll: true }); }
  // A plan confirmed before logging in waits in this tab until now.
  async function waiting() { let s = null; try { s = sessionStorage.getItem('mh-plan'); sessionStorage.removeItem('mh-plan'); } catch {} if (s) await run(async () => { await MH_ME.call('POST', '/plans', JSON.parse(s)); me = await MH_ME.load(); }, 'Your plan is saved'); }
  function plan(p) {
    const d = new Date(p.date + 'T' + p.time), when = `<time datetime="${esc(p.date)}"><b>${d.getDate()}</b>${d.toLocaleDateString('en-IN', { month: 'short' })}</time>`;
    const line = [d.toLocaleDateString('en-IN', { weekday: 'long' }) + ', ' + d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toUpperCase(), p.open && !p.solo && `${p.people} ${p.people === 1 ? 'person' : 'people'}`].filter(Boolean).join(' · ');
    if (p.solo) return solo(p, when, line);
    const body = `${when}<span><b>${esc(p.title)}</b><span class="mute">${esc(line)}</span><span class="${p.place ? '' : 'mute'}">${p.place ? 'At ' + esc(p.place) : p.open ? 'Place not decided yet' : 'No place was decided'}</span></span>`;
    return p.open ? `<li class="panel"><a href="/plan?room=${esc(p.code)}">${body}${I.go}</a></li>` : `<li class="panel"><div>${body}<button type="button" class="text" data-forget="${esc(p.code)}" aria-label="Remove ${esc(p.title)} from this list">Remove</button></div></li>`;
  }
  function plans() {
    const now = new Date(), today = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
    const next = me.plans.filter(p => p.open && p.date >= today).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)), past = me.plans.filter(p => !next.includes(p)).sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time)), n = loose().length;
    return `${n ? `<p class="note plain">This browser is in ${n} room${n > 1 ? 's' : ''} that ${n > 1 ? 'are' : 'is'} not in your account. <button type="button" class="text inline" data-do="claim">Add ${n > 1 ? 'them' : 'it'} to my account</button></p>` : ''}
      <h2>Coming up</h2>${next.length ? `<ul class="plans">${next.map(plan).join('')}</ul>` : '<div class="panel none"><h3>Nothing planned yet</h3><p>Plans you confirm, and rooms you create or join while logged in, show up here.</p><a class="solid" href="/plan">Plan a meetup</a></div>'}
      ${past.length ? `<h2>Past</h2><ul class="plans past">${past.map(plan).join('')}</ul><p class="mute">Kept for one year, without anyone's starting point.</p>` : ''}`;
  }

  // ---------- places and friends ----------
  const saved = () => KINDS.map((k, n) => `<section class="panel split"><div><h2>${k.title}</h2><p class="mute">${k.about}</p></div><div>
    ${me[k.key].length ? `<ul class="saved">${me[k.key].map((x, i) => `<li>${n ? `<span class="face" style="--c:${COLORS[(i + 1) % COLORS.length]}" aria-hidden="true">${esc(x.name[0].toUpperCase())}</span>` : I.pin}<b>${esc(x.name)}</b><span class="mute">${esc(x.place)}</span><button type="button" class="text" data-drop="${k.key}:${i}" aria-label="Remove ${esc(x.name)}">Remove</button></li>`).join('')}</ul>` : `<p class="mute">${k.none}</p>`}
    ${me[k.key].length < k.max ? `<form class="new" data-kind="${k.key}" novalidate><label>${k.name}<input name="name" maxlength="24" placeholder="${k.eg}" autocomplete="off"></label>
      <label class="combo">Station or area<input name="place" role="combobox" aria-expanded="false" aria-autocomplete="list" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Search"><ul role="listbox" hidden></ul></label>
      <button class="line">Save</button><p class="err" role="alert"></p></form>` : `<p class="mute">That's the most you can save.</p>`}</div></section>`).join('');

  // ---------- settings ----------
  const settings = () => { const s = me.settings; return `<form id="prefs" class="panel split" novalidate><div><h2>Your usual trip</h2><p class="mute">New plans start with these. You can still change them each time.</p></div><div>
      <label>Your name<input name="name" maxlength="24" value="${esc(me.user.name)}" autocomplete="given-name"></label>
      <fieldset><legend>Happy to take</legend><div class="toggles">${Object.entries(MODE).map(([k, t]) => `<label><input type="checkbox" name="${k}" ${s.modes[k] ? 'checked' : ''}>${I[k]}${t}</label>`).join('')}</div></fieldset>
      <div class="limits"><label>Longest trip (min)<input name="maxTime" type="number" min="10" max="240" step="5" value="${s.maxTime}"></label><label>Total budget (₹)<input name="budget" type="number" min="0" step="50" value="${s.budget}"></label>
      <label>Most walking (km)<input name="maxWalk" type="number" min="0.2" max="5" step="0.1" value="${s.maxWalk}"></label><label>Most changes<input name="maxChanges" type="number" min="0" max="6" value="${s.maxChanges}"></label></div>
      <p class="err" role="alert"></p><button class="solid">Save</button></div></form>
      <section class="panel split"><div><h2>Account</h2><p class="mute">Log out here when you share this device.</p></div><div><p>You log in ${me.user.password ? 'as' : 'with Google as'} <b>${esc(me.user.email)}</b>.</p>
      <div class="row"><button type="button" class="line" data-do="logout">Log out</button><button type="button" class="line" data-do="everywhere">Log out on all devices</button></div></div></section>
      ${me.user.password ? `<section class="panel split"><div><h2>Change password</h2><p class="mute">At least 10 characters. Your other devices are logged out.</p></div><form id="secret" novalidate><input type="hidden" name="email" autocomplete="username" value="${esc(me.user.email)}"><label>Current password<input name="current" type="password" maxlength="200" autocomplete="current-password"></label>
      <label>New password<input name="next" type="password" maxlength="200" autocomplete="new-password"></label><p class="err" role="alert"></p><button class="line">Change password</button></form></section>` : ''}
      <section class="panel split"><div><h2>Delete my account</h2></div><div><p>This deletes your settings, saved places, friends and plan list, and removes you from every room in your account. It cannot be undone.</p>
      <button type="button" class="line danger" data-do="delete">Delete my account</button></div></section>`; };

  function draw() {
    const t = tab(); root.removeAttribute('aria-busy');
    root.innerHTML = `<nav class="side" aria-label="Your account">${Object.entries(TABS).map(([k, n]) => `<a href="#${k}" ${k === t ? 'aria-current="page"' : ''}>${n}</a>`).join('')}</nav><div class="tab"><h1>Hello, ${esc(me.user.name)}</h1>${{ plans, saved, settings }[t]()}</div>`;
    for (const f of root.querySelectorAll('form.new')) { f.picked = null; P.attach(f.place, x => { f.picked = x; }); }
  }
  async function again() { me = await MH_ME.load(); if (!me.user) return toLogin(); MH_ME.show(me); draw(); }
  addEventListener('hashchange', () => { if (me) draw(); });

  root.addEventListener('submit', async e => {
    e.preventDefault(); const f = e.target, err = f.querySelector('.err'), button = f.querySelector('button:not([type])');
    if (f.id === 'secret') {
      const { current, next } = f.elements; err.textContent = !current.value ? 'Please enter your current password.' : !next.value ? 'Please enter a new password.' : ''; if (err.textContent) return;
      button.disabled = true; try { await MH_ME.call('PUT', '/password', { current: current.value, next: next.value }); f.reset(); toast('Password changed'); } catch (x) { if (x.status === 401) return toLogin(); err.textContent = x.message.replace(/\.?$/, '.'); }
      button.disabled = false; return;
    }
    if (f.id === 'prefs') {
      const bad = [...f.querySelectorAll('[type=number]')].find(x => x.value === '' || !x.checkValidity()); err.textContent = !f.elements.name.value.trim() ? 'Please enter your name.' : bad ? `${bad.parentElement.firstChild.textContent}: ${bad.value === '' ? 'please enter a number.' : bad.validationMessage}` : '';
      if (err.textContent) return; button.disabled = true;
      const modes = Object.fromEntries(Object.keys(MODE).map(k => [k, f.elements[k].checked])), num = k => +f.elements[k].value;
      if (!await run(async () => { await MH_ME.call('PUT', '/settings', { name: f.elements.name.value, modes, maxTime: num('maxTime'), budget: num('budget'), maxWalk: num('maxWalk'), maxChanges: num('maxChanges') }); await again(); }, 'Saved')) button.disabled = false;
      return;
    }
    const kind = f.dataset.kind, name = f.elements.name.value.trim(); err.textContent = !name ? 'Please give it a name.' : !f.picked ? 'Please pick a place from the list.' : ''; if (err.textContent) return;
    button.disabled = true;
    if (await run(async () => { await MH_ME.call('PUT', '/' + kind, { list: [...me[kind], { name, place: f.picked.n, lat: f.picked.lat, lon: f.picked.lon }] }); await again(); }, name + ' saved')) { const again = root.querySelector(`[data-kind=${kind}] [name=name]`); if (again) again.focus(); } else button.disabled = false;
  });
  root.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return; const { drop, forget, open, unplan, card, do: act } = b.dataset;
    if (open) return openCard(open);
    if (unplan && await ask('Remove this plan?', 'It is deleted from My plans. This cannot be undone.', 'Remove')) { await run(async () => { await MH_ME.call('DELETE', '/plans/' + encodeURIComponent(unplan)); shut(unplan); await again(); }, 'Removed'); return; }
    if (card) { const id = b.closest('[data-id]').dataset.id, c = cards[id]; if (card === 'save') { MH_CARD.save(c.blob); toast('Card saved. Attach it in WhatsApp.'); } else try { await MH_CARD.send(c.blob, MH_CARD.text(whole(me.plans.find(p => p.id === id)), true)); } catch (x) { toast(x.message); } return; }
    if (drop) { const [k, i] = drop.split(':'); await run(async () => { await MH_ME.call('PUT', '/' + k, { list: me[k].filter((_, n) => n !== +i) }); await again(); }, 'Removed'); }
    if (forget) await run(async () => { await MH_ME.call('DELETE', '/history/' + encodeURIComponent(forget)); await again(); }, 'Removed');
    if (act === 'claim') { const all = loose(); await run(async () => { const { done } = await MH_ME.call('POST', '/claim', { rooms: all }); for (const c of done) localStorage.removeItem('mh-room-' + c); await again(); toast(done.length ? 'Added to your account' : 'Those rooms are gone'); if (!done.length) { for (const x of all) localStorage.removeItem('mh-room-' + x.code); draw(); } }); }
    if (act === 'logout' || act === 'everywhere') { if (await run(() => MH_ME.call('POST', '/logout', { everywhere: act === 'everywhere' }))) location.href = '/'; }
    if (act === 'delete' && await ask('Delete your account?', 'Your settings, places, friends and plans are deleted, and you leave every room in your account. This cannot be undone.', 'Delete account')) { if (await run(() => MH_ME.call('DELETE', ''))) location.href = '/'; }
  });

  MH_ME.ready.then(async a => { if (a.offline) { root.removeAttribute('aria-busy'); root.innerHTML = '<span></span><div class="tab"><h1>Your account</h1><p class="err">Cannot reach the site. Check your connection and reload the page.</p></div>'; } else if (!a.user) toLogin(); else { me = a; await waiting(); draw(); const first = tab() === 'plans' && root.querySelector('.plans:not(.past) [data-open]'); if (first) openCard(first.dataset.open, true); } });
})();
