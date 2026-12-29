/* The signed-in person, if any: asks the server once, and shows "Log in" or their initial in the header. Used on every page. */
window.MH_ME = (function () {
  async function call(method, path, body) {
    let r; try { r = await fetch('/api/account' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) }); }
    catch { throw Object.assign(new Error('Cannot reach the site. Check your connection.'), { status: 0 }); }
    const j = await r.json().catch(() => null);
    if (!r.ok || !j) throw Object.assign(new Error(j && j.error || 'Something went wrong. Please try again.'), { status: r.status });
    return j;
  }
  const load = () => call('GET', ''), ready = load().catch(() => ({ login: false, user: null, offline: true }));
  function show(a) {
    const slot = document.querySelector('#me'); if (!slot) return; slot.replaceChildren(); const link = document.createElement('a');
    if (a.user) { link.href = '/account'; link.className = 'face'; link.textContent = (a.user.name.trim()[0] || 'M').toUpperCase(); link.title = 'Your account'; link.setAttribute('aria-label', 'Your account, ' + a.user.name); }
    else { link.href = '/login' + (/^\/(plan|account)/.test(location.pathname) ? '?next=' + encodeURIComponent(location.pathname + location.search) : ''); link.className = 'text'; link.textContent = 'Log in'; }
    slot.append(link);
  }
  ready.then(show);
  return { ready, load, call, show };
})();
