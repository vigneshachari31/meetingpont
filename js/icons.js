/* One icon set: 24 grid, 1.7 stroke. */
window.MH_ICONS = (function () {
  const i = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const o = {
    rail: i('<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M12 3v8M8 21l2-4M16 21l-2-4"/><path d="M8.5 14h.01M15.5 14h.01"/>'),
    metro: i('<path d="M7 17h10a3 3 0 0 0 3-3v-3a7 7 0 0 0-7-7h-2a7 7 0 0 0-7 7v3a3 3 0 0 0 3 3Z"/><path d="M4 12h16M8.5 14.5h.01M15.5 14.5h.01M3 21h18"/>'),
    hire: i('<path d="M5 17H3v-6a5 5 0 0 1 5-5h6l5 6 2 1v4h-2M9 17h6M3 12h16M11 6v6"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>'),
    car: i('<path d="M5 17H3v-4l2-1 2-5h9l3 5 2 1v4h-2M9 17h6M5 12h14"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>'),
    bike: i('<circle cx="6" cy="16" r="3"/><circle cx="18" cy="16" r="3"/><path d="M9 16h4l3-6M14 6h2l2 7M5 10h5l3 6"/>'),
    walk: i('<circle cx="13" cy="4.5" r="1.5"/><path d="m12 8-3 2v3M12 8l1 5 3 3 1 4M13 13l-2 3-3 4M12 8l2 3 3 1"/>'),
    pin: i('<path d="M12 21s7-6 7-11.5a7 7 0 0 0-14 0C5 15 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>'),
    gps: i('<circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>'),
    plus: i('<path d="M12 5v14M5 12h14"/>'), minus: i('<path d="M5 12h14"/>'), back: i('<path d="M19 12H5M11 6l-6 6 6 6"/>'), go: i('<path d="M5 12h14M13 6l6 6-6 6"/>'), close: i('<path d="m6 6 12 12M18 6 6 18"/>'), check: i('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
    fit: i('<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>'), link: i('<path d="M10 14a4 4 0 0 0 6 .5l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6-.5l-3 3a4 4 0 0 0 6 6l1-1"/>'), out: i('<path d="M8 6h10v10M18 6 6 18"/>'),
    tune: i('<path d="M4 8h9M17 8h3M4 16h3M11 16h9"/><circle cx="15" cy="8" r="2"/><circle cx="9" cy="16" r="2"/>'), down: '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>',
    sun: i('<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>'), moon: i('<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5Z"/>'),
    copy: i('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>'), map: i('<path d="m9 4-5 2v14l5-2 6 2 5-2V4l-5 2-6-2ZM9 4v14M15 6v14"/>'),
    hangout: i('<circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2.5 20c0-4 2-6.5 5.5-6.5s5.5 2.5 5.5 6.5M15 14.2c3.5-.7 6.5 1.3 6.5 5.8"/>'),
    cafe: i('<path d="M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V9ZM16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 3v2M12 3v2"/>'), restaurant: i('<path d="M7 3v18M4 3v4a3 3 0 0 0 6 0V3M17 21v-7M17 14c-2 0-3-2-3-5s1.5-6 3-6v11Z"/>'), cinema: i('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3V9Z"/>'),
    mall: i('<path d="M5 8h14l1 12H4L5 8ZM9 10V7a3 3 0 0 1 6 0v3"/>'), library: i('<path d="M12 6c-2-1.5-5-2-8-2v14c3 0 6 .5 8 2 2-1.5 5-2 8-2V4c-3 0-6 .5-8 2ZM12 6v14"/>'), park: i('<path d="M12 21v-7M12 3 6 10h3l-4 5h14l-4-5h3l-6-7Z"/>'),
    beach: i('<path d="M3 15c2 0 2.5 1.5 4.5 1.5S10 15 12 15s2.5 1.5 4.5 1.5S19 15 21 15M3 20c2 0 2.5 1 4.5 1S10 20 12 20s2.5 1 4.5 1 2.5-1 4.5-1"/><circle cx="12" cy="7.5" r="3.5"/>'), sight: i('<path d="M4 20h16M6 20V9l6-5 6 5v11M10 20v-5a2 2 0 0 1 4 0v5"/>'), coworking: i('<rect x="3" y="8" width="18" height="12" rx="2"/><path d="M9 8V5h6v3M3 13h18"/>'), gaming: i('<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3"/><circle cx="16.5" cy="12.5" r="1"/>'),
  };
  return Object.assign(o, { food_court: o.restaurant, meal: o.restaurant, movie: o.cinema, shopping: o.mall, study: o.library, business: o.coworking, outdoors: o.park, sights: o.sight });
})();
