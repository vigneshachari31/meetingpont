# Demo script and examiner questions

About 5 minutes. Lines in quotes are suggestions; say them your own way.

## Before you start

- [ ] Run `node serve.cjs` and open http://localhost:5173. You should see the homepage with an example group on the map.
- [ ] Open an **incognito window** at the same address and leave it behind. It acts as your friend's phone, so the demo does not depend on Wi-Fi.
- [ ] Check the internet. Only the map needs it; the recommendations work without it.
- [ ] Take screenshots of steps 2, 3 and 5 as a backup.
- [ ] Check two or three train fares on the RailOne app so you can say you did.

## The script

**1. The problem (30 seconds).** Start on the homepage, then click **Try this group** on the map.
> "Four friends live in Borivali, Malad, Andheri and Panvel. Google Maps tells you how to reach a place. It doesn't tell you which place is fair to all four."

**2. The result (60 seconds).** Point at the Matunga photo and the numbers under it, then scroll down and open **Compare the options**.

| Method | Area | Longest trip | Total time |
|---|---|---|---|
| Lowest total time | Borivali | 116 min | 155 min |
| Middle of the map | Powai | 89 min | 224 min |
| MeetHalfway | Matunga | 75 min | 198 min |

> "The lowest total time puts everyone in Borivali. That suits three people, but Meera travels 116 minutes. The middle of the map ignores the railway lines, so it's worse for the group. Ours adds 43 minutes in total and takes 41 off the longest trip."

**3. The trade-off (60 seconds).** Open the **Most balanced** menu at the top, choose **My own mix** and drag **Highest fare** to 0. Bandra Kurla Complex (BKC) appears in first place.
> "BKC is actually faster: 73 minutes at most, against 75. But someone pays ₹81 one way instead of ₹15, because it needs an auto. Our default counts cost, so Matunga wins. If your group doesn't mind the fare, the answer changes, and you can see why."

Go back to **Most balanced**.

**4. Limits, and honest failure (45 seconds).** Click the back arrow, click the train icons at the end of Meera's row, set her longest trip to **60** and click **Find our spot**.
> "Meera now has a hard limit of 60 minutes, so the answer moves to Nerul, on her side of the city."

Go back, set Aarav's longest trip to **60** too, and click **Find our spot**.
> "Now nothing fits. It says so, names the limits that block it, and shows the closest compromises, instead of pretending."

Go back, set both to **120** and click **Find our spot** again.

**5. Directions (30 seconds).** Under "How everyone gets there", click **Meera**.
> "Harbour Line to Kurla, change to the Central slow, get off at Matunga. She leaves at 1:40 to arrive by 2:55."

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

**Why isn't BKC first, if it's faster on both counts?**
Cost. The default is 50% longest trip, 30% average trip, 20% highest fare. BKC's highest fare is ₹81, Matunga's is ₹15.

**Why those weights?**
They're a design choice, not a law. Longest trip gets the most because the aim is to protect the worst-off person. I tested all 66 mixes of the three factors in 10% steps on the sample group: Matunga won 41, BKC 9, Borivali 8, Goregaon 5 and Dadar 3. So the weights do matter, which is why the user can change them.

**Why not make everyone's time equal?**
Equal can be worse for everyone. 80/80/80 minutes is equal, but 30/40/50 is better for all three.

**Which algorithm do you use?**
Dijkstra, on a graph of 322 platforms from 211 stations and 22 service patterns. Each station and line pair is its own node, so changing trains costs walking and waiting time. Fast and slow trains are separate patterns.

**Why Dijkstra and not A\*?**
A\* aims at one destination. Dijkstra gives the cost from one person to every station in one run, and we then compare 28 areas.

**How fast is it?**
About 40 ms for four people on my laptop. The simple version of Dijkstra is O(V²), which is fine for 322 nodes. A whole-India version would need a priority queue.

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

**Why only 28 areas?**
I picked known meeting areas, 22 in Mumbai plus Thane, Vashi, Nerul, Belapur, Kharghar and Panvel, so every result is a place people would go. The cost is that a good spot outside the list is never suggested.

**What does a score of 87 mean?**
It compares areas within this one group. 100 would be the best on every factor. Don't compare scores between groups.

**Is a hidden start really private?**
Other browsers never receive the location or route, and a test checks this. They do see travel time and fare, which hint at distance. The server also stores starts unencrypted, so a public version would need better protection.

**How did you test it?**
30 automated tests. They cover journeys, outer stations, short auto distances, page security, fares, limits, each ranking mode, voting, permissions, privacy and the database.

**Why no BEST buses?**
I had no reliable route and schedule data, and I didn't want to make it up. The site lists buses as not available.

**Did you use AI?**
Answer truthfully and follow your college's rules on declaring it. Be ready to explain any part of the code below.

## Code to know before the viva

- [js/engine.js:77](js/engine.js#L77) Dijkstra from one person
- [js/engine.js:211](js/engine.js#L211) the fairness score
- [js/engine.js:225](js/engine.js#L225) limits, ranking, compromises
- [js/engine.js:17](js/engine.js#L17) the weights
- [js/data/network.js:16](js/data/network.js#L16) lines and stops
- [server/rooms.cjs:86](server/rooms.cjs#L86) what other people may see
- [server/schema.sql](server/schema.sql) the database tables
- [server/db.cjs:39](server/db.cjs#L39) saving a room in one transaction
