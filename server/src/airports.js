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
  { city: 'New York', country: 'US', lat: 40.7128, lon: -74.006 }, { city: 'Las Vegas', country: 'US', lat: 36.1699, lon: -115.1398 },
  { city: 'Orlando', country: 'US', lat: 28.5383, lon: -81.3792 }, { city: 'Miami', country: 'US', lat: 25.7617, lon: -80.1918 },
  { city: 'Cancun', country: 'MX', lat: 21.1619, lon: -86.8515 }, { city: 'Punta Cana', country: 'DO', lat: 18.5601, lon: -68.3725 },
  { city: 'Montreal', country: 'CA', lat: 45.5019, lon: -73.5674 }, { city: 'Vancouver', country: 'CA', lat: 49.2827, lon: -123.1207 },
  { city: 'Toronto', country: 'CA', lat: 43.6532, lon: -79.3832 }, { city: 'London', country: 'GB', lat: 51.5072, lon: -0.1276 },
  { city: 'Paris', country: 'FR', lat: 48.8566, lon: 2.3522 }, { city: 'Lisbon', country: 'PT', lat: 38.7223, lon: -9.1393 },
];
