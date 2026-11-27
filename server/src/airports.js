// Major passenger airports (IATA, lat, lon, country) used to pick a sensible default home airport.
// Only airports with lots of routes are listed so fare searches return results.
const A = `
YYZ,43.677,-79.630,CA;YUL,45.470,-73.741,CA;YVR,49.195,-123.184,CA;YYC,51.131,-114.010,CA;YEG,53.310,-113.580,CA
YOW,45.322,-75.667,CA;YWG,49.910,-97.240,CA;YHZ,44.881,-63.509,CA;YQB,46.791,-71.393,CA;YYJ,48.647,-123.426,CA
YXE,52.171,-106.700,CA;YQR,50.432,-104.666,CA;YLW,49.956,-119.378,CA;YXU,43.036,-81.154,CA;YHM,43.174,-79.935,CA
YYT,47.619,-52.752,CA;YQM,46.112,-64.679,CA;YFC,45.869,-66.531,CA;YQT,48.372,-89.324,CA;YSB,46.625,-80.799,CA
ATL,33.641,-84.427,US;LAX,33.942,-118.408,US;ORD,41.974,-87.907,US;DFW,32.900,-97.040,US;DEN,39.856,-104.674,US
JFK,40.641,-73.778,US;EWR,40.690,-74.174,US;LGA,40.777,-73.872,US;SFO,37.621,-122.379,US;SEA,47.450,-122.309,US
LAS,36.084,-115.154,US;MCO,28.431,-81.308,US;MIA,25.796,-80.287,US;FLL,26.072,-80.153,US;CLT,35.214,-80.947,US
PHX,33.437,-112.008,US;IAH,29.990,-95.337,US;BOS,42.366,-71.010,US;MSP,44.885,-93.222,US;DTW,42.216,-83.355,US
PHL,39.874,-75.243,US;BWI,39.177,-76.668,US;IAD,38.953,-77.456,US;DCA,38.852,-77.038,US;SAN,32.734,-117.190,US
TPA,27.976,-82.533,US;PDX,45.589,-122.595,US;SLC,40.790,-111.979,US;BNA,36.124,-86.678,US;AUS,30.197,-97.666,US
STL,38.749,-90.370,US;CLE,41.411,-81.850,US;PIT,40.491,-80.233,US;BUF,42.940,-78.732,US;MSY,29.993,-90.258,US
RDU,35.878,-78.787,US;CMH,39.998,-82.892,US;IND,39.717,-86.294,US;MCI,39.298,-94.714,US;HNL,21.318,-157.922,US
ANC,61.174,-149.996,US;SJC,37.363,-121.929,US;SMF,38.695,-121.591,US;OAK,37.721,-122.221,US;MKE,42.947,-87.897,US
MEX,19.436,-99.072,MX;CUN,21.037,-86.877,MX;GDL,20.522,-103.311,MX;MTY,25.779,-100.107,MX;PVR,20.680,-105.254,MX
LHR,51.470,-0.454,GB;LGW,51.148,-0.190,GB;MAN,53.354,-2.275,GB;EDI,55.950,-3.373,GB;BHX,52.454,-1.748,GB
DUB,53.421,-6.270,IE;CDG,49.010,2.548,FR;ORY,48.723,2.379,FR;NCE,43.658,7.215,FR;LYS,45.726,5.091,FR
AMS,52.310,4.768,NL;FRA,50.038,8.562,DE;MUC,48.354,11.786,DE;BER,52.366,13.503,DE;DUS,51.289,6.767,DE
HAM,53.630,9.988,DE;MAD,40.472,-3.561,ES;BCN,41.297,2.078,ES;PMI,39.552,2.739,ES;AGP,36.675,-4.499,ES
LIS,38.774,-9.134,PT;OPO,41.248,-8.681,PT;FCO,41.800,12.239,IT;MXP,45.630,8.723,IT;VCE,45.505,12.352,IT
ZRH,47.458,8.556,CH;GVA,46.238,6.109,CH;VIE,48.110,16.570,AT;BRU,50.901,4.484,BE;CPH,55.618,12.656,DK
ARN,59.650,17.919,SE;OSL,60.194,11.100,NO;HEL,60.317,24.963,FI;WAW,52.166,20.967,PL;PRG,50.101,14.260,CZ
BUD,47.437,19.256,HU;ATH,37.936,23.948,GR;IST,41.275,28.752,TR;KEF,63.985,-22.605,IS
SYD,-33.940,151.175,AU;MEL,-37.669,144.841,AU;BNE,-27.384,153.117,AU;PER,-31.940,115.967,AU;AKL,-37.008,174.792,NZ
NRT,35.772,140.393,JP;HND,35.549,139.780,JP;KIX,34.427,135.244,JP;ICN,37.460,126.441,KR;HKG,22.308,113.918,HK
SIN,1.364,103.991,SG;BKK,13.690,100.750,TH;DXB,25.253,55.364,AE;DOH,25.273,51.608,QA;DEL,28.556,77.100,IN
BOM,19.090,72.866,IN;GRU,-23.432,-46.469,BR;EZE,-34.822,-58.536,AR;BOG,4.702,-74.147,CO;LIM,-12.022,-77.114,PE
SCL,-33.393,-70.786,CL;PTY,9.071,-79.383,PA;SJO,9.994,-84.209,CR;PUJ,18.567,-68.363,DO;MBJ,18.504,-77.913,JM
JNB,-26.139,28.246,ZA;CPT,-33.965,18.602,ZA;CAI,30.122,31.406,EG;CMN,33.368,-7.590,MA`;

export const AIRPORTS = A.trim().split(/[;\n]/).map((s) => s.trim()).filter(Boolean).map((s) => {
  const [code, lat, lon, country] = s.split(',');
  return { code, lat: Number(lat), lon: Number(lon), country };
});

const R = 6371, rad = (x) => (x * Math.PI) / 180;
export const distanceKm = (a, b, c, d) => {
  const h = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

/** Nearest major airport to a point (within 600 km), or null. */
export function nearestAirport(lat, lon) {
  if (lat == null || lon == null) return null;
  const sorted = AIRPORTS.map((a) => ({ ...a, km: distanceKm(lat, lon, a.lat, a.lon) })).sort((x, y) => x.km - y.km);
  const best = sorted[0];
  return best && best.km < 600 ? { code: best.code, km: Math.round(best.km) } : null;
}

const EUR = new Set(['FR', 'DE', 'ES', 'IT', 'PT', 'NL', 'BE', 'AT', 'IE', 'FI', 'GR', 'LU', 'SK', 'SI', 'EE', 'LV', 'LT', 'MT', 'CY', 'HR']);
export function currencyFor(country) {
  const c = String(country || '').toUpperCase();
  if (c === 'CA') return 'CAD';
  if (c === 'US') return 'USD';
  if (c === 'GB') return 'GBP';
  if (c === 'AU') return 'AUD';
  if (c === 'MX') return 'MXN';
  if (EUR.has(c)) return 'EUR';
  return null; // leave as is
}

// Watched when a user has "Travel deals anywhere" on, so hotel/event deals exist beyond their own city.
export const POPULAR_PLACES = [
  // Canada
  ['Toronto','CA',43.6532,-79.3832],['Montreal','CA',45.5019,-73.5674],['Vancouver','CA',49.2827,-123.1207],['Calgary','CA',51.0447,-114.0719],
  ['Ottawa','CA',45.4215,-75.6972],['Quebec City','CA',46.8139,-71.208],['Halifax','CA',44.6488,-63.5752],['Niagara Falls','CA',43.0896,-79.0849],
  ['Banff','CA',51.1784,-115.5708],['Victoria','CA',48.4284,-123.3656],
  // USA
  ['New York','US',40.7128,-74.006],['Las Vegas','US',36.1699,-115.1398],['Orlando','US',28.5383,-81.3792],['Miami','US',25.7617,-80.1918],
  ['Los Angeles','US',34.0522,-118.2437],['San Francisco','US',37.7749,-122.4194],['Chicago','US',41.8781,-87.6298],['Boston','US',42.3601,-71.0589],
  ['Nashville','US',36.1627,-86.7816],['New Orleans','US',29.9511,-90.0715],['Honolulu','US',21.3069,-157.8583],['San Diego','US',32.7157,-117.1611],
  ['Fort Lauderdale','US',26.1224,-80.1373],['Tampa','US',27.9506,-82.4572],
  // Caribbean & Mexico
  ['Cancun','MX',21.1619,-86.8515],['Puerto Vallarta','MX',20.6534,-105.2253],['Mexico City','MX',19.4326,-99.1332],['Punta Cana','DO',18.5601,-68.3725],
  ['Montego Bay','JM',18.4762,-77.8939],['Varadero','CU',23.1394,-81.2861],['Nassau','BS',25.0443,-77.3504],['San Juan','PR',18.4655,-66.1057],
  // Europe
  ['London','GB',51.5072,-0.1276],['Paris','FR',48.8566,2.3522],['Lisbon','PT',38.7223,-9.1393],['Barcelona','ES',41.3874,2.1686],
  ['Rome','IT',41.9028,12.4964],['Amsterdam','NL',52.3676,4.9041],['Dublin','IE',53.3498,-6.2603],['Reykjavik','IS',64.1466,-21.9426],
  // Further
  ['Tokyo','JP',35.6762,139.6503],['Bangkok','TH',13.7563,100.5018],['Dubai','AE',25.2048,55.2708],['Sydney','AU',-33.8688,151.2093],
].map(([city, country, lat, lon]) => ({ city, country, lat, lon }));


/** Other major airports within `km` of an airport (e.g. YYZ → YHM, BUF), nearest first. */
export function nearbyAirports(code, km = 130) {
  const a = AIRPORTS.find((x) => x.code === code); if (!a) return [];
  return AIRPORTS.filter((x) => x.code !== code).map((x) => ({ code: x.code, d: distanceKm(a.lat, a.lon, x.lat, x.lon) }))
    .filter((x) => x.d <= km).sort((x, y) => x.d - y.d).map((x) => x.code);
}

export const AIRPORT_BY_CODE = Object.fromEntries(AIRPORTS.map((a) => [a.code, a]));
/** Major airports within km of a point (nearest first). */
export function airportsNear(lat, lon, km = 150) {
  return AIRPORTS.map((a) => ({ ...a, km: distanceKm(lat, lon, a.lat, a.lon) })).filter((a) => a.km <= km).sort((x, y) => x.km - y.km);
}

// Airport → city / airport name, so people see "Toronto (Pearson)" instead of "YYZ"
const NAMES = `YYZ|Toronto|Pearson;YUL|Montreal|Trudeau;YVR|Vancouver|Vancouver Intl;YYC|Calgary|Calgary Intl;YEG|Edmonton|Edmonton Intl
YOW|Ottawa|Macdonald-Cartier;YWG|Winnipeg|Richardson;YHZ|Halifax|Stanfield;YQB|Quebec City|Jean Lesage;YYJ|Victoria|Victoria Intl
YXE|Saskatoon|Saskatoon Intl;YQR|Regina|Regina Intl;YLW|Kelowna|Kelowna Intl;YXU|London, ON|London Intl;YHM|Hamilton|Munro
YYT|St. John's|St. John's Intl;YQM|Moncton|Moncton Intl;YFC|Fredericton|Fredericton Intl;YQT|Thunder Bay|Thunder Bay Intl;YSB|Sudbury|Greater Sudbury
ATL|Atlanta|Hartsfield-Jackson;LAX|Los Angeles|LAX;ORD|Chicago|O'Hare;DFW|Dallas|Dallas/Fort Worth;DEN|Denver|Denver Intl
JFK|New York|JFK;EWR|New York|Newark;LGA|New York|LaGuardia;SFO|San Francisco|SFO;SEA|Seattle|Sea-Tac
LAS|Las Vegas|Harry Reid;MCO|Orlando|Orlando Intl;MIA|Miami|Miami Intl;FLL|Fort Lauderdale|Fort Lauderdale-Hollywood;CLT|Charlotte|Charlotte Douglas
PHX|Phoenix|Sky Harbor;IAH|Houston|Bush Intercontinental;BOS|Boston|Logan;MSP|Minneapolis|MSP;DTW|Detroit|Detroit Metro
PHL|Philadelphia|Philadelphia Intl;BWI|Baltimore|BWI;IAD|Washington, DC|Dulles;DCA|Washington, DC|Reagan National;SAN|San Diego|San Diego Intl
TPA|Tampa|Tampa Intl;PDX|Portland|Portland Intl;SLC|Salt Lake City|Salt Lake City Intl;BNA|Nashville|Nashville Intl;AUS|Austin|Austin-Bergstrom
STL|St. Louis|Lambert;CLE|Cleveland|Hopkins;PIT|Pittsburgh|Pittsburgh Intl;BUF|Buffalo|Buffalo Niagara;MSY|New Orleans|Louis Armstrong
RDU|Raleigh-Durham|RDU;CMH|Columbus|John Glenn;IND|Indianapolis|Indianapolis Intl;MCI|Kansas City|Kansas City Intl;HNL|Honolulu|Daniel K. Inouye
ANC|Anchorage|Ted Stevens;SJC|San Jose|Mineta;SMF|Sacramento|Sacramento Intl;OAK|Oakland|Oakland Intl;MKE|Milwaukee|Mitchell
MEX|Mexico City|Benito Juárez;CUN|Cancún|Cancún Intl;GDL|Guadalajara|Guadalajara Intl;MTY|Monterrey|Monterrey Intl;PVR|Puerto Vallarta|Gustavo Díaz Ordaz
LHR|London|Heathrow;LGW|London|Gatwick;MAN|Manchester|Manchester;EDI|Edinburgh|Edinburgh;BHX|Birmingham|Birmingham
DUB|Dublin|Dublin;CDG|Paris|Charles de Gaulle;ORY|Paris|Orly;NCE|Nice|Côte d'Azur;LYS|Lyon|Saint-Exupéry
AMS|Amsterdam|Schiphol;FRA|Frankfurt|Frankfurt;MUC|Munich|Munich;BER|Berlin|Brandenburg;DUS|Düsseldorf|Düsseldorf
HAM|Hamburg|Hamburg;MAD|Madrid|Barajas;BCN|Barcelona|El Prat;PMI|Palma de Mallorca|Palma;AGP|Málaga|Málaga
LIS|Lisbon|Humberto Delgado;OPO|Porto|Francisco Sá Carneiro;FCO|Rome|Fiumicino;MXP|Milan|Malpensa;VCE|Venice|Marco Polo
ZRH|Zurich|Zurich;GVA|Geneva|Geneva;VIE|Vienna|Vienna;BRU|Brussels|Brussels;CPH|Copenhagen|Kastrup
ARN|Stockholm|Arlanda;OSL|Oslo|Gardermoen;HEL|Helsinki|Helsinki-Vantaa;WAW|Warsaw|Chopin;PRG|Prague|Václav Havel
BUD|Budapest|Ferenc Liszt;ATH|Athens|Athens Intl;IST|Istanbul|Istanbul;KEF|Reykjavík|Keflavík
SYD|Sydney|Kingsford Smith;MEL|Melbourne|Tullamarine;BNE|Brisbane|Brisbane;PER|Perth|Perth;AKL|Auckland|Auckland
NRT|Tokyo|Narita;HND|Tokyo|Haneda;KIX|Osaka|Kansai;ICN|Seoul|Incheon;HKG|Hong Kong|Hong Kong Intl
SIN|Singapore|Changi;BKK|Bangkok|Suvarnabhumi;DXB|Dubai|Dubai Intl;DOH|Doha|Hamad;DEL|Delhi|Indira Gandhi
BOM|Mumbai|Chhatrapati Shivaji;GRU|São Paulo|Guarulhos;EZE|Buenos Aires|Ezeiza;BOG|Bogotá|El Dorado;LIM|Lima|Jorge Chávez
SCL|Santiago|Arturo Merino Benítez;PTY|Panama City|Tocumen;SJO|San José, Costa Rica|Juan Santamaría;PUJ|Punta Cana|Punta Cana Intl;MBJ|Montego Bay|Sangster
JNB|Johannesburg|O.R. Tambo;CPT|Cape Town|Cape Town Intl;CAI|Cairo|Cairo Intl;CMN|Casablanca|Mohammed V`;
const EXTRA_CITIES = {
  // metro / city codes (an API may return these instead of a single airport)
  YTO: 'Toronto', YMQ: 'Montreal', YEA: 'Edmonton', NYC: 'New York', CHI: 'Chicago', WAS: 'Washington, DC', DTT: 'Detroit', HOU: 'Houston', QDF: 'Dallas',
  ORL: 'Orlando', QLA: 'Los Angeles', QSF: 'San Francisco', LON: 'London', PAR: 'Paris', MIL: 'Milan', ROM: 'Rome', BER: 'Berlin', STO: 'Stockholm', OSL: 'Oslo',
  MOW: 'Moscow', REK: 'Reykjavík', BUH: 'Bucharest', TCI: 'Tenerife', TYO: 'Tokyo', OSA: 'Osaka', SEL: 'Seoul', BJS: 'Beijing', SHA: 'Shanghai',
  SAO: 'São Paulo', RIO: 'Rio de Janeiro', BUE: 'Buenos Aires', MEL: 'Melbourne', SYD: 'Sydney',
  // Canada
  YTZ: 'Toronto (Billy Bishop)', YKF: 'Kitchener-Waterloo', YQG: 'Windsor', YYG: 'Charlottetown', YSJ: 'Saint John', YDF: 'Deer Lake', YQX: 'Gander',
  YZF: 'Yellowknife', YXY: 'Whitehorse', YXX: 'Abbotsford', YXS: 'Prince George', YQQ: 'Comox', YKA: 'Kamloops', YCD: 'Nanaimo', YXJ: 'Fort St. John',
  YMM: 'Fort McMurray', YQU: 'Grande Prairie', YXH: 'Medicine Hat', YQL: 'Lethbridge', YPR: 'Prince Rupert', YAM: 'Sault Ste. Marie', YTS: 'Timmins',
  YGK: 'Kingston', YQY: 'Sydney, NS', YZV: 'Sept-Îles', YBG: 'Saguenay',
  // Caribbean, Mexico & Central America
  SDQ: 'Santo Domingo', POP: 'Puerto Plata', LRM: 'La Romana', STI: 'Santiago (DR)', VRA: 'Varadero', HAV: 'Havana', CCC: 'Cayo Coco', HOG: 'Holguín',
  SNU: 'Santa Clara', CYO: 'Cayo Largo', SCU: 'Santiago de Cuba', SJD: 'Los Cabos', ZIH: 'Ixtapa', MZT: 'Mazatlán', HUX: 'Huatulco', CZM: 'Cozumel',
  ACA: 'Acapulco', OAX: 'Oaxaca', MID: 'Mérida', TQO: 'Tulum', NAS: 'Nassau', FPO: 'Freeport', ELH: 'Eleuthera', SJU: 'San Juan', AUA: 'Aruba',
  BGI: 'Barbados', UVF: 'St. Lucia', SXM: 'St. Maarten', CUR: 'Curaçao', BON: 'Bonaire', ANU: 'Antigua', GND: 'Grenada', POS: 'Trinidad',
  TAB: 'Tobago', SKB: 'St. Kitts', STT: 'St. Thomas', STX: 'St. Croix', PLS: 'Turks & Caicos', GCM: 'Grand Cayman', KIN: 'Kingston (Jamaica)',
  BZE: 'Belize City', RTB: 'Roatán', SAL: 'San Salvador', GUA: 'Guatemala City', MGA: 'Managua', LIR: 'Liberia (Costa Rica)', BDA: 'Bermuda',
  // USA
  EYW: 'Key West', RSW: 'Fort Myers', PBI: 'West Palm Beach', SRQ: 'Sarasota', PIE: 'St. Petersburg', JAX: 'Jacksonville', SFB: 'Orlando (Sanford)',
  MYR: 'Myrtle Beach', SAV: 'Savannah', CHS: 'Charleston', PNS: 'Pensacola', ECP: 'Panama City Beach', BDL: 'Hartford', ALB: 'Albany', SYR: 'Syracuse',
  ROC: 'Rochester', ORF: 'Norfolk', RIC: 'Richmond', OKC: 'Oklahoma City', TUL: 'Tulsa', OMA: 'Omaha', DSM: 'Des Moines', MEM: 'Memphis', SAT: 'San Antonio',
  ELP: 'El Paso', ABQ: 'Albuquerque', TUS: 'Tucson', BOI: 'Boise', GEG: 'Spokane', RNO: 'Reno', ONT: 'Ontario (CA)', BUR: 'Burbank', LGB: 'Long Beach',
  SNA: 'Orange County', PSP: 'Palm Springs', OGG: 'Maui', KOA: 'Kona', LIH: 'Kauai', ITO: 'Hilo', MDW: 'Chicago (Midway)', HOU_: 'Houston',
  DAL: 'Dallas (Love Field)', BHM: 'Birmingham (AL)', SDF: 'Louisville', CVG: 'Cincinnati', GRR: 'Grand Rapids', PVD: 'Providence', PWM: 'Portland (Maine)',
  BTV: 'Burlington', MHT: 'Manchester (NH)', ACY: 'Atlantic City', ISP: 'Long Island', HPN: 'White Plains', SWF: 'Newburgh', PIT_: 'Pittsburgh',
  SJC_: 'San Jose', FAT: 'Fresno', SBA: 'Santa Barbara', JAC: 'Jackson Hole', BZN: 'Bozeman', MSO: 'Missoula', FAI: 'Fairbanks', JNU: 'Juneau',
  // Europe & beyond
  FAO: 'Faro', PDL: 'Ponta Delgada (Azores)', FNC: 'Madeira', SNN: 'Shannon', ORK: 'Cork', GLA: 'Glasgow', BFS: 'Belfast', STN: 'London (Stansted)',
  LTN: 'London (Luton)', TFS: 'Tenerife', LPA: 'Gran Canaria', ACE: 'Lanzarote', IBZ: 'Ibiza', SVQ: 'Seville', VLC: 'Valencia', ALC: 'Alicante',
  BIO: 'Bilbao', SPU: 'Split', DBV: 'Dubrovnik', ZAG: 'Zagreb', NAP: 'Naples', CTA: 'Catania', PMO: 'Palermo', BLQ: 'Bologna', FLR: 'Florence',
  PSA: 'Pisa', BGY: 'Milan (Bergamo)', CIA: 'Rome (Ciampino)', MRS: 'Marseille', BOD: 'Bordeaux', TLS: 'Toulouse', EIN: 'Eindhoven',
  CGN: 'Cologne', STR: 'Stuttgart', NUE: 'Nuremberg', KRK: 'Kraków', GDN: 'Gdańsk', OTP: 'Bucharest', SOF: 'Sofia', BEG: 'Belgrade',
  SKG: 'Thessaloniki', HER: 'Crete (Heraklion)', JTR: 'Santorini', JMK: 'Mykonos', RHO: 'Rhodes', CFU: 'Corfu', AYT: 'Antalya', SAW: 'Istanbul (Sabiha)',
  TLV: 'Tel Aviv', AMM: 'Amman', RAK: 'Marrakech', TUN: 'Tunis', NBO: 'Nairobi', ADD: 'Addis Ababa', LOS: 'Lagos', ACC: 'Accra',
  MNL: 'Manila', CEB: 'Cebu', SGN: 'Ho Chi Minh City', HAN: 'Hanoi', DPS: 'Bali', CGK: 'Jakarta', KUL: 'Kuala Lumpur', HKT: 'Phuket',
  CNX: 'Chiang Mai', TPE: 'Taipei', PEK: 'Beijing', PVG: 'Shanghai', CAN: 'Guangzhou', MLE: 'Maldives', CMB: 'Colombo', KTM: 'Kathmandu',
  PPT: 'Tahiti', NAN: 'Fiji', CHC: 'Christchurch', ZQN: 'Queenstown', OOL: 'Gold Coast', CNS: 'Cairns', ADL: 'Adelaide',
  MDE: 'Medellín', CTG: 'Cartagena', UIO: 'Quito', GYE: 'Guayaquil', CUZ: 'Cusco', MVD: 'Montevideo', GIG: 'Rio de Janeiro', SSA: 'Salvador',
};
export const AIRPORT_INFO = Object.fromEntries(NAMES.trim().split(/[;\n]/).map((x) => x.trim()).filter(Boolean).map((x) => {
  const [code, city, airport] = x.split('|'); return [code, { city, airport }];
}));
/** "Toronto" for YYZ; falls back to the code if unknown. */
export const cityOf = (code) => AIRPORT_INFO[code]?.city || EXTRA_CITIES[code] || code;
/** "Toronto (YYZ · Pearson)" */
export const airportLabel = (code) => {
  const i = AIRPORT_INFO[code];
  return i ? `${i.city} (${code}${i.airport && i.airport !== i.city ? ` · ${i.airport}` : ''})` : EXTRA_CITIES[code] ? `${EXTRA_CITIES[code]} (${code})` : code;
};

const AIRLINES = { AC: 'Air Canada', WS: 'WestJet', F8: 'Flair Airlines', PD: 'Porter Airlines', TS: 'Air Transat', WG: 'Sunwing', '4N': 'Air North', AA: 'American Airlines',
  DL: 'Delta', UA: 'United', B6: 'JetBlue', NK: 'Spirit', F9: 'Frontier', WN: 'Southwest', AS: 'Alaska Airlines', G4: 'Allegiant', SY: 'Sun Country', BA: 'British Airways',
  VS: 'Virgin Atlantic', AF: 'Air France', KL: 'KLM', LH: 'Lufthansa', LX: 'Swiss', OS: 'Austrian', SN: 'Brussels Airlines', IB: 'Iberia', UX: 'Air Europa', VY: 'Vueling',
  TP: 'TAP Air Portugal', EI: 'Aer Lingus', FI: 'Icelandair', AZ: 'ITA Airways', TK: 'Turkish Airlines', EK: 'Emirates', QR: 'Qatar Airways', EY: 'Etihad', AM: 'Aeroméxico',
  Y4: 'Volaris', VB: 'Viva Aerobus', CM: 'Copa Airlines', LA: 'LATAM', AV: 'Avianca', NH: 'ANA', JL: 'Japan Airlines', CX: 'Cathay Pacific', SQ: 'Singapore Airlines',
  QF: 'Qantas', NZ: 'Air New Zealand', KE: 'Korean Air', OZ: 'Asiana', AI: 'Air India', U2: 'easyJet', FR: 'Ryanair', W6: 'Wizz Air', DY: 'Norwegian', SK: 'SAS',
  AY: 'Finnair', LO: 'LOT', A3: 'Aegean', HA: 'Hawaiian Airlines', BW: 'Caribbean Airlines', '2D': 'Dynamic' };
export const airlineName = (code) => AIRLINES[code] || code || '';
