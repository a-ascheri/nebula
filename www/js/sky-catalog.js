// =====================================================================
// sky-catalog.js — Matemática astronómica local (sin dependencias).
// No contiene catálogos hardcodeados: las posiciones, magnitudes y
// distancias vienen del JSON generado por el bot en GitHub Actions.
// =====================================================================

const D2R = Math.PI / 180;
const R2D = 180 / Math.PI;
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const norm360 = (d) => ((d % 360) + 360) % 360;
export const norm180 = (d) => norm360(d + 180) - 180;

// Nombres en castellano de las estrellas (solo etiquetas de UI)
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

/**
 * Precesión J2000 -> fecha. Devuelve { ra, dec } en grados.
 * Los coeficientes de Meeus están en segundos de arco por siglo juliano,
 * por eso se usa T = d / 36525 (siglos), no años.
 */
export function precessTo(d, raDeg, decDeg) {
  const t = d / 36525;
  const zeta = ((2306.2181 * t + 0.30188 * t * t + 0.017998 * t * t * t) / 3600) * D2R;
  const zee  = ((2306.2181 * t + 1.09468 * t * t + 0.018203 * t * t * t) / 3600) * D2R;
  const theta = ((2004.3109 * t - 0.42665 * t * t - 0.041833 * t * t * t) / 3600) * D2R;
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
