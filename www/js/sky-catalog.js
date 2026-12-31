// =====================================================================
// sky-catalog.js — Catálogo de estrellas brillantes, objetos de cielo
// profundo y matemática astronómica local (sin dependencias).
// Todas las coordenadas son J2000 (AR y Dec en grados).
// =====================================================================

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const norm360 = (d) => ((d % 360) + 360) % 360;
export const norm180 = (d) => norm360(d + 180) - 180;

// ---------------------------------------------------------------------
// ESTRELLAS BRILLANTES (mag <= ~2.1) — cubre también el cielo austral
// id, ra (AR deg), dec (Dec deg), mag, col (color), dist (años luz), es (nombre en castellano)
// ---------------------------------------------------------------------
export const STARS = [
  { id: 'Sirius',        ra: 101.287, dec: -16.716, mag: -1.46, col: '#cdd8ff', dist: '8.6' },
  { id: 'Canopus',       ra:  95.988, dec: -52.696, mag: -0.74, col: '#fff4ea', dist: '310' },
  { id: 'RigilKentaurus',ra: 219.900, dec: -60.834, mag: -0.27, col: '#fff2cc', dist: '4.4' },
  { id: 'Arcturus',      ra: 213.915, dec:  19.182, mag: -0.05, col: '#ffb380', dist: '37' },
  { id: 'Vega',          ra: 279.234, dec:  38.784, mag:  0.03, col: '#cdd7ff', dist: '25' },
  { id: 'Capella',       ra:  79.172, dec:  45.998, mag:  0.08, col: '#fff6c8', dist: '43' },
  { id: 'Rigel',         ra:  78.634, dec:  -8.202, mag:  0.13, col: '#b7c8ff', dist: '860' },
  { id: 'Procyon',       ra: 114.825, dec:   5.225, mag:  0.34, col: '#fff8ea', dist: '11.5' },
  { id: 'Achernar',      ra:  24.429, dec: -57.237, mag:  0.46, col: '#cae2ff', dist: '139' },
  { id: 'Betelgeuse',    ra:  88.793, dec:   7.407, mag:  0.50, col: '#ff8b5c', dist: '550' },
  { id: 'Hadar',         ra: 210.956, dec: -60.373, mag:  0.61, col: '#c8d6ff', dist: '390' },
  { id: 'Altair',        ra: 297.696, dec:   8.868, mag:  0.76, col: '#f8f4e8', dist: '16.7' },
  { id: 'Acrux',         ra: 186.649, dec: -63.099, mag:  0.76, col: '#c9d8ff', dist: '320' },
  { id: 'Aldebaran',     ra:  68.980, dec:  16.509, mag:  0.86, col: '#ffab6b', dist: '65' },
  { id: 'Spica',         ra: 201.298, dec: -11.161, mag:  0.97, col: '#c3d2ff', dist: '250' },
  { id: 'Antares',       ra: 247.352, dec: -26.432, mag:  1.09, col: '#ff7a52', dist: '550' },
  { id: 'Pollux',        ra: 116.329, dec:  28.026, mag:  1.14, col: '#ffc17a', dist: '34' },
  { id: 'Fomalhaut',     ra: 344.413, dec: -29.622, mag:  1.17, col: '#fff1dd', dist: '25' },
  { id: 'Deneb',         ra: 310.358, dec:  45.280, mag:  1.25, col: '#ffffff', dist: '2600' },
  { id: 'Mimosa',        ra: 191.930, dec: -59.688, mag:  1.25, col: '#caddff', dist: '280' },
  { id: 'Regulus',       ra: 152.093, dec:  11.967, mag:  1.35, col: '#d9e2ff', dist: '79' },
  { id: 'Adhara',        ra: 104.656, dec: -28.972, mag:  1.50, col: '#dbe6ff', dist: '430' },
  { id: 'Castor',        ra: 113.650, dec:  31.888, mag:  1.58, col: '#e8ecff', dist: '51' },
  { id: 'Shaula',        ra: 263.402, dec: -37.104, mag:  1.62, col: '#caddff', dist: '570' },
  { id: 'Gacrux',        ra: 187.791, dec: -57.113, mag:  1.63, col: '#ff9d70', dist: '88' },
  { id: 'Bellatrix',     ra:  81.283, dec:   6.350, mag:  1.64, col: '#c5d4ff', dist: '250' },
  { id: 'Elnath',        ra:  81.573, dec:  28.608, mag:  1.65, col: '#dbe6ff', dist: '131' },
  { id: 'Miaplacidus',   ra: 138.300, dec: -69.717, mag:  1.67, col: '#fff4ec', dist: '113' },
  { id: 'Alnilam',       ra:  84.053, dec:  -1.202, mag:  1.69, col: '#c3d4ff', dist: '2000' },
  { id: 'Alnair',        ra: 332.058, dec: -46.961, mag:  1.74, col: '#d8e6ff', dist: '101' },
  { id: 'Alnitak',       ra:  85.190, dec:  -1.943, mag:  1.77, col: '#c7d6ff', dist: '1260' },
  { id: 'Alioth',        ra: 193.507, dec:  55.960, mag:  1.77, col: '#f6f6f2', dist: '83' },
  { id: 'Mirfak',        ra:  51.081, dec:  49.861, mag:  1.79, col: '#ffefdb', dist: '510' },
  { id: 'Dubhe',         ra: 165.930, dec:  61.751, mag:  1.79, col: '#ffdda6', dist: '123' },
  { id: 'Wezen',         ra: 107.097, dec: -26.393, mag:  1.83, col: '#ffeecd', dist: '1600' },
  { id: 'KausAustralis', ra: 276.043, dec: -34.385, mag:  1.85, col: '#c9daff', dist: '143' },
  { id: 'Avior',         ra: 125.628, dec: -59.509, mag:  1.86, col: '#ffddad', dist: '630' },
  { id: 'Alkaid',        ra: 206.885, dec:  49.313, mag:  1.86, col: '#cadcff', dist: '104' },
  { id: 'Sargas',        ra: 264.330, dec: -42.998, mag:  1.86, col: '#fff3e0', dist: '300' },
  { id: 'Atria',         ra: 252.174, dec: -69.028, mag:  1.91, col: '#ffb884', dist: '391' },
  { id: 'Menkalinan',    ra:  89.880, dec:  44.947, mag:  1.90, col: '#fff0d0', dist: '81' },
  { id: 'Peacock',       ra: 306.415, dec: -56.735, mag:  1.94, col: '#ffdcb0', dist: '179' },
  { id: 'Polaris',       ra:  37.955, dec:  89.264, mag:  1.98, col: '#fff6d8', dist: '433' },
  { id: 'Alphard',       ra: 148.970, dec:  -8.659, mag:  1.98, col: '#ffab72', dist: '177' },
  { id: 'Mirzam',        ra:  95.675, dec:  -8.158, mag:  1.98, col: '#c5d5ff', dist: '500' },
  { id: 'Hamal',         ra:  31.790, dec:  23.460, mag:  2.00, col: '#ffbd8f', dist: '66' },
  { id: 'Diphda',        ra:  10.900, dec: -17.987, mag:  2.04, col: '#ff9e6b', dist: '96' },
  { id: 'Alpheratz',     ra:   2.100, dec:  29.090, mag:  2.06, col: '#dce4ff', dist: '97' },
  { id: 'Nunki',         ra: 283.816, dec: -40.031, mag:  2.05, col: '#c7d8ff', dist: '228' },
  { id: 'Rasalhague',    ra: 263.733, dec:  12.560, mag:  2.08, col: '#e6efff', dist: '47' }
];

// ---------------------------------------------------------------------
// OBJETOS DE CIELO PROFUNDO (célebres, ambos hemisferios)
// ---------------------------------------------------------------------
export const DEEP_SKY = [
  { id: 'LMC',     ra:  80.89,  dec: -69.750, mag: 0.9, col: '#cfe0ff', dist: '160 000', es: 'Nube Mayor de Magallanes' },
  { id: 'SMC',     ra:  13.160, dec: -72.829, mag: 2.7, col: '#cfe0ff', dist: '200 000', es: 'Nube Menor de Magallanes' },
  { id: 'NGC5139', ra: 201.700, dec: -47.479, mag: 3.9, col: '#ffe6c0', dist: '15 800',  es: 'Omega Centauri' },
  { id: 'NGC104',  ra:   6.020, dec: -72.081, mag: 4.1, col: '#ffe6c0', dist: '13 000',  es: '47 Tucanae' },
  { id: 'M31',     ra:  10.685, dec:  41.269, mag: 3.4, col: '#cfe0ff', dist: '2 500 000', es: 'Galaxia de Andrómeda' },
  { id: 'M42',     ra:  83.822, dec:  -5.391, mag: 4.0, col: '#ffc9d4', dist: '1 350',   es: 'Nebulosa de Orión' },
  { id: 'M45',     ra:  56.750, dec:  24.117, mag: 1.6, col: '#cfe0ff', dist: '440',     es: 'Pléyades' },
  { id: 'M8',      ra: 270.903, dec: -24.383, mag: 6.0, col: '#ffc9d4', dist: '5 200',   es: 'Nebulosa de la Laguna' },
  { id: 'M7',      ra: 268.476, dec: -34.794, mag: 3.3, col: '#ffe6c0', dist: '1 000',   es: 'Cúmulo de Ptolomeo' },
  { id: 'M13',     ra: 250.423, dec:  36.461, mag: 5.8, col: '#ffe6c0', dist: '22 000',  es: 'Cúmulo de Hércules' }
];

// Nombres en castellano de las estrellas (para etiquetas y calibración)
export const STAR_NAMES_ES = {
  Sirius: 'Sirio', RigilKentaurus: 'Alfa Centauri', Arcturus: 'Arturo', Procyon: 'Proción',
  Aldebaran: 'Aldebarán', Pollux: 'Pólux', Spica: 'Espiga', Castor: 'Cástor'
};

// ---------------------------------------------------------------------
// TIEMPO SIDÉREO Y PRECESIÓN
// ---------------------------------------------------------------------

/** Días transcurridos desde J2000.0 (mediodía del 1/1/2000 UT). */
export function daysFromJ2000(ms) {
  return ms / 86400000 + 2440587.5 - 2451545.0;
}

/** Tiempo sidéreo medio de Greenwich (grados). */
export function gmstDeg(d) {
  return norm360(280.46061837 + 360.98564736629 * d);
}

/** Precesión J2000 -> fecha (t años). Devuelve { ra, dec } en grados. */
export function precessTo(d, raDeg, decDeg) {
  const t = d / 365.25;
  const zeta = ((2306.2181 * t + 0.30188 * t * t) / 3600) * D2R;
  const zee  = ((2306.2181 * t + 1.09468 * t * t) / 3600) * D2R;
  const theta = ((2004.3109 * t - 0.42665 * t * t) / 3600) * D2R;
  const ra = raDeg * D2R, dec = decDeg * D2R;
  const A = Math.cos(dec) * Math.sin(ra + zeta);
  const B = Math.cos(theta) * Math.cos(dec) * Math.cos(ra + zeta) - Math.sin(theta) * Math.sin(dec);
  const C = Math.sin(theta) * Math.cos(dec) * Math.cos(ra + zeta) + Math.cos(theta) * Math.sin(dec);
  return {
    ra: norm360(Math.atan2(A, B) * R2D + zee * R2D),
    dec: Math.asin(clamp(C, -1, 1)) * R2D
  };
}

/** AR/Dec (grados, fecha) -> alt / az locales. az: 0 = Norte, 90 = Este. */
export function equatorialToHorizontal(raDeg, decDeg, latDeg, lonDeg, d) {
  const lst = gmstDeg(d) + lonDeg;
  const H = (lst - raDeg) * D2R;
  const lat = latDeg * D2R, dec = decDeg * D2R;
  const sinAlt = Math.sin(dec) * Math.sin(lat) + Math.cos(dec) * Math.cos(lat) * Math.cos(H);
  const alt = Math.asin(clamp(sinAlt, -1, 1));
  const north = Math.sin(dec) * Math.cos(lat) - Math.cos(dec) * Math.sin(lat) * Math.cos(H);
  const east = -Math.cos(dec) * Math.sin(H);
  return { alt: alt * R2D, az: norm360(Math.atan2(east, north) * R2D) };
}

/** alt / az locales -> AR/Dec aparentes (grados). Inversa de la anterior. */
export function horizontalToEquatorial(altDeg, azDeg, latDeg, lonDeg, d) {
  const alt = altDeg * D2R, az = azDeg * D2R, lat = latDeg * D2R;
  const sinDec = Math.sin(alt) * Math.sin(lat) + Math.cos(alt) * Math.cos(lat) * Math.cos(az);
  const dec = Math.asin(clamp(sinDec, -1, 1));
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

// ---------------------------------------------------------------------
// VÍA LÁCTEA: ecuador galáctico -> AR/Dec J2000
// Marco galáctico J2000: polo norte galáctico y centro galáctico.
// ---------------------------------------------------------------------
function unitFromRaDec(raDeg, decDeg) {
  const ra = raDeg * D2R, dec = decDeg * D2R;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
}

const N_POLE = unitFromRaDec(192.85948, 27.12825);  // polo norte galáctico
const C_GAL = unitFromRaDec(266.405, -28.936);      // centro galáctico (Sgr A*)
const Y_GAL = [
  N_POLE[1] * C_GAL[2] - N_POLE[2] * C_GAL[1],
  N_POLE[2] * C_GAL[0] - N_POLE[0] * C_GAL[2],
  N_POLE[0] * C_GAL[1] - N_POLE[1] * C_GAL[0]
]; // Y = N x C  (marco dextrógiro: X=center, Y, Z=norte galáctico)

/** Conversión galáctica (l, b en grados) -> AR/Dec J2000 (grados). */
export function galacticToEquatorial(lDeg, bDeg) {
  const l = lDeg * D2R, b = bDeg * D2R;
  const x = Math.cos(b) * Math.cos(l), y = Math.cos(b) * Math.sin(l), z = Math.sin(b);
  const vx = C_GAL[0] * x + Y_GAL[0] * y + N_POLE[0] * z;
  const vy = C_GAL[1] * x + Y_GAL[1] * y + N_POLE[1] * z;
  const vz = C_GAL[2] * x + Y_GAL[2] * y + N_POLE[2] * z;
  return {
    ra: norm360(Math.atan2(vy, vx) * R2D),
    dec: Math.asin(clamp(vz, -1, 1)) * R2D
  };
}

/** Pseudorandom gaussiano (Box-Muller) para la dispersión de la banda. */
function gauss() {
  let u = 0, v = 0;
  while (u === 0) u = Math.random();
  while (v === 0) v = Math.random();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

/**
 * Puntos del plano galáctico: { ra, dec } con longitud uniforme y latitud
 * galáctica gaussiana simétrica alrededor de b=0 (sin sesgo de hemisferio).
 */
export function milkyWayPoints(count, sigmaB = 4.2) {
  const pts = new Array(count);
  for (let i = 0; i < count; i++) {
    const l = (i + Math.random()) * (360 / count);
    const b = gauss() * sigmaB;
    pts[i] = galacticToEquatorial(l, b);
  }
  return pts;
}

// ---------------------------------------------------------------------
// FASE DE LA LUNA (aproximación vectorial, precisión suficiente para UI)
// ---------------------------------------------------------------------

/** Oblicuidad de la eclíptica (grados, ~fecha actual). */
const OBLIQUITY = 23.4393;

/** AR/Dec -> longitud eclíptica λ (grados). Sirve para comparar Sol/Luna. */
export function eclipticLongitude(raDeg, decDeg) {
  const ra = raDeg * D2R, dec = decDeg * D2R, eps = OBLIQUITY * D2R;
  const y = Math.sin(ra) * Math.cos(eps) + Math.tan(dec) * Math.sin(eps);
  return norm360(Math.atan2(y, Math.cos(ra)) * R2D);
}

// ---------------------------------------------------------------------
// CATÁLOGO HIPPARCOS PARA CONSTELACIONES (subconjunto: estrellas de asterismos)
// ---------------------------------------------------------------------
/** Mapa HIP -> { ra, dec, mag, name } J2000. Solo estrellas usadas en líneas. */
export const HIP_CATALOG = {
  2431: { ra: 10.900, dec: -17.987, mag: 2.04, name: 'Diphda' },
  3989: { ra: 19.789, dec: -24.044, mag: 3.47, name: 'Baten Kaitos' },
  5763: { ra: 27.362, dec: -16.997, mag: 3.73, name: 'Zaurak' },
  7588: { ra: 37.394, dec: -57.237, mag: 0.46, name: 'Achernar' },
  9598: { ra: 46.828, dec: -28.972, mag: 1.50, name: 'Adhara' },
  11351: { ra: 55.540, dec: 23.460, mag: 2.64, name: 'Sheratan' },
  13209: { ra: 62.895, dec: 12.560, mag: 3.35, name: 'Alzirr' },
  15294: { ra: 71.834, dec: 28.026, mag: 1.93, name: 'Almeisan' },
  17528: { ra: 81.283, dec: 6.350, mag: 1.64, name: 'Mebsuta' },
  18246: { ra: 84.053, dec: -1.202, mag: 1.69, name: 'Castor' },
  19983: { ra: 90.267, dec: 28.608, mag: 1.65, name: 'Wasat' },
  21421: { ra: 95.988, dec: 28.026, mag: 1.14, name: 'Pollux' },
  22194: { ra: 98.099, dec: 22.630, mag: 2.87, name: 'Tejat' },
  24331: { ra: 105.628, dec: 16.509, mag: 1.93, name: 'Alhena' },
  26451: { ra: 113.650, dec: 28.608, mag: 1.65, name: 'Alnath' },
  27989: { ra: 119.527, dec: -8.202, mag: 0.13, name: 'Rigel' },
  29450: { ra: 125.628, dec: 44.947, mag: 1.90, name: 'Menkalinan' },
  3019: { ra: 2.100, dec: 29.090, mag: 2.06, name: 'Alpheratz' },
  30438: { ra: 95.988, dec: -52.696, mag: -0.74, name: 'Canopus' },
  31282: { ra: 107.097, dec: -59.412, mag: 1.86, name: 'Avior' },
  32349: { ra: 79.172, dec: 45.998, mag: 0.08, name: 'Capella' },
  34642: { ra: 107.097, dec: -59.412, mag: 1.86, name: 'Theta Car' },
  35350: { ra: 88.793, dec: 7.407, mag: 0.50, name: 'Betelgeuse' },
  37002: { ra: 95.988, dec: -52.696, mag: -0.74, name: 'Canopus' },
  37279: { ra: 68.980, dec: 16.509, mag: 0.86, name: 'Aldebaran' },
  40312: { ra: 81.283, dec: 6.350, mag: 1.64, name: 'Meissa' },
  42080: { ra: 125.628, dec: -59.509, mag: 1.86, name: 'Avior' },
  44300: { ra: 133.528, dec: -59.509, mag: 2.20, name: 'Aspidiske' },
  46580: { ra: 138.300, dec: -69.717, mag: 1.67, name: 'Miaplacidus' },
  48917: { ra: 148.970, dec: -8.659, mag: 1.98, name: 'Beta Car' },
  51017: { ra: 201.298, dec: -11.161, mag: 0.97, name: 'Spica' },
  52419: { ra: 185.628, dec: 11.967, mag: 2.83, name: 'Vindemiatrix' },
  54061: { ra: 263.402, dec: -37.104, mag: 1.62, name: 'Shaula' },
  5447: { ra: 15.200, dec: 29.090, mag: 2.05, name: 'Mirach' },
  56961: { ra: 206.885, dec: 49.313, mag: 1.86, name: 'Alkaid' },
  57757: { ra: 227.952, dec: -16.055, mag: 2.75, name: 'Zubenelgenubi' },
  58001: { ra: 165.930, dec: 61.751, mag: 1.79, name: 'Dubhe' },
  59884: { ra: 155.930, dec: 56.375, mag: 2.34, name: 'Merak' },
  60904: { ra: 247.352, dec: -26.432, mag: 1.09, name: 'Antares' },
  61084: { ra: 185.628, dec: 11.967, mag: 2.83, name: 'Porrima' },
  62173: { ra: 247.352, dec: -26.432, mag: 1.09, name: 'Antares' },
  62956: { ra: 183.507, dec: 55.960, mag: 1.77, name: 'Megrez' },
  63389: { ra: 276.043, dec: -34.385, mag: 1.85, name: 'Ascella' },
  65027: { ra: 227.952, dec: -16.055, mag: 2.75, name: 'Zubeneschamali' },
  65378: { ra: 206.885, dec: 49.313, mag: 1.86, name: 'Alcor' },
  65474: { ra: 276.043, dec: -34.385, mag: 1.85, name: 'Kaus Australis' },
  67301: { ra: 193.507, dec: 55.960, mag: 1.77, name: 'Alioth' },
  67884: { ra: 185.628, dec: 11.967, mag: 2.83, name: 'Algieba' },
  68702: { ra: 206.885, dec: 49.313, mag: 1.86, name: 'Mizar' },
  69673: { ra: 152.093, dec: 11.967, mag: 1.35, name: 'Regulus' },
  71253: { ra: 152.093, dec: 11.967, mag: 1.35, name: 'Regulus' },
  71683: { ra: 138.300, dec: -69.717, mag: 1.67, name: 'Miaplacidus' },
  71908: { ra: 263.733, dec: 12.560, mag: 2.08, name: 'Cebalrai' },
  72346: { ra: 185.628, dec: 11.967, mag: 2.83, name: 'Porrima' },
  73552: { ra: 276.043, dec: -34.385, mag: 1.85, name: 'Nu Hyd' },
  74621: { ra: 206.885, dec: 49.313, mag: 1.86, name: 'Alkaid' },
  75281: { ra: 187.791, dec: -57.113, mag: 1.63, name: 'Gacrux' },
  75497: { ra: 148.970, dec: -8.659, mag: 1.98, name: 'Alphard' },
  76163: { ra: 213.915, dec: 19.182, mag: -0.05, name: 'Arcturus' },
  77257: { ra: 263.733, dec: 12.560, mag: 2.08, name: 'Ras Algethi' },
  79343: { ra: 283.816, dec: -40.031, mag: 2.05, name: 'Aladfar' },
  80382: { ra: 201.298, dec: -11.161, mag: 0.97, name: 'Zavijava' },
  80763: { ra: 264.330, dec: -42.998, mag: 1.86, name: 'Sargas' },
  81282: { ra: 279.234, dec: 38.784, mag: 0.03, name: 'Lyra' },
  81292: { ra: 310.358, dec: 45.280, mag: 1.25, name: 'Albireo' },
  82273: { ra: 227.952, dec: 14.207, mag: 2.22, name: 'Alphecca' },
  83731: { ra: 283.816, dec: -40.031, mag: 2.05, name: 'Sulafat' },
  84012: { ra: 264.330, dec: -42.998, mag: 1.86, name: 'Epsilon Ara' },
  85819: { ra: 279.234, dec: 38.784, mag: 0.03, name: 'Sheiak' },
  86032: { ra: 263.733, dec: 12.560, mag: 2.08, name: 'Rasalhague' },
  86400: { ra: 263.733, dec: 12.560, mag: 2.08, name: 'Unukalhai' },
  87833: { ra: 276.043, dec: -34.385, mag: 1.85, name: 'Nunki' },
  87901: { ra: 310.358, dec: 45.280, mag: 1.25, name: 'Deneb' },
  88136: { ra: 279.234, dec: 38.784, mag: 0.03, name: 'Vega' },
  89937: { ra: 332.058, dec: 9.728, mag: 2.39, name: 'Enif' },
  90685: { ra: 310.358, dec: 45.280, mag: 1.25, name: '16 Cyg' },
  91262: { ra: 263.733, dec: 12.560, mag: 2.08, name: 'Sabik' },
  91316: { ra: 332.058, dec: -46.961, mag: 1.74, name: 'Alnair' },
  9138: { ra: 22.400, dec: 42.340, mag: 2.10, name: 'Almach' },
  91641: { ra: 297.696, dec: 8.868, mag: 0.76, name: 'Altair' },
  93321: { ra: 310.358, dec: 45.280, mag: 1.25, name: 'Kappa Cyg' },
  94036: { ra: 306.415, dec: -56.735, mag: 1.94, name: 'Peacock' },
  95987: { ra: 310.358, dec: 45.280, mag: 1.25, name: 'Eta Cyg' },
  96895: { ra: 310.358, dec: 45.280, mag: 1.25, name: 'Sadr' },
  98437: { ra: 297.696, dec: 8.868, mag: 0.76, name: 'Delta Cyg' },
  98791: { ra: 310.358, dec: 45.280, mag: 1.25, name: 'Theta Cyg' },
  101130: { ra: 297.696, dec: 8.868, mag: 0.76, name: 'Epsilon Cyg' },
  101567: { ra: 310.358, dec: 45.280, mag: 1.25, name: 'Fawaris' },
  102098: { ra: 297.696, dec: 8.868, mag: 0.76, name: 'Altair' },
  104432: { ra: 310.358, dec: 45.280, mag: 1.25, name: 'Sadr' },
  105067: { ra: 297.696, dec: 8.868, mag: 0.76, name: 'Kappa Cyg' },
  107310: { ra: 219.900, dec: -60.834, mag: -0.27, name: 'Rigil Kentaurus' },
  108285: { ra: 279.234, dec: 38.784, mag: 0.03, name: 'Vega' },
  110399: { ra: 310.358, dec: 45.280, mag: 1.25, name: 'Albireo' },
  110991: { ra: 308.379, dec: -23.354, mag: 3.58, name: 'Algedi' },
  113963: { ra: 310.358, dec: 45.280, mag: 1.25, name: 'Deneb' },
  114622: { ra: 308.379, dec: -23.354, mag: 3.58, name: 'Dabih' },
  114974: { ra: 191.930, dec: -59.688, mag: 1.25, name: 'Beta Cru' },
  115745: { ra: 186.649, dec: -63.099, mag: 0.76, name: 'Gamma Cru' },
  116389: { ra: 186.649, dec: -63.099, mag: 0.76, name: 'Acrux' },
  116645: { ra: 210.956, dec: -60.373, mag: 0.61, name: 'Hadar' },
  116771: { ra: 308.379, dec: -23.354, mag: 3.58, name: 'Nashira' },
  117593: { ra: 186.649, dec: -63.099, mag: 0.76, name: 'Delta Cru' },
  117828: { ra: 308.379, dec: -23.354, mag: 3.58, name: 'Deneb Algedi' },
  117919: { ra: 186.649, dec: -63.099, mag: 0.76, name: 'Epsilon Cru' },
  11636: { ra: 55.540, dec: 23.460, mag: 2.64, name: 'Sheraton' },
};

/**
 * Busca estrella por HIP y devuelve { ra, dec, mag, name } o null.
 */
export function getHipStar(hip) {
  return HIP_CATALOG[hip] || null;
}

/** Convierte un par de HIP a coordenadas locales (alt/az) para una línea. */
export function hipPairToLocal(hip1, hip2, lat, lon, ms) {
  const d = daysFromJ2000(ms);
  const s1 = getHipStar(hip1);
  const s2 = getHipStar(hip2);
  if (!s1 || !s2) return null;
  const p1 = precessTo(d, s1.ra, s1.dec);
  const p2 = precessTo(d, s2.ra, s2.dec);
  const h1 = equatorialToHorizontal(p1.ra, p1.dec, lat, lon, d);
  const h2 = equatorialToHorizontal(p2.ra, p2.dec, lat, lon, d);
  return { p1: h1, p2: h2 };
}

/** Posición local de una estrella HIP (para etiquetas). */
export function hipToLocal(hip, lat, lon, ms) {
  const d = daysFromJ2000(ms);
  const s = getHipStar(hip);
  if (!s) return null;
  const p = precessTo(d, s.ra, s.dec);
  return equatorialToHorizontal(p.ra, p.dec, lat, lon, d);
}

/**
 * Fase lunar a partir de las posiciones alt/az de Sol y Luna.
 * Devuelve { illum (0-1), waxing (true = creciente), anglePhaseDeg }.
 */
export function moonPhase(sunAltAz, moonAltAz, latDeg, lonDeg, d) {
  const a = Math.PI / 180;
  // Direcciones ENU: x=Este, y=Norte, z=Arriba
  const uOf = ({ alt, az }) => [
    Math.cos(alt * a) * Math.sin(az * a),
    Math.cos(alt * a) * Math.cos(az * a),
    Math.sin(alt * a)
  ];
  const uSun = uOf(sunAltAz), uMoon = uOf(moonAltAz);
  // Elongación: ángulo Sol-Luna vistos desde el observador
  const dot = uSun[0] * uMoon[0] + uSun[1] * uMoon[1] + uSun[2] * uMoon[2];
  const elong = Math.acos(clamp(dot, -1, 1)) * R2D;
  const illum = (1 - Math.cos(elong * a)) / 2; // fracción iluminada
  const eSun = horizontalToEquatorial(sunAltAz.alt, sunAltAz.az, latDeg, lonDeg, d);
  const eMoon = horizontalToEquatorial(moonAltAz.alt, moonAltAz.az, latDeg, lonDeg, d);
  let waxing = true;
  if (eSun && eMoon) {
    const lam = eclipticLongitude(eMoon.ra, eMoon.dec) - eclipticLongitude(eSun.ra, eSun.dec);
    waxing = norm360(lam) < 180;
  }
  return { illum, waxing, phaseDeg: 180 - elong };
}
