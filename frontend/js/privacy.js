/* "Delete my data" on the privacy page: leaves every room this browser joined without an account. */
(function () {
  const $ = s => document.querySelector(s), PRE = 'mh-room-';
  const keys = () => { try { return Object.keys(localStorage).filter(k => k.startsWith(PRE)); } catch { return []; } };
  const say = t => { $('#wiped').textContent = t; };
  let sure = false;
  $('#wipe').onclick = async () => {
    const b = $('#wipe'), all = keys();
    if (!all.length) return say('This browser has no rooms saved without an account, so there is nothing to delete here.');
    if (!sure) { sure = true; b.textContent = 'Yes, delete it now'; return say(`This removes you from ${all.length} room${all.length > 1 ? 's' : ''}. It cannot be undone.`); }
    b.disabled = true; let failed = 0;
    for (const k of all) {
      try {
        const r = await fetch(`/api/rooms/${encodeURIComponent(k.slice(PRE.length))}/people/me`, { method: 'DELETE', headers: { Authorization: 'Bearer ' + localStorage.getItem(k) } });
        if (r.ok || r.status === 404 || r.status === 401) localStorage.removeItem(k); else failed++; // 401 and 404: already gone
      } catch { failed++; }
    }
    b.disabled = false; sure = false; b.textContent = 'Delete my data';
    say(failed ? `${failed} room${failed > 1 ? 's' : ''} could not be reached. Please try again.` : 'Done. You are removed from every room this browser joined without an account.');
  };
})();
