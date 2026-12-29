/* Runs before the page is drawn, so dark mode never flashes white. */
(function () { let t = null; try { t = localStorage.getItem('mh-look'); } catch {} document.documentElement.dataset.theme = t === 'dark' ? 'dark' : 'light'; })();
