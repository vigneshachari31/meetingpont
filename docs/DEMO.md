# Demo script and examiner questions

About 5 minutes. Lines in quotes are suggestions; say them your own way.

## Before you start

- [ ] Run `node backend/server.cjs` and open http://localhost:5173. You should see the homepage with an example group on the map.
- [ ] Open an **incognito window** at the same address and leave it behind. It acts as your friend's phone, so the demo does not depend on Wi-Fi.
- [ ] Check the internet. Only the map needs it; the recommendations work without it.
- [ ] Take screenshots of steps 2, 3 and 5 as a backup.
- [ ] Check two or three train fares on the RailOne app so you can say you did.

## The script

**1. The problem (30 seconds).** Start on the homepage, then click **Try this group** on the map.
> "Four friends live in Borivali, Malad, Andheri and Panvel. Google Maps tells you how to reach a place. It doesn't tell you which place is fair to all four."

**2. The result (60 seconds).** Point at the Kurla Station photo and the numbers under it, then scroll down and open **Compare the options**.

| Method | Area | Longest trip | Total time |
|---|---|---|---|
| Lowest total time | Andheri Station | 100 min | 136 min |
| Middle of the map | Kanjurmarg | 79 min | 253 min |
| MeetHalfway | Kurla Station | 58 min | 197 min |

> "The lowest total time puts everyone in Andheri. That suits three people, but Meera travels 100 minutes. The middle of the map ignores the railway lines, so it's worse for the group. Ours adds 61 minutes in total and takes 42 off the longest trip."

**3. The trade-off (60 seconds).** Open the **Most balanced** menu at the top and choose **Fastest overall**. Andheri Station moves to first place.
> "Andheri has the lowest total time, because three of the four live near it. But Meera travels 100 minutes. Our default protects the worst-off person, so Kurla wins with 58. If your group prefers the lowest total, the answer changes, and you can see why."

Go back to **Most balanced**.

**4. Limits, and honest failure (45 seconds).** Click the back arrow, click the train icons at the end of Meera's row, set her longest trip to **50** and click **Find our spot**.
> "Meera now has a hard limit of 50 minutes, so the answer moves to Govandi, closer to her on the Harbour Line."

Go back, set Aarav's longest trip to **50** too, and click **Find our spot**.
> "Now nothing fits. It says so, names the limits that block it, and shows the closest compromises, instead of pretending."

Go back, set both to **120** and click **Find our spot** again.

**5. Directions (30 seconds).** Under "How everyone gets there", click **Meera**.
> "Harbour Line straight to Kurla, no changes. She leaves at 1:57 to arrive by 2:55."

**6. Shared room (75 seconds).**
1. At the top, click **Invite friends by link**, enter your name, create the room.
2. Add your start: type `borivali`, press Enter.
3. Copy the link into the incognito window. Join as Meera, type `panvel`, press Enter.
4. Vote as Meera. Show the vote arriving in your window.
5. Point at "Ready, start hidden", then click **Make ... final**.
> "The ranking runs on the server, so my browser never receives where she starts."

**7. Close (15 seconds).**
> "Times and train fares are estimates and the site labels them. The next step would be BEST buses and official timetables."

## Likely questions

**What database do you use, and how is it designed?**
SQLite, with three tables. One room has many people, and each person has at most one vote. Foreign keys delete people and votes when a room is deleted, and each change is one transaction, so a room is never half saved.

**Why SQLite and not MySQL or PostgreSQL?**
It's one file with no separate server, which suits a project this size. It allows one writer at a time, so with many users or several servers I'd move to PostgreSQL.

**How do you prevent SQL injection?**
Every value goes in through a prepared statement, never joined into the SQL text. A test uses a name containing `DROP TABLE` and checks it is stored as plain text.

**Why aren't stations and venues in the database?**
They don't change while the site runs, and the page needs them in the browser to plan without a room.

**Why isn't Andheri first, if its total time is lower?**
Fairness. The default is 50% longest trip, 30% average trip, 20% highest fare. Andheri's longest trip is 100 minutes, Kurla's is 58.

**Why those weights?**
They're a design choice, not a law. Longest trip gets the most because the aim is to protect the worst-off person. I tested all 66 mixes of the three factors in 10% steps on the sample group: Kurla Station won 45 and Andheri Station 21. So the weights do matter, which is why the user can change them.

**Why not make everyone's time equal?**
Equal can be worse for everyone. 80/80/80 minutes is equal, but 30/40/50 is better for all three.

**Which algorithm do you use?**
Dijkstra, on a graph of 322 platforms from 211 stations and 22 service patterns. Each station and line pair is its own node, so changing trains costs walking and waiting time. Fast and slow trains are separate patterns.

**Why Dijkstra and not A\*?**
A\* aims at one destination. Dijkstra gives the cost from one person to every station in one run, and we then compare 54 areas.

**How fast is it?**
About 65 ms for four people on my laptop. The simple version of Dijkstra is O(V²), which is fine for 322 nodes. A whole-India version would need a priority queue.

**Is it only the shortest time?**
No. When choosing a route it also counts ₹3 as worth one minute and adds 4 minutes per vehicle boarded. Those are assumptions, and they are never shown as travel time.

**Where does the data come from?**
Stations and venues: OpenStreetMap. Auto and taxi fares: the September 2026 rates. Train and metro fares: bands fitted to unofficial guides, because I could not find an official table.

**How accurate are the fares?**
Auto and taxi fares use the September 2026 meter rates on real road distances from OSRM, which runs on OpenStreetMap data. On 4,948 separate trips, the typical difference from the meter fare for the real road distance was about ₹6. That is a check against map distances, not against paid rides. Traffic waiting, tolls, the night charge and app prices like Uber and Ola are not included.

**How accurate are the times?**
They're modelled from distance, number of stops and typical frequency, not a timetable. The modelled line lengths are close to published ones, for example 11.0 km against 11.4 for Metro Line 1. I have not checked them against real journeys.

**Does it handle traffic?**
Only roughly. Road speed drops at weekday peak hours. There's no live traffic, and train times don't change at peak.

**Why only 54 areas?**
I picked known meeting areas and busy stations with places around them, from Colaba to Virar, Badlapur and Panvel, so every result is a place people would go. Beaches, parks, sights and big malls have their own list of 51 named places. The cost is that a good spot outside the list is never suggested.

**What does a score of 87 mean?**
It compares areas within this one group. 100 would be the best on every factor. An extra hour costs as much as an extra ₹150. Don't compare scores between groups.

**Is a hidden start really private?**
Other browsers never receive the location or route, and a test checks this. They do see travel time and fare, which hint at distance. The server also stores starts unencrypted, so a public version would need better protection.

**How did you test it?**
34 automated tests. They cover journeys, every kind of activity, local groups across the region, outer stations, short auto distances, page security, fares, limits, each ranking mode, voting, permissions, privacy and the database.

**Why no BEST buses?**
I had no reliable route and schedule data, and I didn't want to make it up. The site lists buses as not available.

**Did you use AI?**
Answer truthfully and follow your college's rules on declaring it. Be ready to explain any part of the code below.

## Code to know before the viva

- [shared/engine.js](../shared/engine.js) Dijkstra from one person
- [shared/engine.js](../shared/engine.js) the fairness score
- [shared/engine.js](../shared/engine.js) limits, ranking, compromises
- [shared/engine.js](../shared/engine.js) the weights
- [shared/data/network.js](../shared/data/network.js) lines and stops
- [backend/rooms.cjs](../backend/rooms.cjs) what other people may see
- [backend/schema.sql](../backend/schema.sql) the database tables
- [backend/db.cjs](../backend/db.cjs) saving a room in one transaction
