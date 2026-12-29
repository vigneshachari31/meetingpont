# MeetHalfway Mumbai

Finds the fairest areas in Mumbai, Thane and Navi Mumbai for a group to meet, with each person's route, time and fare.

## Run it

    node serve.cjs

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
| Two browsers on this computer | `node serve.cjs` |
| Phones on the same Wi-Fi | `node serve.cjs --lan`, and allow it if Windows Firewall asks |
| Anyone, anywhere | Put it on a host that runs Node and keeps files between restarts, with HTTPS |

- Starts and routes are hidden from the group unless the person shows them. Ranking runs on the server, so other browsers never receive them. Others do see travel time and fare, which hint at how far away someone is.
- Anyone with the link can join, up to 8 people. There are no accounts: your browser remembers you, so clearing its data means joining again.
- Rooms are saved in a SQLite database, `data/meethalfway.db`, unencrypted and including starts. Rooms unchanged for 30 days are deleted the next time the server starts or someone creates a room. The file is ignored by git and never served.
- On a plain `http://` Wi-Fi address, phones block "Use my current location". Search or pick on the map instead.

## Database

    rooms  1 --- many  people  1 --- 0 or 1  votes

- `rooms`: the plan, ranking weights and final choice
- `people`: name, start, transport and limits, linked to a room
- `votes`: one per person, for an area or a place in it

Deleting a room deletes its people and votes. Each change is saved in one transaction. The tables are in `server/schema.sql`.
Stations, venues and lines are not in the database: they are fixed data files, because the page also needs them to plan without a room.

## How it decides

1. Each platform (station + line) is a node. Riding, changing and waiting all cost time.
2. Dijkstra runs from each person's start, using only the transport they allow, with walking or auto/taxi at either end.
3. For each of 28 areas, every person gets their best door-to-door trip within their limits.
4. Areas that break a limit (time, budget, walking, changes) are dropped. If fewer than 3 are left, the closest compromises are shown and labelled.
5. The rest are scored. Each factor is scaled 0 to 1 across the areas, and lower is better.
   Most balanced = 0.5 x longest trip + 0.3 x average trip + 0.2 x highest fare.

Equal times are not a goal: 80/80/80 minutes is "equal" but worse for everyone than 30/40/50.

The sample group (Borivali, Malad, Andheri, Panvel) shows why this matters:

| Method | Area | Longest trip | Total |
|---|---|---|---|
| Lowest total time | Borivali | 116 min | 155 min |
| Middle of the map | Powai | 89 min | 224 min |
| MeetHalfway | Matunga | 75 min | 198 min |

## What is real and what is estimated

- **Sourced:** station and venue locations and opening hours (OpenStreetMap), auto and taxi rates (MMRTA, 1 Sep 2026), road distances (OSRM on OpenStreetMap data).
- **Estimated:** train and metro times (modelled from distance, stops and assumed frequency), train and metro fares (bands fitted to unofficial guides), road times (no live traffic), car and two-wheeler running costs. Wadala Road and Kopar Khairane positions are approximate.
- **Not included:** BEST buses, monorail, live delays, last trains, ratings, venue prices, weather, AI assistant.

Starts can be anywhere in the wider region, as far as Dahanu Road, Kasara, Khopoli, Uran and Panvel. Trains on those outer lines use rough frequencies, and Gavan's position is approximate. Meeting areas are in Mumbai, Thane and Navi Mumbai.

## Files

- `js/engine.js` routing and ranking, no browser code
- `js/data/network.js` lines, frequencies, fares, areas, sources
- `js/data/roads.js` generated driving distances, used for auto, taxi and car trips
- `js/data/osm.js` generated stations, venues, places
- `serve.cjs`, `server/rooms.cjs` the server, room rules and privacy
- `server/db.cjs`, `server/schema.sql` the SQLite database
- `js/room.js` talks to the server
- `js/app.js`, `css/style.css`, `index.html` the page
- `js/map.js` the map: own style, animated routes, markers
- `js/icons.js` the icon set
- `js/data/photos.js` real photos from Wikimedia Commons with authors and licences. A venue only gets a photo when OpenStreetMap links that exact place to one

Map data (c) OpenStreetMap contributors, ODbL. Map tiles by OpenFreeMap and OpenMapTiles, drawn with MapLibre. Photos: authors and licences are shown beside each photo.
