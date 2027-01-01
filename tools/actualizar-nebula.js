// =====================================================================
// actualizar-nebula.js — Obtiene datos desde AstronomyAPI v3 y los
// publica en nebula-astro.json (lo consume la app desde GitHub Raw).
//
// Qué consulta:
//   - /positions: Sol, Luna y planetas (RA/Dec J2000, magnitud, distancia).
//   - /search: estrellas brillantes y objetos de cielo profundo (RA/Dec
//     J2000 reales del catálogo de la API). Solo se consultan los objetos
//     que todavía no están guardados en el JSON, así que en régimen normal
//     esta parte no gasta cuota.
//   - La constelación de cada objeto se calcula localmente con las
//     fronteras oficiales de la IAU (Roman 1987), porque /search v3 ya no
//     la devuelve.
//
// Límites del plan free que respetamos:
//   - 1.000 requests/día y 60/min.
//   - El workflow corre cada 10 min -> 144 requests/día de cuerpos
//     (10 posiciones = 1 request; v3 cuenta 1 por cada 500 posiciones).
//   - Las búsquedas de objetos faltantes se espacian 1,5 s (máx. 40/min)
//     y solo ocurren una vez por objeto; luego se reutiliza el JSON.
//   - No se usan imágenes ni star journeys.
// =====================================================================
const fs = require('fs');
const https = require('https');
const { constelacionDe } = require('./constelaciones-iau.js');

const APP_ID = process.env.NEBULA_APP_ID || '';
const APP_SECRET = process.env.NEBULA_APP_SECRET || '';
const API_BASE = 'https://api.astronomyapi.com/api/v3';
const POSITIONS_URL = `${API_BASE}/positions`;
const SEARCH_URL = `${API_BASE}/search`;
const JSON_PATH = 'nebula-astro.json';

// Cuerpos del sistema solar que pedimos a la API
const BODIES = ['Sun', 'Moon', 'Mercury', 'Venus', 'Mars', 'Jupiter', 'Saturn', 'Uranus', 'Neptune', 'Pluto'];

// Nombres a buscar en /search (son términos de búsqueda, no coordenadas).
// Se cubren las constelaciones principales con varias estrellas cada una
// para poder dibujar líneas entre estrellas visibles de la misma constelación.
const STAR_TERMS = [
  // Orión
  'Betelgeuse', 'Rigel', 'Bellatrix', 'Mintaka', 'Alnilam', 'Alnitak',
  // Can Mayor / Can Menor
  'Sirius', 'Adhara', 'Wezen', 'Mirzam', 'Procyon', 'Gomeisa',
  // Carina / Centauro / Cruz del Sur
  'Canopus', 'Miaplacidus', 'Avior',
  'Rigil Kentaurus', 'Hadar', 'Menkent', 'Muhlifain',
  'Acrux', 'Mimosa', 'Gacrux', 'Imai',
  // Escorpio / Sagitario
  'Antares', 'Shaula', 'Sargas', 'Dschubba',
  'Kaus Australis', 'Kaus Media', 'Kaus Borealis', 'Nunki',
  // Osa Mayor / Osa Menor
  'Dubhe', 'Merak', 'Phecda', 'Megrez', 'Alioth', 'Mizar', 'Alkaid',
  'Polaris', 'Kochab',
  // Leo / Tauro / Virgo / Libra
  'Regulus', 'Denebola', 'Algieba', 'Zosma',
  'Aldebaran', 'Elnath', 'Alcyone', 'Atlas',
  'Spica', 'Porrima', 'Vindemiatrix',
  'Zubenelgenubi', 'Zubeneschamali',
  // Lira / Águila / Cisne
  'Vega', 'Sheliak', 'Sulafat',
  'Altair', 'Tarazed', 'Alshain',
  'Deneb', 'Sadr', 'Gienah', 'Albireo',
  // Casiopea / Andrómeda / Perseo / Auriga
  'Schedar', 'Caph', 'Ruchbah',
  'Alpheratz', 'Mirach', 'Almach',
  'Mirfak', 'Algol',
  'Capella', 'Menkalinan',
  // Géminis / Boyero / Ofiuco
  'Pollux', 'Castor', 'Alhena',
  'Arcturus', 'Izar',
  'Rasalhague', 'Sabik', 'Cebalrai',
  // Capricornio / Acuario / Eridano / Pegaso
  'Deneb Algedi', 'Algedi', 'Nashira',
  'Sadalmelik', 'Sadalsuud', 'Skat',
  'Achernar', 'Acamar', 'Cursa',
  'Markab', 'Scheat', 'Algenib', 'Enif',
  // Cetus / Aries / Grus / Pavo / Fénix
  'Diphda', 'Menkar', 'Mira',
  'Hamal', 'Sheratan',
  'Alnair', 'Tiaki', 'Peacock', 'Ankaa',
  // Vela / Puppis / Triángulo Austral / Corvus
  'Regor', 'Alsephina', 'Suhail',
  'Naos', 'Tureis', 'Atria',
  'Kraz', 'Minkar', 'Algorab',
  // Hidra / Cefeo / Dragón / Corona Boreal / Hércules / Delphinus / Piscis Austrinus
  'Alphard', 'Alderamin', 'Alfirk',
  'Eltanin', 'Rastaban',
  'Alphecca', 'Kornephoros', 'Rasalgethi',
  'Sualocin', 'Rotanev', 'Fomalhaut'
];

const DSO_TERMS = [
  { id: 'M42', term: 'Orion Nebula', label: 'Nebulosa de Orión' },
  { id: 'M31', term: 'Andromeda Galaxy', label: 'Galaxia de Andrómeda' },
  { id: 'M45', term: 'Pleiades', label: 'Pléyades' },
  { id: 'M13', term: 'Hercules Cluster', label: 'Cúmulo de Hércules' },
  { id: 'M8', term: 'Lagoon Nebula', label: 'Nebulosa de la Laguna' },
  { id: 'M7', term: 'Ptolemy Cluster', label: 'Cúmulo de Ptolomeo' },
  { id: 'NGC5139', term: 'Omega Centauri', label: 'Omega Centauri' },
  { id: 'NGC104', term: '47 Tucanae', label: '47 Tucanae' },
  { id: 'LMC', term: 'Large Magellanic Cloud', label: 'Nube Mayor de Magallanes' },
  { id: 'SMC', term: 'Small Magellanic Cloud', label: 'Nube Menor de Magallanes' },
  { id: 'M1', term: 'Crab Nebula', label: 'Nebulosa del Cangrejo' }
];

const SEARCH_DELAY_MS = 1500; // 40 req/min como máximo (límite: 60/min)

function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function norm360(d) { return ((d % 360) + 360) % 360; }
function num(v) {
  if (v == null) return NaN;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return parseFloat(v);
  return NaN;
}

function get(url, headers) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: Object.assign({ 'user-agent': 'Nebula-GitHub-Action/1.0' }, headers || {}) }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return resolve(get(res.headers.location, headers));
      }
      let data = '';
      res.on('data', c => { data += c; });
      res.on('end', () => resolve({ status: res.statusCode, text: data }));
    });
    req.on('error', reject);
    req.setTimeout(15000, () => req.destroy(new Error('timeout')));
  });
}

/** Entradas de /positions v3: data[].body + samples[]. */
function extractEntries(json) {
  const d = json && json.data;
  if (!Array.isArray(d)) return [];
  return d.map((it) => ({
    name: (it.body && it.body.name) || it.name,
    id: (it.body && it.body.id) || null,
    sample: Array.isArray(it.samples) ? it.samples[0] : null
  }));
}

function authHeaders() {
  const auth = Buffer.from(`${APP_ID}:${APP_SECRET}`).toString('base64');
  return { Authorization: `Basic ${auth}` };
}

async function fetchJson(url, what) {
  const res = await get(url, authHeaders());
  if (res.status === 429) throw new Error(`Rate limit (429) en ${what}`);
  if (res.status !== 200) {
    throw new Error(`${what} HTTP ${res.status}: ${res.text.slice(0, 200)}`);
  }
  return JSON.parse(res.text);
}

function parsePositions(json, now) {
  const entries = extractEntries(json);

  const result = {
    timestamp: now.toISOString(),
    source: 'AstronomyAPI v3',
    referenceLocation: { latitude: 0, longitude: 0 },
    bodies: {}
  };

  for (const entry of entries) {
    if (!entry.sample) continue;
    const name = entry.name;
    if (!BODIES.includes(name)) continue;

    const sample = entry.sample;
    // v3 entrega RA (horas) y Dec (grados) en números y en marco J2000.
    const raHours = num(sample.rightAscension);
    const dec = num(sample.declination);
    if (!Number.isFinite(raHours) || !Number.isFinite(dec)) continue;

    const bodyData = {
      name,
      equatorial: { ra: norm360(raHours * 15), dec },
      epoch: 'J2000'
    };

    // Respaldo de alt/az para Greenwich (la app prioriza equatorial)
    const alt = num(sample.altitude);
    const az = num(sample.azimuth);
    if (Number.isFinite(alt) && Number.isFinite(az)) {
      bodyData.horizontalGreenwich = { alt, az };
    }

    const mag = num(sample.magnitude);
    if (Number.isFinite(mag)) bodyData.magnitude = mag;

    const distAU = num(sample.distance && sample.distance.au);
    if (Number.isFinite(distAU)) bodyData.distanceAU = distAU;

    result.bodies[name] = bodyData;
  }

  return result;
}

async function fetchEphemeris() {
  const now = new Date();
  const iso = now.toISOString();

  // Sin `bodies` la API devuelve los 10 cuerpos pedidos en una sola request.
  const params = new URLSearchParams({
    latitude: '0',
    longitude: '0',
    from: iso,
    to: iso,
    timezone: 'UTC'
  });

  const json = await fetchJson(`${POSITIONS_URL}?${params.toString()}`, 'positions');
  return parsePositions(json, now);
}

function pickExact(list, term) {
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const wanted = norm(term);
  if (!wanted) return null;
  for (const item of list) {
    if (norm(item.name) === wanted) return item;
    const ids = Array.isArray(item.crossIdentification) ? item.crossIdentification : [];
    for (const c of ids) {
      if (norm(c.name) === wanted) return item;
    }
  }
  // Coincidencia parcial razonable (p. ej. "Rigil Kentaurus A" vs "Rigil Kentaurus")
  if (wanted.length >= 4) {
    for (const item of list) {
      const names = [item.name];
      const ids = Array.isArray(item.crossIdentification) ? item.crossIdentification : [];
      for (const c of ids) names.push(c.name);
      for (const n of names) {
        const nn = norm(n);
        if (nn.length >= 4 && (nn.startsWith(wanted) || wanted.startsWith(nn))) return item;
      }
    }
  }
  return null;
}

/** Convierte un resultado de /search v3 al objeto compacto del JSON. */
function parseSearchResult(json, term, kind, fallbackId) {
  if (!json || !Array.isArray(json.data)) return null;
  const item = pickExact(json.data, term);
  if (!item) return null;
  // v3 entrega rightAscension (horas) y declination (grados) en números, J2000.
  const raHours = num(item.rightAscension);
  const dec = num(item.declination);
  if (!Number.isFinite(raHours) || !Number.isFinite(dec)) return null;
  const raDeg = norm360(raHours * 15);

  // v3 ya no devuelve la constelación en /search: se calcula con la tabla IAU.
  const constellation = constelacionDe(raDeg, dec);

  const typeId = item.type && (item.type.id || item.type.name);
  const isStar = typeId
    ? String(typeId).toUpperCase() === 'STR'
    : kind === 'star';

  return {
    id: fallbackId || item.name || term,
    name: item.name || term,
    type: isStar ? 'star' : 'dso',
    ra: raDeg,
    dec,
    epoch: 'J2000',
    constellation,
    // /search no devuelve magnitud, color ni distancia: quedan nulos
    // (la app muestra "—" y un color genérico, sin inventar datos).
    magnitude: null,
    color: null,
    distanceAU: null,
    source: 'AstronomyAPI v3 /search'
  };
}

function readPreviousObjects() {
  try {
    const raw = fs.readFileSync(JSON_PATH, 'utf8');
    const prev = JSON.parse(raw);
    const data = (prev.objects && prev.objects.data) ||
      (prev.stars && prev.stars.data) || {};
    if (data && typeof data === 'object') return data;
  } catch (_) { /* primer arranque o JSON inválido */ }
  return {};
}

async function fetchObjects(previous) {
  const data = Object.assign({}, previous);
  let fetched = 0;
  let failed = 0;

  // Un objeto "missing" se reintenta como máximo una vez por día
  const RETRY_MS = 24 * 60 * 60 * 1000;
  const needsFetch = (entry) => {
    if (!entry) return true;
    if (!entry.missing) return false;
    const t = Date.parse(entry.attemptedAt || 0);
    return !Number.isFinite(t) || Date.now() - t > RETRY_MS;
  };

  const pending = [];
  for (const term of STAR_TERMS) {
    if (needsFetch(data[term])) pending.push({ id: term, term, kind: 'star' });
  }
  for (const dso of DSO_TERMS) {
    if (needsFetch(data[dso.id])) pending.push({ id: dso.id, term: dso.term, kind: 'dso' });
  }

  if (!pending.length) {
    return { data, fetched, failed, pending: 0 };
  }

  console.log(`Buscando ${pending.length} objetos (espaciado ${SEARCH_DELAY_MS} ms)…`);

  for (let i = 0; i < pending.length; i++) {
    const obj = pending[i];
    if (i > 0) await sleep(SEARCH_DELAY_MS);
    try {
      const params = new URLSearchParams({
        term: obj.term,
        matchType: 'fuzzy',
        limit: '5'
      });
      const json = await fetchJson(`${SEARCH_URL}?${params.toString()}`, `search ${obj.term}`);
      const parsed = parseSearchResult(json, obj.term, obj.kind, obj.id);
      if (parsed) {
        if (obj.kind === 'dso') {
          const local = DSO_TERMS.find((d) => d.id === obj.id);
          if (local && local.label) parsed.label = local.label;
        }
        parsed.term = obj.term;
        data[obj.id] = parsed;
        fetched++;
      } else {
        failed++;
        data[obj.id] = {
          id: obj.id, name: obj.term, type: obj.kind, term: obj.term,
          missing: true, attemptedAt: new Date().toISOString()
        };
        console.warn(`Sin coincidencia para ${obj.term}`);
      }
    } catch (e) {
      failed++;
      console.warn(`No se pudo buscar ${obj.term}: ${e.message}`);
      if (/429/.test(e.message)) {
        console.warn('Rate limit alcanzado: se corta la búsqueda y se conserva lo ya obtenido.');
        break;
      }
    }
  }

  return { data, fetched, failed, pending: pending.length };
}

async function main() {
  console.log('Iniciando actualización Nebula (' + new Date().toISOString() + ')…');

  if (!APP_ID || !APP_SECRET) {
    console.error('Faltan NEBULA_APP_ID / NEBULA_APP_SECRET en secrets. No se actualiza.');
    return;
  }

  let data;
  try {
    data = await fetchEphemeris();
  } catch (e) {
    console.error('Error obteniendo cuerpos:', e.message);
    return;
  }

  const count = Object.keys(data.bodies).length;
  if (!count) {
    console.error('La API no devolvió cuerpos válidos. Se conserva el JSON anterior.');
    return;
  }

  // Conservar y completar el catálogo de estrellas / objetos de cielo profundo
  const previous = readPreviousObjects();
  const objects = await fetchObjects(previous);
  data.objects = {
    timestamp: new Date().toISOString(),
    source: 'AstronomyAPI v3 /search',
    data: objects.data
  };

  fs.writeFileSync(JSON_PATH, JSON.stringify(data, null, 2));
  console.log(
    `nebula-astro.json actualizado: ${count} cuerpos, ` +
    `${Object.keys(objects.data).length} objetos ` +
    `(${objects.fetched} nuevos, ${objects.failed} fallidos)`
  );
}

if (require.main === module) {
  main()
    .catch((e) => console.error('Error inesperado:', e))
    .finally(() => process.exit(0));
}

module.exports = {
  extractEntries,
  parsePositions,
  parseSearchResult,
  pickExact,
  fetchEphemeris,
  fetchObjects,
  constelacionDe,
  STAR_TERMS,
  DSO_TERMS,
  get
};
