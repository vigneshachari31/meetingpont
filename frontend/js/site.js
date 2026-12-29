/* Every page except the planner: light or dark, contact address, and the login page. */
(function () {
  const $ = s => document.querySelector(s), I = window.MH_ICONS;
  let look = null; try { look = localStorage.getItem('mh-look'); } catch {}
  function theme(t) { document.documentElement.dataset.theme = t; const b = $('#theme'); b.innerHTML = t === 'dark' ? I.sun + 'Light' : I.moon + 'Dark'; b.setAttribute('aria-label', t === 'dark' ? 'Light mode' : 'Dark mode'); $('meta[name=theme-color]').content = t === 'dark' ? '#131411' : '#F7F5F0'; }
  theme(look === 'dark' ? 'dark' : 'light');
  $('#theme').onclick = () => { const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark'; theme(t); try { localStorage.setItem('mh-look', t); } catch {} };
  for (const a of document.querySelectorAll('.nav nav a, .side a')) if (a.pathname === location.pathname && !a.hash) a.setAttribute('aria-current', 'page');

  for (const i of document.querySelectorAll('[data-icon]')) i.outerHTML = I[i.dataset.icon] || '';

  // Who runs the site, how to reach them and where the data is kept: set in .env, see HOSTING.md.
  const facts = ['contact', 'owner', 'hosted'].map(k => [k, $('#' + k)]).filter(([, el]) => el);
  if (facts.length) fetch('/api/info').then(r => r.json()).then(i => { for (const [k, el] of facts) if (i[k]) { let v = i[k]; if (k === 'contact') { v = document.createElement('a'); v.href = 'mailto:' + i[k]; v.textContent = i[k]; } el.replaceChildren(el.dataset.before, v, el.dataset.after || ''); } }).catch(() => {});

  if ($('#enter')) {
    const f = $('#enter'), q = new URLSearchParams(location.search), err = $('#problem'), want = q.get('next') || '/account';
    const next = /^\/(?![/\\])/.test(want) && !/[\t\r\n]/.test(want) ? want : '/account'; // a page of ours only: "//other.site" and full addresses are ignored
    const WHY = { off: 'Google sign-in is not set up. Use your email and password.', cancelled: 'You cancelled the Google sign-in.', expired: 'That sign-in took too long. Please try again.', failed: 'Google sign-in did not work. Please try again.' };
    let fresh = q.has('new');
    function mode() {
      $('#title').textContent = $('#go').textContent = fresh ? 'Create account' : 'Log in'; document.title = $('#title').textContent + ', MeetHalfway';
      $('#name-row').hidden = $('#rule').hidden = $('#agree').hidden = !fresh; $('#forgot').hidden = fresh; f.elements.password.autocomplete = fresh ? 'new-password' : 'current-password';
      $('#swap-text').textContent = fresh ? 'Already have an account?' : 'New here?'; $('#swap').textContent = fresh ? 'Log in' : 'Create an account';
    }
    mode(); err.textContent = WHY[q.get('problem')] || ''; $('#google').href = '/auth/google?next=' + encodeURIComponent(next);
    $('#swap').onclick = () => { fresh = !fresh; err.textContent = ''; mode(); f.elements[fresh ? 'name' : 'email'].focus(); };
    $('#show').onchange = e => { f.elements.password.type = e.target.checked ? 'text' : 'password'; };
    f.onsubmit = async e => {
      e.preventDefault(); const [name, email, password] = ['name', 'email', 'password'].map(k => f.elements[k]);
      const wrong = fresh && !name.value.trim() ? [name, 'Please enter your name.'] : !email.value.trim() || !email.checkValidity() ? [email, 'Please enter your email address.'] : !password.value ? [password, 'Please enter a password.'] : null;
      err.textContent = wrong ? wrong[1] : ''; if (wrong) return wrong[0].focus();
      $('#go').disabled = true;
      try { await MH_ME.call('POST', fresh ? '/signup' : '/login', { name: name.value, email: email.value, password: password.value }); location.replace(next); }
      catch (x) { err.textContent = x.message.replace(/\.?$/, '.'); $('#go').disabled = false; }
    };
    MH_ME.ready.then(a => { if (a.user) location.replace(next); $('#google-row').hidden = !a.google; });
  }
})();
