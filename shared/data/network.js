/* MeetHalfway - transport network definition for Mumbai.
 * Station coordinates come from js/data/osm.js (OpenStreetMap). This file holds
 * the parts OSM does not: stop order, service patterns, headways and fares.
 * Every number is tagged in SOURCES as "sourced" or "estimate". */
(function (root) {
  const WR = ['Virar','Nalla Sopara','Vasai Road','Naigaon','Bhayandar','Mira Road','Dahisar','Borivali','Kandivali','Malad','Goregaon','Ram Mandir','Jogeshwari','Andheri','Vile Parle','Santa Cruz','Khar Road','Bandra','Mahim Junction','Matunga Road','Dadar','Prabhadevi','Lower Parel','Mahalaxmi','Mumbai Central','Grant Road','Charni Road','Marine Lines','Churchgate'];
  const CR = ['Kalyan Junction','Thakurli','Dombivli','Kopar','Diva Junction','Mumbra','Kalva','Thane','Mulund','Nahur','Bhandup','Kanjur Marg','Vikhroli','Ghatkopar','Vidyavihar','Kurla','Sion','Matunga','Dadar','Parel','Currey Road','Chinchpokli','Byculla','Sandhurst Road','Masjid','Mumbai CSMT'];
  const HR_SOUTH = ['Mumbai CSMT','Masjid','Sandhurst Road','Dockyard Road','Reay Road','Cotton Green','Sewri','Wadala Road'];
  const PANVEL = ['Nerul','Seawoods','CBD Belapur','Kharghar','Mansarovar','Khandeshwar','Panvel'];
  const KASARA = ['Kasara','Umbermali','Khardi','Thansit','Atgaon','Asangaon','Vasind','Khadavli','Titwala','Ambivli','Shahad','Kalyan Junction'];
  const KARJAT = ['Karjat','Bhivpuri Road','Neral Junction','Shelu','Vangani','Badlapur','Ambarnath','Ulhasnagar','Vithalwadi','Kalyan Junction'];
  const CR_FAST = ['Dombivli','Thane','Mulund','Ghatkopar','Kurla','Dadar','Byculla','Mumbai CSMT'];
  const URAN = ['Targhar','Baman-Dongri','Kharkopar','Gavan','Ranjanpada','Nhava Sheva','Dronagiri','Uran City'];
  const TH = ['Thane','Digha Gaon','Airoli','Rabale','Ghansoli','Kopar Khairane','Turbhe'];

  // mode 'rail' stops look up rail stations; 'metro' stops look up metro stations.
  // kmh = running speed between stops, dwell = minutes lost per stop,
  // headway = minutes between trains (expected wait is half of it).
  const slow = { mode: 'rail', operator: 'local', kmh: 50, dwell: 0.9 };
  const LINES = [
    { id: 'WR-S', name: 'Western Line', service: 'Slow', color: '#C8102E', headway: 5, stops: WR, ...slow },
    { id: 'WR-F', name: 'Western Line', service: 'Fast', color: '#C8102E', headway: 7, ...slow,
      stops: ['Virar','Nalla Sopara','Vasai Road','Naigaon','Bhayandar','Mira Road','Dahisar','Borivali','Andheri','Bandra','Dadar','Mumbai Central','Churchgate'] },
    { id: 'CR-S', name: 'Central Line', service: 'Slow', color: '#7A5230', headway: 5, stops: CR, ...slow },
    { id: 'CR-F', name: 'Central Line', service: 'Fast', color: '#7A5230', headway: 7, ...slow,
      stops: ['Kalyan Junction','Dombivli','Thane','Mulund','Ghatkopar','Kurla','Dadar','Byculla','Mumbai CSMT'] },
    { id: 'HR-P', name: 'Harbour Line', service: 'Panvel', color: '#0B7A4B', headway: 10, ...slow,
      stops: [...HR_SOUTH,'Guru Tegh Bahadur Nagar','Chuna Bhatti','Kurla','Tilak Nagar','Chembur','Govandi','Mankhurd','Vashi','Sanpada','Juinagar',...PANVEL] },
    { id: 'HR-G', name: 'Harbour Line', service: 'Goregaon', color: '#0B7A4B', headway: 15, ...slow,
      stops: [...HR_SOUTH,"King's Circle",'Mahim Junction','Bandra','Khar Road','Santa Cruz','Vile Parle','Andheri','Jogeshwari','Ram Mandir','Goregaon'] },
    { id: 'TH-V', name: 'Trans-Harbour Line', service: 'Vashi', color: '#0091B3', headway: 20, ...slow, stops: [...TH,'Sanpada','Vashi'] },
    { id: 'TH-P', name: 'Trans-Harbour Line', service: 'Panvel', color: '#0091B3', headway: 20, ...slow, stops: [...TH,'Juinagar',...PANVEL] },
    // Outer lines. Trains are much less frequent here, so the headways are rough.
    { id: 'WR-D', name: 'Western Line', service: 'Dahanu', color: '#C8102E', headway: 60, ...slow,
      stops: ['Dahanu Road','Vangaon','Boisar','Umroli','Palghar','Kelve Road','Saphale','Vaitarna','Virar'] },
    { id: 'CR-KS', name: 'Central Line', service: 'Fast', color: '#7A5230', headway: 30, ...slow, stops: [...KASARA, ...CR_FAST] },
    { id: 'CR-KJ', name: 'Central Line', service: 'Fast', color: '#7A5230', headway: 30, ...slow, stops: [...KARJAT, ...CR_FAST] },
    { id: 'CR-B', name: 'Central Line', service: 'Fast', color: '#7A5230', headway: 15, ...slow, stops: [...KARJAT.slice(5), ...CR_FAST] },
    { id: 'CR-KP', name: 'Central Line', service: 'Khopoli', color: '#7A5230', headway: 60, ...slow, stops: ['Khopoli','Lowjee','Dolavli','Kelavli','Palasdhari','Karjat'] },
    { id: 'UR-N', name: 'Uran Line', service: 'Nerul', color: '#0B7A4B', headway: 90, ...slow, stops: ['Nerul','Seawoods',...URAN] },
    { id: 'UR-B', name: 'Uran Line', service: 'Belapur', color: '#0B7A4B', headway: 70, ...slow, stops: ['CBD Belapur',...URAN] },
    { id: 'VD', name: 'Vasai-Diva-Panvel Line', service: '', color: '#6B5B95', headway: 150, ...slow,
      stops: ['Vasai Road','Juichandra','Kaman Road','Kharbhav','Bhivandi Road','Kopar','Diva Junction','Dativali','Nilaje','Taloje Panchanand','Navade Road','Kalamboli','Panvel'] },
    { id: 'M1', name: 'Metro Line 1', service: '', color: '#1565C0', mode: 'metro', operator: 'metro1', kmh: 45, dwell: 0.5, headway: 5,
      stops: ['Versova','D. N. Nagar','Azad Nagar','Andheri L1','Western Express Highway','Chakala - J.B. Nagar','Airport Road','Marol Naka','Saki Naka','Asalpha','Jagruti Nagar','Ghatkopar L1'] },
    { id: 'M2A', name: 'Metro Line 2A', service: '', color: '#D99A00', mode: 'metro', operator: 'mmmocl', kmh: 45, dwell: 0.5, headway: 9,
      stops: ['Dahisar (East) [Line 2]','Anand Nagar','Kandarpada','Mandapeshwar - I.C. Colony','Eksar','Borivali (West)','Shimpoli','Kandivali (West)','Dahanukarwadi','Valnai-Meeth Chowky','Malad (West)','Lower Malad','Bangur Nagar','Goregaon (West)','Oshiwara','Lower Oshiwara','Andheri (West)'] },
    { id: 'M2B', name: 'Metro Line 2B', service: '', color: '#D99A00', mode: 'metro', operator: 'mmmocl2b', kmh: 45, dwell: 0.5, headway: 10,
      stops: ['Mandale','Mankhurd','Deonar','Shivaji Chowk (Chembur)','Diamond Garden','Chembur'] },
    { id: 'M7', name: 'Metro Line 7', service: '', color: '#D7263D', mode: 'metro', operator: 'mmmocl', kmh: 45, dwell: 0.5, headway: 9,
      stops: ['Dahisar (East) [Line 7]','Ovaripada','Rashtriya Udyan','Devipada','Magathane','Poisar','Akurli','Kurar','Dindoshi','Aarey','Goregaon (East)','Jogeshwari (East)','Mogra','Gundavali'] },
    { id: 'M9', name: 'Metro Line 9', service: '', color: '#D7263D', mode: 'metro', operator: 'mmmocl', kmh: 45, dwell: 0.5, headway: 10,
      stops: ['Dahisar (East) [Line 9]','Penkarpada Gaon','Miragaon','Kashigaon'] },
    { id: 'M3', name: 'Metro Line 3 (Aqua)', service: '', color: '#00A19B', mode: 'metro', operator: 'mmrc', kmh: 50, dwell: 0.5, headway: 8,
      stops: ['Aarey JVLR','SEEPZ','MIDC - Andheri','Marol Naka','Chhatrapati Shivaji Maharaj International Airport - T2','Sahar Road','Chhatrapati Shivaji Maharaj International Airport - T1','Santacruz','Bandra Colony','Bandra Kurla Complex','Dharavi','Shitala Devi Mandir','Dadar','Siddhivinayak Temple','Worli','Acharya Atre Chowk','Science Centre','Mahalaxmi','Jagannath Shankar Sheth Metro','Grant Road','Girgaon','Kalbadevi','Chhatrapati Shivaji Maharaj Terminus','Hutatma Chowk','Churchgate','Vidhan Bhavan','Cuffe Parade'] },
  ];

  // [upper limit in km, rupees]. Past the last limit the last fare applies.
  const metroSlabs = [[3,10],[12,20],[18,30],[24,40],[30,50],[36,60],[Infinity,70]];
  const FARES = {
    // Second class: Railway Board table (Commercial Circular 24/2025) plus the MUTP surcharge, rounded as the railway does.
    // The table says 30 km; our straight-line distances run slightly long there, so 30.9 matches the published fares.
    local: [[10,5],[30.9,10],[55,15],[80,20],[95,25],[120,30],[Infinity,35]],
    metro1: [[2,10],[5,20],[12,30],[Infinity,40]],
    mmmocl: metroSlabs, mmmocl2b: metroSlabs, mmrc: metroSlabs,
  };
  // Local trains that start or end in Navi Mumbai cost Rs 5 more (CIDCO surcharge).
  const SURCHARGE = { operator: 'local', add: 5, stops: ['Vashi','Sanpada','Juinagar',...PANVEL,...TH.slice(1),...URAN].map(s => 'rail:' + s) };
  const HIRE = {
    auto: { label: 'Auto', base: 27, baseKm: 1.5, perKm: 18.22 },
    taxi: { label: 'Taxi', base: 33, baseKm: 1.5, perKm: 21.90 },
  };
  const OWN = { car: { label: 'Car', perKm: 8, kmhFactor: 1.05, park: 8 }, bike: { label: 'Two-wheeler', perKm: 2.5, kmhFactor: 1.3, park: 4 } };

  // Candidate meeting areas. The point is a landmark people actually meet at.
  const AREAS = [
    ['colaba','Colaba & Fort',18.9268,72.8320,'कुलाबा आणि फोर्ट'], ['churchgate','Churchgate & Marine Drive',18.9345,72.8262,'चर्चगेट'],
    ['girgaon','Girgaon Chowpatty',18.9540,72.8130,'गिरगाव चौपाटी'], ['lowerparel','Lower Parel',18.9945,72.8250,'लोअर परळ'],
    ['worli','Worli',19.0110,72.8190,'वरळी'], ['dadar','Dadar & Shivaji Park',19.0215,72.8405,'दादर'],
    ['matunga','Matunga',19.0275,72.8520,'माटुंगा'], ['wadala','Wadala',19.0230,72.8660,'वडाळा'],
    ['bandra','Bandra West',19.0595,72.8330,'वांद्रे पश्चिम'], ['bkc','Bandra Kurla Complex',19.0610,72.8590,'वांद्रे कुर्ला संकुल'],
    ['juhu','Juhu',19.1030,72.8275,'जुहू'], ['andheriw','Andheri West & Versova',19.1350,72.8315,'अंधेरी पश्चिम'],
    ['andherie','Andheri East',19.1155,72.8590,'अंधेरी पूर्व'], ['powai','Powai',19.1185,72.9080,'पवई'],
    ['kurla','Kurla',19.0865,72.8890,'कुर्ला'], ['ghatkopar','Ghatkopar',19.0880,72.9100,'घाटकोपर'],
    ['chembur','Chembur',19.0560,72.9000,'चेंबूर'], ['goregaon','Goregaon',19.1640,72.8480,'गोरेगाव'],
    ['malad','Malad West',19.1840,72.8360,'मालाड पश्चिम'], ['kandivali','Kandivali East',19.2090,72.8700,'कांदिवली पूर्व'],
    ['borivali','Borivali',19.2300,72.8560,'बोरिवली'], ['mulund','Mulund',19.1735,72.9560,'मुलुंड'],
    ['thane','Thane',19.1945,72.9730,'ठाणे'], ['vashi','Vashi',19.0710,72.9985,'वाशी'],
    ['nerul','Nerul',19.0330,73.0180,'नेरूळ'], ['belapur','CBD Belapur',19.0190,73.0390,'सीबीडी बेलापूर'],
    ['kharghar','Kharghar',19.0400,73.0680,'खारघर'], ['panvel','Panvel',18.9910,73.1165,'पनवेल'],
    // Centred on the station.
    ['mumbaicentral','Mumbai Central',18.9696,72.8193,'मुंबई सेंट्रल'], ['byculla','Byculla',18.9766,72.8328,'भायखळा'],
    ['mahim','Mahim',19.0407,72.8466,'माहीम'], ['sion','Sion',19.0465,72.8633,'शीव'],
    ['kurlastation','Kurla Station',19.0653,72.8793,'कुर्ला स्थानक'], ['khar','Khar',19.0682,72.8400,'खार'],
    ['santacruz','Santacruz',19.0793,72.8471,'सांताक्रूझ'], ['vileparle','Vile Parle',19.0999,72.8440,'विलेपार्ले'],
    ['andheri','Andheri Station',19.1197,72.8464,'अंधेरी स्थानक'], ['marol','Marol',19.1083,72.8790,'मरोळ'],
    ['jogeshwari','Jogeshwari',19.1386,72.8492,'जोगेश्वरी'], ['maladstation','Malad Station',19.1867,72.8486,'मालाड स्थानक'],
    ['kandivaliw','Kandivali Station',19.2041,72.8517,'कांदिवली स्थानक'], ['dahisar','Dahisar',19.2494,72.8596,'दहिसर'],
    ['miraroad','Mira Road',19.2817,72.8561,'मीरा रोड'], ['vasai','Vasai Road',19.3827,72.8320,'वसई रोड'],
    ['nallasopara','Nalla Sopara',19.4179,72.8186,'नालासोपारा'], ['virar','Virar',19.4553,72.8118,'विरार'],
    ['kanjurmarg','Kanjurmarg',19.1287,72.9280,'कांजुरमार्ग'], ['bhandup','Bhandup',19.1428,72.9377,'भांडुप'],
    ['govandi','Govandi',19.0554,72.9151,'गोवंडी'], ['airoli','Airoli',19.1585,72.9994,'ऐरोली'],
    ['koparkhairane','Kopar Khairane',19.1030,73.0115,'कोपरखैरणे'], ['dombivli','Dombivli',19.2181,73.0861,'डोंबिवली'],
    ['kalyan','Kalyan',19.2410,73.1290,'कल्याण'], ['badlapur','Badlapur',19.1666,73.2389,'बदलापूर'],
    // Destinations in their own right. Offered only for the activities listed.
    ['arnalabeach','Arnala Beach',19.4509,72.7488,'अर्नाळा बीच',['beach']], ['aksabeach','Aksa Beach',19.1854,72.7957,'अक्सा बीच',['beach']],
    ['madhbeach','Madh Beach',19.1510,72.7867,'मढ बीच',['beach']], ['versovabeach','Versova Beach',19.1300,72.8133,'वर्सोवा बीच',['beach']],
    ['juhubeach','Juhu Beach',19.1030,72.8231,'जुहू बीच',['beach']],
    ['carterbeach','Carter Road Beach',19.0691,72.8225,'कार्टर रोड बीच',['beach']],
    ['mahimbeach','Mahim Beach',19.0441,72.8382,'माहीम बीच',['beach']], ['dadarbeach','Dadar Beach',19.0219,72.8302,'दादर बीच',['beach']],
    ['prabhadevibeach','Prabhadevi Beach',19.0185,72.8255,'प्रभादेवी बीच',['beach']], ['girgaumbeach','Girgaum Chowpatty Beach',18.9544,72.8114,'गिरगाव चौपाटी',['beach']],
    ['sgnp','Sanjay Gandhi National Park',19.2259,72.8718,'संजय गांधी राष्ट्रीय उद्यान',['sights','outdoors']], ['bandrafort','Bandra Fort',19.0426,72.8189,'वांद्रे किल्ला',['sights']],
    ['banganga','Banganga Tank',18.9455,72.7937,'बाणगंगा',['sights']], ['crawford','Crawford Market',18.9473,72.8346,'क्रॉफर्ड मार्केट',['sights']],
    ['sewrifort','Sewri Fort',19.0005,72.8601,'शिवडी किल्ला',['sights']], ['vasaifort','Vasai Fort',19.3305,72.8144,'वसई किल्ला',['sights']],
    ['hanginggardens','Hanging Gardens, Malabar Hill',18.9566,72.8048,'हँगिंग गार्डन',['sights','outdoors']], ['bdlmuseum','Bhau Daji Lad Museum, Byculla',18.9792,72.8348,'भाऊ दाजी लाड संग्रहालय',['sights']],
    ['nehruscience','Nehru Science Centre, Worli',18.9907,72.8188,'नेहरू विज्ञान केंद्र',['sights']], ['worlifort','Worli Fort',19.0237,72.8168,'वरळी किल्ला',['sights']],
    ['sionfort','Sion Fort',19.0466,72.8676,'शीव किल्ला',['sights']], ['gilberthill','Gilbert Hill, Andheri',19.1205,72.84,'गिल्बर्ट हिल',['sights']],
    ['powailake','Powai Lake',19.1299,72.9104,'पवई तलाव',['sights','outdoors']], ['parsikhill','Parsik Hill, Belapur',19.0226,73.0292,'पारसिक हिल',['sights']],
    ['khargharview','Kharghar View Point',19.0765,73.0621,'खारघर व्ह्यू पॉइंट',['sights']], ['shivajipark','Shivaji Park, Dadar',19.0273,72.8382,'शिवाजी पार्क',['outdoors']],
    ['naturepark','Maharashtra Nature Park, Sion',19.0525,72.8615,'महाराष्ट्र निसर्ग उद्यान',['outdoors']], ['joggersbandra','Joggers Park, Bandra',19.0595,72.8214,'जॉगर्स पार्क',['outdoors']],
    ['fivegardens','Five Gardens, Matunga',19.0203,72.8544,'फाइव्ह गार्डन्स',['outdoors']], ['diamondgarden','Diamond Garden, Chembur',19.0532,72.9005,'डायमंड गार्डन',['outdoors']],
    ['joggersandheri','Joggers Park, Lokhandwala',19.1456,72.8212,'जॉगर्स पार्क',['outdoors']], ['chhotakashmir','Chhota Kashmir, Goregaon',19.1624,72.8732,'छोटा काश्मीर',['outdoors']],
    ['savarkarudyan','Veer Savarkar Udyan, Borivali',19.2273,72.8501,'वीर सावरकर उद्यान',['outdoors']], ['vrindavan','Vrindavan Udyan, Mulund',19.1849,72.951,'वृंदावन उद्यान',['outdoors']],
    ['upvan','Upvan, Thane',19.2205,72.9576,'उपवन',['outdoors']], ['grandcentral','NaMo Grand Central Park, Thane',19.2284,72.9903,'नमो ग्रँड सेंट्रल पार्क',['outdoors']],
    ['airolipark','Rajiv Gandhi Udyan, Airoli',19.1584,72.9948,'राजीव गांधी उद्यान',['outdoors']], ['centralghansoli','Central Park, Ghansoli',19.115,73.0046,'सेंट्रल पार्क',['outdoors']],
    ['wonderspark','Wonders Park, Nerul',19.0251,73.026,'वंडर्स पार्क',['outdoors']], ['centralkharghar','Central Park, Kharghar',19.0581,73.0678,'सेंट्रल पार्क',['outdoors']],
    ['khandeshwarpark','Khandeshwar Udyan, Panvel',19.0117,73.1085,'खांदेश्वर उद्यान',['outdoors']], ['joggersmira','Joggers Park, Mira Road',19.2746,72.8579,'जॉगर्स पार्क',['outdoors']],
    ['acholetalao','Achole Talao Garden, Nalla Sopara',19.41,72.8296,'आचोळे तलाव',['outdoors']], ['kalyanpark','Dharmadhikari Udyan, Kalyan',19.258,73.1287,'धर्माधिकारी उद्यान',['outdoors']],
    ['badlapurpark','Hirabai Mhatre Udyan, Badlapur',19.1793,73.2293,'हिराबाई म्हात्रे उद्यान',['outdoors']],
    ['viviana','Viviana Mall, Thane',19.2087,72.9716,'विवियाना मॉल',['shopping','movie']], ['oberoimall','Oberoi Mall, Goregaon',19.1738,72.8606,'ओबेरॉय मॉल',['shopping']],
    ['thakurmall','Thakur Mall, Dahisar',19.2633,72.8744,'ठाकूर मॉल',['shopping']], ['maxusmall','Maxus Mall, Bhayandar',19.2963,72.8485,'मॅक्सस मॉल',['shopping']],
    ['palmbeachmall','Palm Beach Galleria, Vashi',19.0850,73.0077,'पाम बीच गॅलेरिया',['shopping']], ['xperiamall','Lodha Xperia Mall, Dombivli',19.1656,73.0753,'लोढा एक्सपिरिया मॉल',['shopping']],
  ].map(([id, name, lat, lon, mr, only]) => ({ id, name, lat, lon, mr, ...(only ? { only } : {}) }));

  const SOURCES = [
    { what: 'Station and venue locations, opening hours', kind: 'sourced', note: 'OpenStreetMap contributors (ODbL)', url: 'https://www.openstreetmap.org/copyright' },
    { what: 'Auto and taxi fares', kind: 'sourced', note: 'MMRTA rates from 1 Sep 2026: auto ₹27, then ₹18.22/km; taxi ₹33, then ₹21.90/km. Real road distances. No waiting, tolls or night charge', url: 'https://www.businesstoday.in/india/story/mumbai-taxi-auto-fares-rise-from-today-check-revised-per-km-rates-minimum-fare-552417-2026-09-01' },
    { what: 'Local train fares', kind: 'estimate', note: 'Second class. Railway Board fare table, copied by the volunteer Mumbai-Suburban-Rail-GTFS project (ODbL), with \u20b95 extra for Navi Mumbai. Distances are our own, so a fare can be \u20b95 off', url: 'https://github.com/TracksideTransport/Mumbai-Suburban-Rail-GTFS' },
    { what: 'Metro fares', kind: 'estimate', note: 'Distance slabs from an unofficial guide', url: 'https://mumbaimetroroute.com/fares' },
    { what: 'Local train times and last trains', kind: 'sourced', note: 'Volunteer-made timetable by TracksideTransport and India_GTFS (ODbL), not official. Western line from Sep 2026, Harbour from May 2026, Central main line from Oct 2024, Trans-Harbour from Jan 2024. Covers up to 31 May 2027. No air-conditioned trains, delays or cancellations. The Vasai\u2013Diva\u2013Panvel line is estimated', url: 'https://github.com/TracksideTransport/Mumbai-Suburban-Rail-GTFS' },
    { what: 'Metro times', kind: 'estimate', note: 'Typical gaps between trains and first and last trains, from the volunteer India_GTFS project (ODbL)', url: 'https://github.com/reclaimchennai/India_GTFS' },
    { what: 'Road times', kind: 'estimate', note: 'Real road distances from OSRM (OpenStreetMap data) at typical peak or off-peak speeds. No live traffic', url: '' },
    { what: 'BEST buses, live delays, ratings, prices', kind: 'unavailable', note: 'Not connected in this version', url: '' },
  ];
  const api = { LINES, FARES, SURCHARGE, HIRE, OWN, AREAS, SOURCES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.MH_NET = api;
})(typeof window !== 'undefined' ? window : globalThis);
