// =====================================================================
// actualizar-nebula.js — Obtiene datos desde AstronomyAPI v2 y los
// publica en nebula-astro.json (lo consume la app desde GitHub Raw).
//
// Qué consulta:
//   - /bodies/positions: Sol, Luna y planetas (RA/Dec, magnitud, distancia).
//   - /search: estrellas brillantes y objetos de cielo profundo (RA/Dec
//     reales del catálogo de la API). Solo se consultan los objetos que
//     todavía no están guardados en el JSON, así que en régimen normal
//     esta parte no gasta cuota.
//
// Límites del plan free que respetamos:
//   - 1.000 requests/día y 60/min.
//   - El workflow corre cada 10 min -> 144 requests/día de cuerpos.
//   - Las búsquedas de objetos faltantes se espacian 1,5 s (máx. 40/min)
//     y solo ocurren una vez por objeto; luego se reutiliza el JSON.
//   - No se usan imágenes ni star journeys.
// =====================================================================
const fs = require('fs');
const https = require('https');

const APP_ID = process.env.NEBULA_APP_ID || '';
const APP_SECRET = process.env.NEBULA_APP_SECRET || '';
const API_BASE = 'https://api.astronomyapi.com/api/v2';
const POSITIONS_URL = `${API_BASE}/bodies/positions`;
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

function pad2(n) { return String(n).padStart(2, '0'); }
function sleep(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }
function norm360(d) { return ((d % 360) + 360) % 360; }
function num(v) {
  if (v == null) return NaN;
  if (typeof v === 'number') return v;
  if (typeof v === 'string') return parseFloat(v);
  if (typeof v === 'object') {
    if ('degrees' in v) return parseFloat(v.degrees);
    if ('hours' in v) return parseFloat(v.hours);
    if ('value' in v) return parseFloat(v.value);
  }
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

function extractEntries(json) {
  const d = json && json.data;
  if (Array.isArray(d)) {
    return d.map((it) => ({
      name: (it.body && it.body.name) || it.name,
      sample: Array.isArray(it.samples) ? it.samples[0] : null
    }));
  }
  if (d && d.table && Array.isArray(d.table.rows)) {
    return d.table.rows.map((r) => ({
      name: r.entry && r.entry.name,
      sample: Array.isArray(r.cells) ? r.cells[0] : null
    }));
  }
  if (d && Array.isArray(d.rows)) {
    return d.rows.map((r) => ({
      name: (r.body && r.body.name) || (r.entry && r.entry.name) || r.name,
      sample: Array.isArray(r.positions) ? r.positions[0] : null
    }));
  }
  return [];
}

// --- MATEMÁTICA DE RESERVA (solo si la API no trae equatorial) ---

/** Días desde J2000.0 */
function daysFromJ2000(ms) {
  return ms / 86400000 + 2440587.5 - 2451545.0;
}

/** Tiempo sidéreo medio de Greenwich (grados) */
function gmstDeg(d) {
  return norm360(280.46061837 + 360.98564736629 * d);
}

/** Convierte Alt/Az (desde Greenwich) a RA/Dec usando la hora exacta */
function horizontalToEquatorial(altDeg, azDeg, latDeg, lonDeg, d) {
  const D2R = Math.PI / 180, R2D = 180 / Math.PI;
  const alt = altDeg * D2R, az = azDeg * D2R, lat = latDeg * D2R;
  const sinDec = Math.sin(alt) * Math.sin(lat) + Math.cos(alt) * Math.cos(lat) * Math.cos(az);
  const dec = Math.asin(Math.max(-1, Math.min(1, sinDec)));
  const cosDec = Math.cos(dec);
  if (Math.abs(Math.cos(lat)) < 1e-8 || cosDec < 1e-8) return null;
  const sinH = (-Math.sin(az) * Math.cos(alt)) / cosDec;
  const cosH = (Math.sin(alt) - Math.sin(lat) * sinDec) / (Math.cos(lat) * cosDec);
  const ha = Math.atan2(sinH, cosH) * R2D;
  return {
    dec: dec * R2D,
    ra: norm360(gmstDeg(d) + lonDeg - ha)
  };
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
    source: 'AstronomyAPI v2',
    referenceLocation: { latitude: 0, longitude: 0 },
    bodies: {}
  };

  const d = daysFromJ2000(now.getTime());

  for (const entry of entries) {
    if (!entry.sample) continue;
    const name = entry.name;
    if (!BODIES.includes(name)) continue;

    const sample = entry.sample;
    const pos = sample.position || sample;
    const horizontal = pos.horizontal || pos.horizonal;
    const equatorial = pos.equatorial;

    // 1) RA/Dec directos de la API (más precisos que convertir horizontal)
    let ra = NaN, dec = NaN;
    if (equatorial) {
      const raHours = num(equatorial.rightAscension);
      const decDeg = num(equatorial.declination);
      if (Number.isFinite(raHours) && Number.isFinite(decDeg)) {
        ra = norm360(raHours * 15);
        dec = decDeg;
      }
    }

    // 2) Respaldo: convertir el horizontal de Greenwich
    let alt = NaN, az = NaN;
    if (horizontal) {
      alt = num(horizontal.altitude);
      az = num(horizontal.azimuth);
    }
    if (!Number.isFinite(ra) && Number.isFinite(alt) && Number.isFinite(az)) {
      const eq = horizontalToEquatorial(alt, az, 0, 0, d);
      if (eq) { ra = eq.ra; dec = eq.dec; }
    }
    if (!Number.isFinite(ra) || !Number.isFinite(dec)) continue;

    const bodyData = {
      name,
      equatorial: { ra, dec },
      epoch: 'of-date'
    };

    if (Number.isFinite(alt) && Number.isFinite(az)) {
      bodyData.horizontalGreenwich = { alt, az };
    }

    // Magnitud aparente real (extraInfo.magnitude)
    const mag = num(sample.extraInfo && sample.extraInfo.magnitude);
    if (Number.isFinite(mag)) bodyData.magnitude = mag;

    // Distancia a la Tierra (distance.fromEarth.au)
    const fromEarth = sample.distance && sample.distance.fromEarth;
    const distAU = num(
      (fromEarth && (fromEarth.au || fromEarth.astronomical)) ||
      (sample.distance && sample.distance.astronomical) ||
      (sample.positions && sample.positions.distance && sample.positions.distance.astronomical)
    );
    if (Number.isFinite(distAU)) bodyData.distanceAU = distAU;

    result.bodies[name] = bodyData;
  }

  return result;
}

async function fetchEphemeris() {
  const now = new Date();
  const date = `${now.getUTCFullYear()}-${pad2(now.getUTCMonth() + 1)}-${pad2(now.getUTCDate())}`;
  const time = `${pad2(now.getUTCHours())}:${pad2(now.getUTCMinutes())}:${pad2(now.getUTCSeconds())}`;

  const params = new URLSearchParams({
    latitude: '0',
    longitude: '0',
    elevation: '0',
    from_date: date,
    to_date: date,
    time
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

/** Convierte un resultado de /search al objeto compacto del JSON. */
function parseSearchResult(json, term, kind, fallbackId) {
  if (!json || !Array.isArray(json.data)) return null;
  const item = pickExact(json.data, term);
  if (!item) return null;
  const eq = item.position && item.position.equatorial;
  if (!eq) return null;
  const raHours = num(eq.rightAscension);
  const decDeg = num(eq.declination);
  if (!Number.isFinite(raHours) || !Number.isFinite(decDeg)) return null;

  const constellation = item.position.constellation || null;
  return {
    id: fallbackId || item.name || term,
    name: item.name || term,
    type: kind,
    ra: norm360(raHours * 15),
    dec: decDeg,
    epoch: 'J2000',
    constellation: constellation ? {
      id: constellation.id || null,
      name: constellation.name || null
    } : null,
    // /search no devuelve magnitud, color ni distancia: quedan nulos
    // (la app muestra "—" y un color genérico, sin inventar datos).
    magnitude: null,
    color: null,
    distanceAU: null,
    source: 'AstronomyAPI /search'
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
        match_type: 'fuzzy',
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
    source: 'AstronomyAPI v2 /search',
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
  STAR_TERMS,
  DSO_TERMS,
  get
};
