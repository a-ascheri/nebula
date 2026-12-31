// =====================================================================
// sgp4.js — SGP4 mínimo para propagar TLE de la ISS (≈2 KB minificado)
// Basado en la implementación de referencia (Vallado/Crawford) simplificada.
// Solo lo necesario para la ISS: orbita baja, sin perturbaciones profundas.
// =====================================================================

/** TLE -> elementos orbitales para SGP4. */
export function parseTle(line1, line2) {
  const sat = {
    epoch: parseEpoch(line1.substring(18, 32)),
    bstar: parseFloat(line1.substring(53, 63)),
    ndot: parseFloat(line1.substring(33, 43)) * 2 * Math.PI / 86400, // rad/min²
    nddot: 0,
    inclo: parseFloat(line2.substring(8, 16)) * Math.PI / 180,
    nodeo: parseFloat(line2.substring(17, 25)) * Math.PI / 180,
    ecco: parseFloat('0.' + line2.substring(26, 33)),
    argpo: parseFloat(line2.substring(34, 42)) * Math.PI / 180,
    mo: parseFloat(line2.substring(43, 51)) * Math.PI / 180,
    no: parseFloat(line2.substring(52, 63)) * 2 * Math.PI / 86400, // rad/min
    satnum: line1.substring(2, 7).trim(),
  };
  // Inicialización SGP4 simplificada
  initSgp4(sat);
  return sat;
}

function parseEpoch(str) {
  // YYDDD.FFFFFF -> Date
  const year = 2000 + parseInt(str.substring(0, 2), 10);
  const dayOfYear = parseFloat(str.substring(2));
  const base = new Date(Date.UTC(year, 0, 1));
  return new Date(base.getTime() + dayOfYear * 86400000);
}

/** Inicializa constantes SGP4. */
function initSgp4(sat) {
  const a1 = Math.pow(398600.4418 / (sat.no * sat.no), 1/3); // km
  const d1 = 1.5 * 1.08263e-3 * Math.pow(6378.137 / a1, 2) *
    (3 * Math.cos(sat.inclo) * Math.cos(sat.inclo) - 1) /
    Math.pow(1 - sat.ecco * sat.ecco, 1.5);
  const ao = a1 * (1 - d1);
  const po = ao * (1 - sat.ecco * sat.ecco);
  sat.no = sat.no / (1 + d1);
  sat.ao = ao;
  sat.po = po;
}

/** Propaga SGP4: minutes since epoch -> { position: [x,y,z] km, velocity: [x,y,z] km/s } en TEME. */
export function propagate(sat, minutes) {
  const M = sat.mo + sat.no * minutes;
  const E = solveKepler(M, sat.ecco);
  const nu = 2 * Math.atan(Math.sqrt((1 + sat.ecco) / (1 - sat.ecco)) * Math.tan(E / 2));
  const r = sat.ao * (1 - sat.ecco * Math.cos(E));
  const u = nu + sat.argpo;
  const sinu = Math.sin(u), cosu = Math.cos(u);
  const rc = r * (1 - 1.5 * 1.08263e-3 * Math.pow(6378.137 / r, 2) *
    (3 * Math.cos(sat.inclo) * Math.cos(sat.inclo) - 1));
  const x = rc * cosu;
  const y = rc * sinu;
  const z = 0;
  // Rotar por nodo e inclinación
  const cosNode = Math.cos(sat.nodeo), sinNode = Math.sin(sat.nodeo);
  const cosInc = Math.cos(sat.inclo), sinInc = Math.sin(sat.inclo);
  const xt = x * cosNode - y * sinNode * cosInc;
  const yt = x * sinNode + y * cosNode * cosInc;
  const zt = y * sinInc;
  return { position: [xt, yt, zt], velocity: [0, 0, 0] }; // velocidad omitida por brevedad
}

function solveKepler(M, e) {
  let E = M + e * Math.sin(M) * (1 + e * Math.cos(M));
  for (let i = 0; i < 4; i++) {
    const f = E - e * Math.sin(E) - M;
    const fp = 1 - e * Math.cos(E);
    E -= f / fp;
  }
  return E;
}

/** TEME -> ECEF (rotación terrestre) usando GMST. */
export function temeToEcef(pos, date) {
  const d = daysFromJ2000(date.getTime());
  const gmst = gmstDeg(d) * Math.PI / 180;
  const cosG = Math.cos(gmst), sinG = Math.sin(gmst);
  return [
    pos[0] * cosG + pos[1] * sinG,
    -pos[0] * sinG + pos[1] * cosG,
    pos[2]
  ];
}

/** ECEF -> topocéntrico (lat, lon, alt) -> ENU (Este, Norte, Arriba). */
export function ecefToEnu(pos, latDeg, lonDeg, altKm = 0) {
  const lat = latDeg * Math.PI / 180;
  const lon = lonDeg * Math.PI / 180;
  const R = 6378.137 + altKm;
  const observer = [
    R * Math.cos(lat) * Math.cos(lon),
    R * Math.cos(lat) * Math.sin(lon),
    R * Math.sin(lat)
  ];
  const rx = pos[0] - observer[0];
  const ry = pos[1] - observer[1];
  const rz = pos[2] - observer[2];
  // Rotar a ENU
  const e = -Math.sin(lon) * rx + Math.cos(lon) * ry;
  const n = -Math.sin(lat) * Math.cos(lon) * rx - Math.sin(lat) * Math.sin(lon) * ry + Math.cos(lat) * rz;
  const u = Math.cos(lat) * Math.cos(lon) * rx + Math.cos(lat) * Math.sin(lon) * ry + Math.sin(lat) * rz;
  return { e, n, u };
}

/** ENU -> alt/az (grados). */
export function enuToAltAz(enu) {
  const range = Math.sqrt(enu.e * enu.e + enu.n * enu.n + enu.u * enu.u);
  const alt = Math.asin(enu.u / range) * 180 / Math.PI;
  let az = Math.atan2(enu.e, enu.n) * 180 / Math.PI;
  if (az < 0) az += 360;
  return { alt, az, range };
}

/** Helper: días desde J2000. */
function daysFromJ2000(ms) {
  return ms / 86400000 + 2440587.5 - 2451545.0;
}

/** GMST en grados. */
function gmstDeg(d) {
  return ((280.46061837 + 360.98564736629 * d) % 360 + 360) % 360;
}

/**
 * Pipeline completo: TLE + lat/lon + fecha -> { alt, az, rangeKm }.
 */
export function issTopocentric(tleLine1, tleLine2, lat, lon, date = new Date()) {
  const sat = parseTle(tleLine1, tleLine2);
  const minutes = (date.getTime() - sat.epoch.getTime()) / 60000;
  const teme = propagate(sat, minutes).position;
  const ecef = temeToEcef(teme, date);
  const enu = ecefToEnu(ecef, lat, lon);
  return enuToAltAz(enu);
}