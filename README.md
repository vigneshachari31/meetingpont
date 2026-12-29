# MeetHalfway Mumbai

Finds the fairest areas in Mumbai, Thane and Navi Mumbai for a group to meet, with each person's route, time and fare.

## Run it

    node backend/server.cjs

Open http://localhost:5173. Needs Node 22.13 or newer and an internet connection for the map. There is nothing to install: SQLite is built into Node.
Node prints "SQLite is an experimental feature" when it starts. That is expected.
Use the server rather than opening `index.html` directly, because shared rooms and some map requests need a real address.

    node --test test/*.test.cjs          # tests
    node tools/build-data.cjs            # refresh stations and venues from OpenStreetMap

## Shared rooms

"Invite friends by link" creates a room. Friends open the link, type a name, add their own start and limits, and vote.
Everyone's screen updates live. The organiser sets the plan and makes the final choice.

| Who needs to open the link | Do this |
|---|---|
| Two browsers on this computer | `node backend/server.cjs` |
| Phones on the same Wi-Fi | `node backend/server.cjs --lan`, and allow it if Windows Firewall asks |
| Anyone, anywhere | Put it on a host. See [HOSTING.md](docs/HOSTING.md) |

- Starts and routes are hidden from the group unless the person shows them. For a hidden person, everything others receive, the ranking included, is worked out from one typical point in their zone (zones are built around stations at least 2.5 km apart). So nobody can work out the real start, however often they change their own start or vote. They can learn the zone. The price: with hidden starts the suggested place is sometimes less fair, so people who show their start get the best result.
- Starts are rounded to about 100 m before they are saved.
- The organiser can delete a room. The privacy page, `/privacy`, has a "Delete my data" button.
- Anyone with the link can join, up to 8 people. Without an account your browser remembers you, so clearing its data means joining again.
- Rooms are saved in a SQLite database, `data/meethalfway.db`, unencrypted and including starts. Rooms are deleted 2 days after the meetup date, or after 30 days without a change. The server checks every hour. The file is ignored by git and never served.
- On a plain `http://` Wi-Fi address, phones block "Use my current location". Search or pick on the map instead.

## Accounts

Login is optional, by email and password. It needs no setup. Google sign-in is also built but off: see [LOGIN.md](docs/LOGIN.md).
A logged-in person gets My plans, saved places, a usual group and default travel settings, and can delete the account in Settings.

- We store the name, email and a scrypt hash of the password. After 10 wrong passwords an account waits 15 minutes.
- There is no email service yet, so addresses are not confirmed and a forgotten password can't be reset.
- The login cookie can't be read by scripts. The database holds only a hash of it. It lasts 30 days from the last visit.
- Rooms made or joined while logged in belong to the account. Rooms from before are added only when the person asks.
- When a finished room is deleted, its members with accounts keep the title, date and chosen place for one year, and nothing about other people.
- Accounts unused for 2 years are deleted.

## Database

    rooms  1 --- many  people  1 --- 0 or 1  votes
    users  1 --- many  sessions, links (to rooms), history, saved

- `rooms`: the plan, ranking weights and final choice
- `people`: name, start, transport and limits, linked to a room
- `votes`: one per person, for an area or a place in it

Deleting a room deletes its people and votes. Each change is saved in one transaction. The tables are in `backend/schema.sql`.
Stations, venues and lines are not in the database: they are fixed data files, because the planner also needs them to plan without a room.

## How it decides

1. Each platform (station + line) is a node. Riding, changing and waiting all cost time.
2. Dijkstra runs from each person's start, using only the transport they allow, with walking or auto/taxi at either end.
3. For each of 54 areas, every person gets their best door-to-door trip within their limits. Beaches, parks and sights use a list of named places instead, and big malls are added for shopping.
4. Areas that break a limit (time, budget, walking, changes) are dropped. If fewer than 3 are left, the closest compromises are shown and labelled.
5. The rest are scored by how much worse each is than the best one: an extra hour counts the same as an extra ₹150. For cafés, food, study and work, an area with fewer than 4 places loses 4 minutes for each one missing. Lower is better.
   Most balanced = 0.4 x longest trip + 0.25 x average trip + 0.2 x gap between the longest and shortest trip + 0.15 x highest fare.
   The gap is divided by (people / 6), so it counts three times as much for two people as for six. An area that is slower for everybody is not chosen just for being even: see `sensible` in `shared/engine.js`.
   Places inside an area are ranked with the same rules, using everyone's real trip to each place (`fairVenues`).
   The 10 best areas are then judged again by the trip to their fairest place. A near tie keeps the area whose centre is fairest: another area only goes first if its longest trip is at least 3 minutes shorter, or its highest fare is at least ₹30 lower and nobody travels over 3 minutes more (`clearly`).

6. The three shown are at least 2.5 km apart when possible, so they are real alternatives.

Even trips count, but they are not the only goal: 16 and 17 minutes beats 18 and 0, while 80/80/80 is still worse for everyone than 30/40/50.

The sample group (Borivali, Malad, Andheri, Panvel) shows why this matters:

| Method | Area | Longest trip | Total |
|---|---|---|---|
| Lowest total time | Andheri Station | 88 min | 125 min |
| Middle of the map | Kanjurmarg | 73 min | 239 min |
| MeetHalfway | Kurla Station | 51 min | 181 min |

## What is real and what is estimated

- **Sourced:** station and venue locations and opening hours (OpenStreetMap), auto and taxi rates (MMRTA, 1 Sep 2026), road distances (OSRM on OpenStreetMap data).
- **From a volunteer timetable, not official:** local train departures and last trains. Air-conditioned trains are left out because fares are for ordinary second class. It covers up to 31 May 2027; after that the site goes back to estimated train times until the data is renewed (see below).
- **Estimated:** metro times (typical gaps between trains, first and last trains), the Vasai-Diva-Panvel line, local train fares (the Railway Board table, applied to our own distances, so sometimes ₹5 off), metro fares (distance bands from an unofficial guide), road times (no live traffic), car and two-wheeler running costs. Wadala Road and Kopar Khairane positions are approximate.
- **Not included:** BEST buses, monorail, live delays, ratings, venue prices, weather, AI assistant.

Starts can be anywhere in the wider region, as far as Dahanu Road, Kasara, Khopoli, Uran and Panvel. Gavan's position is approximate. Meeting areas run from Colaba to Virar, Badlapur and Panvel.

## Renewing the timetable

Download `suburban-rail.zip` and `metro.zip` from https://github.com/reclaimchennai/India_GTFS (folder `maharashtra/mumbai`), unzip each into its own folder, then run
`node tools/build-timetable.cjs <rail folder> <metro folder> --check` and the tests. The train data comes from https://github.com/TracksideTransport/Mumbai-Suburban-Rail-GTFS. Both are ODbL 1.0: keep the credit, and `shared/data/timetable.js` stays under the same licence.

## Folders

    frontend/   what people see: index.html (the planner), pages/, css/, js/
    backend/    the server, rooms, accounts and the database code
    shared/     the planner's calculations and Mumbai data, used by both the page and the server
    test/       automatic tests
    tools/      scripts that rebuild the data
    docs/       hosting, login and demo notes
    data/       the saved database (created by the server, never shared or committed)

**frontend**
- `index.html`, `js/app.js`, `css/style.css` the planner, at `/plan`
- `pages/` Home, About, Contact, Privacy, Terms, Login and Account, all inside `pages/_frame.html`; `css/site.css` their look
- `js/map.js` the map; `js/icons.js` the icons; `js/look.js` light and dark; `js/places.js` place search; `js/room.js` talks to the server
- `js/me.js` who is logged in; `js/account.js` the account page; `js/site.js` the other pages; `js/privacy.js` "Delete my data"
- `js/card.js` the plan card: a picture of a confirmed plan, drawn in the browser
- `js/photos.js` real photos from Wikimedia Commons with authors and licences. A venue only gets a photo when OpenStreetMap links that exact place to one

**backend**
- `server.cjs` the server; `rooms.cjs` room rules and privacy; `accounts.cjs`, `google.cjs` accounts and Google sign-in
- `db.cjs`, `schema.sql` the SQLite database

**shared**
- `engine.js` routing and ranking; `timetable.js` finds real departures
- `data/network.js` lines, frequencies, fares, areas, sources; `data/osm.js` generated stations, venues, places; `data/roads.js` generated driving distances; `data/timetable.js` the generated timetable

`docs/HOSTING.md`, `Dockerfile` and `package.json` are for putting it online. `docs/LOGIN.md` and `.env.example` are for Google sign-in.

Local train fare table via [Mumbai-Suburban-Rail-GTFS](https://github.com/TracksideTransport/Mumbai-Suburban-Rail-GTFS), a volunteer project (ODbL, unofficial). Map data (c) OpenStreetMap contributors, ODbL. Map tiles by OpenFreeMap and OpenMapTiles, drawn with MapLibre. Photos: authors and licences are shown beside each photo.
