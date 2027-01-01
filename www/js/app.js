// =====================================================================
// Nebula — MVP tipo SkyView
// Three.js + AstronomyAPI v2 + sensores de orientación
// NUEVO: estrellas brillantes y objetos de cielo profundo calculados
// localmente (sin API), Vía Láctea y campo de estrellas de fondo,
// fase de la Luna dibujada, ficha y lista de astros, toasts, modo luz
// roja y calibración mejorada (estrellas como referencia + ajuste fino).
// =====================================================================
import * as THREE from 'three';
import {
  STAR_NAMES_ES,
  daysFromJ2000, precessTo, equatorialToHorizontal, horizontalToEquatorial,
  moonPhase, milkyWayPoints, clamp, norm360
} from './sky-catalog.js';

// ---------------------------------------------------------------------
// BRIDGE NATIVO
// www/ se sirve tal cual (sin empaquetador), así que NO se pueden hacer
// imports de "@capacitor/...": el navegador no sabe resolver esos nombres
// y el módulo entero fallaría, dejando la app clavada en la pantalla de
// carga. Usamos el bridge que Capacitor inyecta en el WebView
// (window.Capacitor.nativePromise), que llama directo al plugin nativo.
// En un navegador común no existe y todo cae a los fallbacks web.
// ---------------------------------------------------------------------
function capBridge() {
  const cap = (typeof window !== 'undefined' && window.Capacitor) || null;
  return cap && typeof cap.nativePromise === 'function' ? cap : null;
}

/** Llama a un método de un plugin nativo. Rechaza si no hay bridge. */
function callNative(plugin, method, options) {
  const cap = capBridge();
  if (!cap) return Promise.reject(new Error('bridge-unavailable'));
  return cap.nativePromise(plugin, method, options || {});
}

// ---------------------------------------------------------------------
// CONFIGURACIÓN
// ---------------------------------------------------------------------
// URL cruda del JSON generado por GitHub Action (cambiar a tu repo)
// Formato: https://raw.githubusercontent.com/<USER>/<REPO>/main/nebula-astro.json
const GITHUB_RAW_URL = 'https://raw.githubusercontent.com/a-ascheri/nebula/refs/heads/main/nebula-astro.json';

const SKY_RADIUS = 100;             // radio de la esfera celeste
const CACHE_TTL_MS = 5 * 60 * 1000; // caducidad de la consulta a la API
const SLERP_FACTOR = 0.15;          // suavizado de la cámara

const BASE_FOV = 70;
const MIN_FOV = 15;                 // zoom máximo ≈ ×4.7
const MAX_FOV = 110;                // vista amplia ≈ ×0.6

const TRACE_STEP_MIN = 10;          // muestreo del arco (minutos)
const SIDEREAL_DAY_MIN = 1436;

// Color genérico para todos los astros. Solo se usa el color que venga
// de una fuente real (campo `color` del JSON); si no, este mismo para todos.
const GENERIC_COLOR = '#ffffff';
const DEFAULT_COLOR = GENERIC_COLOR;

// Nombres en castellano (solo etiquetas de UI; los datos vienen del JSON)
const BODY_NAMES_ES = {
  Sun: 'Sol', Moon: 'Luna', Mercury: 'Mercurio', Venus: 'Venus', Mars: 'Marte',
  Jupiter: 'Júpiter', Saturn: 'Saturno', Uranus: 'Urano', Neptune: 'Neptuno',
  Pluto: 'Plutón', ...STAR_NAMES_ES
};

const CARDINALS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSO', 'SO', 'OSO', 'O', 'ONO', 'NO', 'NNO'];

// ---------------------------------------------------------------------
// ESTADO GLOBAL
// ---------------------------------------------------------------------
let scene, camera, renderer;
let astroGroup;          // sprites, trazados y marcas de astros
let uiGroup;             // anillos de selección / calibración (sobreviven a los refrescos)
let bgGroup;             // Vía Láctea (plano galáctico real)
let animating = false;
let hasFirstReading = false;
let activeSensorName = '';
let sensorIsAbsolute = false;   // true = brújula absoluta (norte real/magnético fiable)
let lastCoords = null;
let refreshTimer = null;
let localTimer = null;
let currentAstros = [];  // API + catálogo local
let selectedName = null; // astro elegido con la ficha abierta

let showTrails = true;
let showBelow = false;

const targetQuaternion = new THREE.Quaternion();
const lastSensorQuaternion = new THREE.Quaternion();
let hasSensorQuaternion = false;
const Q_ENU_TO_THREE = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(1, 0, 0), -Math.PI / 2
);

// Corrección de rumbo (grados, se suma al rumbo medido)
let headingCorrection = 0;
const Q_YAW = new THREE.Quaternion();
let calibActive = false;
let calibSampling = null;
let readoutFrame = 0;

// Modo de calibración: 'select' (elegir astro) | 'aim' (apuntar y fijar) | null
let calibMode = null;
let calibTargetBody = null;

// Ajuste fino de rumbo (siempre visible)
let fineAdjustActive = false;

// Cámara (cielo real detrás del cielo 3D)
let cameraStream = null;
let cameraOn = false;
let cameraStarting = false;
let cameraAutoStarted = false;

let moonSprite = null;      // sprite de la Luna (para dibujar la fase)
let selectedRing = null;    // anillo del astro elegido
let calibRing = null;       // anillo del objetivo de calibración

let apiCache = null;

// ---------------------------------------------------------------------
// UI
// ---------------------------------------------------------------------
const $ = (id) => document.getElementById(id);
const splashEl = $('app-splash'), loadingMsgEl = $('loading-msg');
const errorEl = $('error'), errorMsgEl = $('error-msg'), retryBtn = $('retry-btn');
const hudEl = $('hud'), canvasEl = $('sky');
const controlsEl = $('chip-bar'), zoomEl = $('zoom-pad');
const btnZoomIn = $('btn-zoom-in'), btnZoomOut = $('btn-zoom-out'), btnZoomReset = $('btn-zoom-reset');
const btnTrails = $('btn-trails'), btnBelow = $('btn-below');
const btnCamera = $('btn-camera'), cameraFeedEl = $('camera-feed');
const btnCalibrate = $('btn-calibrate'), btnList = $('btn-list');
const crosshairEl = $('crosshair'), calibPanelEl = $('calib-panel');
const calibTargetEl = $('calib-target'), calibMsgEl = $('calib-msg'), calibWarnEl = $('calib-warn');
const calibReadoutEl = $('calib-readout');
const btnCalSet = $('calib-set'), btnCalReset = $('calib-reset'), btnCalClose = $('calib-close');
const infoCardEl = $('info-card'), infoNameEl = $('info-name'), infoTypeEl = $('info-type');
const infoGridEl = $('info-grid'), infoDotEl = $('info-dot'), infoNoteEl = $('info-note');
const btnInfoClose = $('info-close');
const listSheetEl = $('list-sheet'), listBodyEl = $('list-body'), btnListClose = $('list-close');
const listSearchEl = $('list-search');
const astroPointerEl = $('astro-pointer');
const astroPointerBadgeEl = $('astro-pointer-badge');
const astroPointerArrowEl = $('astro-pointer-arrow');
const astroPointerLabelEl = $('astro-pointer-label');
const toastEl = $('toast');

// Ajuste fino de rumbo (slider permanente)
const fineAdjustBarEl = $('fine-adjust-bar');
const fineAdjustStepsEl = $('fine-adjust-steps');
const fineAdjustSliderEl = $('fine-adjust-slider');
const fineAdjustValueEl = $('fine-adjust-value');

// Modo apuntar y fijar
const calibAimEl = $('calib-aim');
const calibAimCrosshairEl = $('calib-aim-crosshair');
const calibAimMsgEl = $('calib-aim-msg');
const calibAimBtnEl = $('calib-aim-btn');
const calibAimCancelEl = $('calib-aim-cancel');

function setHud(text) {
  hudEl.textContent = text;
  hudEl.classList.remove('hidden');
}

function updateHud() {
  const vis = currentAstros.filter((a) => a.altitude > 0).length;
  const corr = Math.abs(headingCorrection) >= 0.5
    ? ` · rumbo ${headingCorrection > 0 ? '+' : ''}${Math.round(headingCorrection)}°`
    : '';
  const rel = activeSensorName && activeSensorName !== 'sin sensores' && !sensorIsAbsolute
    ? ' (relativo)' : '';
  setHud(`${vis} astros visibles · ${activeSensorName}${rel}${corr}`);
}

let toastTimer = null;
function showToast(msg, ms = 3000) {
  toastEl.textContent = msg;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), ms);
}

function setLoadingMsg(t) {
  loadingMsgEl.textContent = t;
}

function showError(msg) {
  splashHide(true); // salta el tiempo mínimo: mostramos el error ya
  disableCamera();
  controlsEl.classList.add('hidden');
  zoomEl.classList.add('hidden');
  errorMsgEl.textContent = msg;
  errorEl.classList.remove('hidden');
}

/** Muestra la intro/carga (también al tocar "Reintentar"). */
function splashShow() {
  if (window.NebulaSplash) {
    window.NebulaSplash.show();
  } else {
    // Fallback si splash.js no cargó: mostramos el splash igual.
    splashEl.classList.remove('hidden', 'splash-hide');
    splashEl.classList.add('splash-reveal');
  }
}

/** Oculta la intro con fade. Con force se salta el tiempo mínimo. */
function splashHide(force) {
  if (window.NebulaSplash) {
    window.NebulaSplash.hide(force);
  } else {
    splashEl.classList.add('hidden');
  }
}

function showLoading() {
  errorEl.classList.add('hidden');
  splashShow();
}

// ---------------------------------------------------------------------
// UTILIDADES
// ---------------------------------------------------------------------
function toNumber(value) {
  if (value == null) return NaN;
  if (typeof value === 'number') return value;
  if (typeof value === 'string') return parseFloat(value);
  if (typeof value === 'object') {
    if ('degrees' in value) return parseFloat(value.degrees);
    if ('value' in value) return parseFloat(value.value);
  }
  return NaN;
}

function normalize180(d) {
  return ((((d + 180) % 360) + 360) % 360) - 180;
}

function cardinalOf(azDeg) {
  return CARDINALS[Math.round(norm360(azDeg) / 22.5) % 16];
}

/** alt/az -> coordenadas 3D (az 0 = N en -Z, 90 = E en +X, cenit +Y). */
function sphericalToCartesian(altDeg, azDeg, radius = SKY_RADIUS) {
  const alt = THREE.MathUtils.degToRad(altDeg);
  const az = THREE.MathUtils.degToRad(azDeg);
  return new THREE.Vector3(
    radius * Math.cos(alt) * Math.sin(az),
    radius * Math.sin(alt),
    -radius * Math.cos(alt) * Math.cos(az)
  );
}

/** Compensa la rotación de pantalla (portrait/landscape). */
function getScreenQuaternion() {
  const angle = (screen.orientation && typeof screen.orientation.angle === 'number')
    ? screen.orientation.angle
    : (window.orientation || 0);
  return new THREE.Quaternion().setFromAxisAngle(
    new THREE.Vector3(0, 0, 1), -THREE.MathUtils.degToRad(angle)
  );
}

function applyTargetQuaternion(q) {
  lastSensorQuaternion.copy(q);
  hasSensorQuaternion = true;
  const corrected = Q_YAW.clone().multiply(q);
  targetQuaternion.copy(corrected);
  if (!hasFirstReading) {
    camera.quaternion.copy(corrected);
    hasFirstReading = true;
  }
}

/** Azimut/altura hacia donde apunta la parte trasera del teléfono. */
function cameraAimAngles() {
  const f = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  return {
    az: norm360(THREE.MathUtils.radToDeg(Math.atan2(f.x, -f.z))),
    alt: THREE.MathUtils.radToDeg(Math.asin(THREE.MathUtils.clamp(f.y, -1, 1)))
  };
}

function applyCorrectionDelta(delta) {
  headingCorrection = normalize180(headingCorrection + delta);
  updateYawQuaternion();
  saveCalibration();
  targetQuaternion.premultiply(
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -THREE.MathUtils.degToRad(delta))
  );
  updateHud();
}

function updateYawQuaternion() {
  Q_YAW.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -THREE.MathUtils.degToRad(headingCorrection));
}

// El slider de ajuste fino es un recorte RELATIVO de la sesión: siempre
// arranca en 0 y lo que se mueve se suma a headingCorrection (que es la
// corrección total, p. ej. la guardada de una calibración anterior).
let fineAdjustSessionDelta = 0;

function formatFineDelta(deg) {
  if (Math.abs(deg) < 0.05) return '0°';
  return `${deg > 0 ? '+' : ''}${Number(deg.toFixed(1))}°`;
}

function setFineAdjustUi(delta) {
  fineAdjustSessionDelta = Math.max(-180, Math.min(180, delta));
  fineAdjustSliderEl.value = String(fineAdjustSessionDelta);
  fineAdjustValueEl.textContent = formatFineDelta(fineAdjustSessionDelta);
}

// ---------------------------------------------------------------------
// TRAZADO DIARIO (arco del astro, sin llamadas extra a la API)
// ---------------------------------------------------------------------
function computeTrace(altDeg, azDeg, latDeg) {
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const alt = rad(altDeg), az = rad(azDeg), lat = rad(latDeg);

  const sinDec = Math.sin(alt) * Math.sin(lat) + Math.cos(alt) * Math.cos(lat) * Math.cos(az);
  const dec = Math.asin(clamp(sinDec, -1, 1));
  const cosDec = Math.cos(dec);
  if (cosDec < 1e-6 || Math.abs(Math.cos(lat)) < 1e-6) return null;

  const sinH = (-Math.sin(az) * Math.cos(alt)) / cosDec;
  const cosH = (Math.sin(alt) - Math.sin(lat) * sinDec) / (Math.cos(lat) * cosDec);
  const ha0 = Math.atan2(sinH, cosH);
  const degPerMin = 360.98564736629 / 1440;

  const pointAt = (min) => {
    const H = ha0 + rad(degPerMin * min);
    const sinAlt = Math.sin(lat) * sinDec + Math.cos(lat) * cosDec * Math.cos(H);
    const a = Math.asin(clamp(sinAlt, -1, 1));
    let z = Math.atan2(-cosDec * Math.sin(H),
      sinDec * Math.cos(lat) - cosDec * Math.sin(lat) * Math.cos(H));
    z = norm360(deg(z));
    return { alt: deg(a), az: z, min };
  };

  let startMin = 0;
  if (altDeg <= 0) {
    let found = false;
    for (let m = TRACE_STEP_MIN; m <= SIDEREAL_DAY_MIN; m += TRACE_STEP_MIN) {
      if (pointAt(m).alt > 0) { startMin = m; found = true; break; }
    }
    if (!found) return null;
  }

  let endMin = startMin;
  for (let m = startMin; m <= SIDEREAL_DAY_MIN; m += TRACE_STEP_MIN) {
    if (pointAt(m).alt <= 0) break;
    endMin = m;
  }

  let beginMin = startMin;
  if (altDeg > 0) {
    const maxBack = SIDEREAL_DAY_MIN - (endMin - startMin);
    for (let m = startMin - TRACE_STEP_MIN; m >= -maxBack; m -= TRACE_STEP_MIN) {
      if (pointAt(m).alt <= 0) break;
      beginMin = m;
    }
  }

  const points = [];
  for (let m = beginMin; m <= endMin; m += TRACE_STEP_MIN) {
    points.push(pointAt(m));
  }
  return points.length >= 2 ? points : null;
}

// ---------------------------------------------------------------------
// TEXTURAS
// ---------------------------------------------------------------------
function setSpriteBase(sprite, x, y, exp) {
  sprite.userData.base = { x, y };
  sprite.userData.exp = exp;
  sprite.scale.set(x, y, 1);
}

function updateSpriteScales() {
  if (!camera || !scene) return;
  const k = camera.fov / BASE_FOV;
  scene.traverse((o) => {
    if (!o.isSprite || !o.userData.base) return;
    const f = Math.pow(k, o.userData.exp);
    o.scale.set(o.userData.base.x * f, o.userData.base.y * f, 1);
    if (o.userData.anchor) {
      const offset = o.userData.dotHalf * Math.pow(k, 0.6) + 4.5 * k;
      o.position.copy(o.userData.anchor).add(new THREE.Vector3(0, offset, 0));
    }
  });
}

function createCircleTexture(color, core = 0.5) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, color);
  grad.addColorStop(core, color);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
  ctx.fill();
  return new THREE.CanvasTexture(c);
}

function createSunTexture() {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.12, 'rgba(255,246,200,1)');
  grad.addColorStop(0.24, 'rgba(255,216,74,1)');
  grad.addColorStop(0.5, 'rgba(255,170,40,0.35)');
  grad.addColorStop(1, 'rgba(255,140,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(c);
}

/** Anillo (selección / objetivo de calibración / cielo profundo). */
function createRingTexture(color, width = 5) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.arc(size / 2, size / 2, size / 2 - width, 0, Math.PI * 2);
  ctx.stroke();
  return new THREE.CanvasTexture(c);
}

/**
 * Textura de la Luna con su fase. Porción iluminada (fracción k) dibujada
 * apuntando hacia +X (derecha); el sprite gira por frame para ubicar el
 * limbo iluminado hacia el Sol.
 */
function createMoonTexture(k) {
  const size = 256, r = 86, cx = size / 2;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  const rx = r * Math.abs(1 - 2 * k);

  // Disco base oscuro (lado en sombra)
  const shade = ctx.createRadialGradient(cx, cx, r * 0.2, cx, cx, r);
  shade.addColorStop(0, '#3a4048');
  shade.addColorStop(1, '#22262e');
  ctx.fillStyle = shade;
  ctx.beginPath();
  ctx.arc(cx, cx, r, 0, Math.PI * 2);
  ctx.fill();

  // Porción iluminada (semicírculo + elipse del terminador)
  ctx.translate(cx, cx);
  ctx.beginPath();
  ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false); // semicírculo derecho
  if (k <= 0.5) {
    // terminador curvándose hacia el lado iluminado
    ctx.ellipse(0, 0, Math.max(rx, 0.5), r, 0, Math.PI / 2, -Math.PI / 2, true);
  } else {
    // terminador curvándose hacia el lado oscuro
    ctx.ellipse(0, 0, Math.max(rx, 0.5), r, 0, Math.PI / 2, Math.PI * 1.5, false);
  }
  const lit = ctx.createRadialGradient(0, 0, r * 0.1, 0, 0, r);
  lit.addColorStop(0, '#fdfbf4');
  lit.addColorStop(1, '#c9c4b4');
  ctx.fillStyle = lit;
  ctx.fill();

  const mat = { tex: new THREE.CanvasTexture(c) };
  return mat.tex;
}

function createTextSprite(text, color = '#ffffff') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d');
  let font = 34;
  ctx.font = `bold ${font}px sans-serif`;
  while (ctx.measureText(text).width > 232 && font > 18) {
    font -= 2;
    ctx.font = `bold ${font}px sans-serif`;
  }
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = 'rgba(0,0,0,0.9)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 32);

  const material = new THREE.SpriteMaterial({
    map: new THREE.CanvasTexture(c),
    transparent: true,
    depthTest: false
  });
  const sprite = new THREE.Sprite(material);
  setSpriteBase(sprite, 30, 7.5, 1);
  return sprite;
}

function disposeGroupChildren(group) {
  while (group.children.length) {
    const child = group.children.pop();
    if (child.geometry) child.geometry.dispose();
    if (child.material) {
      if (child.material.map) child.material.map.dispose();
      child.material.dispose();
    }
  }
}

// ---------------------------------------------------------------------
// TIPOS Y NOMBRES
// ---------------------------------------------------------------------
function bodyType(name) {
  if (name === 'Sun') return 'sun';
  if (name === 'Moon') return 'moon';
  return 'planet';
}

const TYPE_LABEL_ES = {
  sun: 'Nuestra estrella', moon: 'Satélite natural',
  planet: 'Planeta', star: 'Estrella', dso: 'Cielo profundo'
};

function displayName(body) {
  return BODY_NAMES_ES[body.name] || body.label || body.name;
}

function bodyColor(body) {
  // Solamente se usa un color propio si viene de una fuente real (JSON).
  return body.color || DEFAULT_COLOR;
}

// ---------------------------------------------------------------------
// initThreeJS
// ---------------------------------------------------------------------
function initThreeJS() {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(
    BASE_FOV, window.innerWidth / window.innerHeight, 0.1, 1000
  );
  renderer = new THREE.WebGLRenderer({ canvas: canvasEl, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setClearColor(0x02030a, 1);

  astroGroup = new THREE.Group();
  scene.add(astroGroup);
  uiGroup = new THREE.Group();
  scene.add(uiGroup);
  bgGroup = new THREE.Group();
  scene.add(bgGroup);

  // Anillo del horizonte
  const horizonPoints = [];
  for (let az = 0; az <= 360; az += 3) horizonPoints.push(sphericalToCartesian(0, az));
  scene.add(new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(horizonPoints),
    new THREE.LineBasicMaterial({ color: 0x2a4a7a })
  ));

  // Marcas de azimut cada 30° (pequeños trazos verticales)
  const tickPoints = [];
  for (let az = 0; az < 360; az += 30) {
    tickPoints.push(sphericalToCartesian(-2, az), sphericalToCartesian(2, az));
  }
  scene.add(new THREE.LineSegments(
    new THREE.BufferGeometry().setFromPoints(tickPoints),
    new THREE.LineBasicMaterial({ color: 0x1d3860, transparent: true, opacity: 0.8 })
  ));

  // Puntos cardinales
  [['N', 0], ['E', 90], ['S', 180], ['O', 270]].forEach(([label, az]) => {
    const s = createTextSprite(label, '#6fb1ff');
    s.position.copy(sphericalToCartesian(2, az));
    s.userData.anchor = null; // los cardinales no siguen un astro
    scene.add(s);
  });

  // Anillos fijos (se reubican, no se destruyen en los refrescos)
  selectedRing = new THREE.Sprite(new THREE.SpriteMaterial({
    map: createRingTexture('#8ec5ff', 4),
    transparent: true, depthTest: false, opacity: 0.95
  }));
  setSpriteBase(selectedRing, 12, 12, 0.75);
  selectedRing.visible = false;
  uiGroup.add(selectedRing);

  calibRing = new THREE.Sprite(new THREE.SpriteMaterial({
    map: createRingTexture('#ff7a7a', 3),
    transparent: true, depthTest: false, opacity: 0.9
  }));
  setSpriteBase(calibRing, 15, 15, 0.75);
  calibRing.visible = false;
  uiGroup.add(calibRing);

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  initControls();
}

// ---------------------------------------------------------------------
// FONDO: VÍA LÁCTEA (plano galáctico real, sin estrellas decorativas)
// ---------------------------------------------------------------------
function eqToHorizontalOrSkip(p, lat, lon, d, minAlt) {
  const prec = precessTo(d, p.ra, p.dec);
  const h = equatorialToHorizontal(prec.ra, prec.dec, lat, lon, d);
  if (h.alt < minAlt) return null;
  return sphericalToCartesian(h.alt, h.az, 96);
}

let bgBuilt = false;
let bgLayers = null;

/**
 * Capas de fondo: solo la Vía Láctea real (plano galáctico J2000 proyectado
 * a alt/az locales). Se genera UNA sola vez; en cada reconstrucción solo se
 * reproyecta. Dos capas suaves (banda + halo) para un efecto difuso.
 */
function getBgLayers() {
  if (bgLayers) return bgLayers;
  const tGlow = createCircleTexture('#ffffff', 0.18);
  const tHaze = createCircleTexture('#ffffff', 0.07);
  bgLayers = [
    { pts: milkyWayPoints(2200, 4.2), color: '#a8bde0', size: 2.8, opacity: 0.22,
      tex: tGlow, blending: THREE.AdditiveBlending },
    { pts: milkyWayPoints(1800, 10), color: '#5f7fae', size: 13, opacity: 0.035,
      tex: tHaze, blending: THREE.AdditiveBlending }
  ];
  return bgLayers;
}

function buildSkyBackground() {
  if (!lastCoords) return;
  const d = daysFromJ2000(Date.now());
  const minAlt = showBelow ? -90 : -6;
  const layers = getBgLayers();

  if (!bgBuilt) {
    layers.forEach((l) => {
      const arr = new Float32Array(l.pts.length * 3);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const mat = new THREE.PointsMaterial({
        color: new THREE.Color(l.color), size: l.size, sizeAttenuation: true,
        map: l.tex, transparent: true, opacity: l.opacity,
        depthTest: false, depthWrite: false, blending: l.blending,
        alphaTest: 0.02
      });
      bgGroup.add(new THREE.Points(geo, mat));
    });
    bgBuilt = true;
  }

  bgGroup.children.forEach((mesh, i) => {
    const l = layers[i];
    const attr = mesh.geometry.attributes.position;
    const arr = attr.array;
    let n = 0;
    for (const p of l.pts) {
      const v = eqToHorizontalOrSkip(p, lastCoords.lat, lastCoords.lon, d, minAlt);
      if (!v) continue;
      arr[n++] = v.x; arr[n++] = v.y; arr[n++] = v.z;
    }
    mesh.geometry.setDrawRange(0, n / 3);
    attr.needsUpdate = true;
  });
}

// ---------------------------------------------------------------------
// CIELO: posiciones locales calculadas con equatorialToHorizontal
// ---------------------------------------------------------------------
/**
 * Recalcula alt/az de todos los astros a partir de su RA/Dec guardada.
 * Los objetos del catálogo /search vienen en J2000 (se precesan a la fecha);
 * Sol/Luna/planetas de /positions ya vienen en coordenadas de la fecha.
 * No hace ninguna petición de red.
 */
function recomputeAstroPositions(ms) {
  if (!lastCoords) return;
  const d = daysFromJ2000(ms);
  for (const a of currentAstros) {
    if (!Number.isFinite(a.ra) || !Number.isFinite(a.dec)) continue;
    let ra = a.ra, dec = a.dec;
    if (a.epoch === 'J2000') {
      const prec = precessTo(d, ra, dec);
      ra = prec.ra; dec = prec.dec;
    }
    const h = equatorialToHorizontal(ra, dec, lastCoords.lat, lastCoords.lon, d);
    a.altitude = h.alt;
    a.azimuth = h.az;
  }
}

/** Actualiza posiciones y sprites de todos los astros (cada minuto). */
function refreshLocalSky(moveSprites = true) {
  if (!lastCoords) return;
  recomputeAstroPositions(Date.now());
  const byName = Object.fromEntries(currentAstros.map((e) => [e.name, e]));

  if (moveSprites) {
    const dots = {};
    astroGroup.children.forEach((o) => {
      if (o.isSprite && o.userData.isDot && o.userData.bodyName) dots[o.userData.bodyName] = o;
    });
    for (const e of currentAstros) {
      const dot = dots[e.name];
      const pos = sphericalToCartesian(e.altitude, e.azimuth);
      if (dot) dot.position.copy(pos);
      if (dot && dot.userData.label) {
        dot.userData.label.userData.anchor.copy(pos);
      }
    }
    if (selectedName && byName[selectedName]) {
      selectedRing.position.copy(sphericalToCartesian(
        byName[selectedName].altitude, byName[selectedName].azimuth));
      if (!infoCardEl.classList.contains('hidden')) showInfoCard(byName[selectedName]);
    }
    drawConstellations(currentAstros);
    updateSpriteScales();
  }
  if (calibActive) updateCalibTargetRing();
}

// ---------------------------------------------------------------------
// CÁMARA: cielo real detrás del cielo 3D
// ---------------------------------------------------------------------
// La imagen de la cámara va en un <video> detrás del canvas. Mientras
// está activa, el renderer pinta con fondo transparente (alpha 0) y los
// astros/fondo se dibujan encima igual que siempre. Sirve para:
//   - centrar el astro REAL en la mira al calibrar (Fijar), y
//   - ajustar el rumbo a ojo con los botones ± hasta que las estrellas
//     dibujadas coincidan con las del cielo real.
function cameraSupported() {
  return !!(navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function');
}

function setCameraUi(on) {
  document.body.classList.toggle('camera-on', on);
  btnCamera.classList.toggle('active', on);
  btnCamera.setAttribute('aria-pressed', on ? 'true' : 'false');
  // Con cámara: canvas transparente. Sin cámara: fondo espacial opaco.
  if (renderer) renderer.setClearColor(0x000000, on ? 0 : 1);
}

async function enableCamera(options = {}) {
  if (cameraOn || cameraStarting) return cameraOn;
  if (!cameraSupported()) {
    if (!options.silent) {
      showToast('Este dispositivo no permite abrir la cámara desde la app.', 4200);
    }
    return false;
  }

  cameraStarting = true;
  btnCamera.setAttribute('aria-busy', 'true');
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: {
        facingMode: { ideal: 'environment' }, // cámara trasera
        width: { ideal: 1280 },
        height: { ideal: 720 }
      }
    });

    cameraStream = stream;
    cameraFeedEl.srcObject = stream;
    try {
      await cameraFeedEl.play();
    } catch (_) { /* autoplay bloqueado: el stream igual queda listo */ }

    // Si el sistema corta la cámara (llamada, otra app), apagamos todo.
    stream.getTracks().forEach((track) => {
      track.addEventListener('ended', () => {
        if (cameraStream === stream) {
          disableCamera();
          showToast('La cámara se cerró.', 3200);
        }
      });
    });

    cameraOn = true;
    setCameraUi(true);
    return true;
  } catch (err) {
    console.warn('Cámara no disponible:', err);
    if (!options.silent) {
      const denied = err && (err.name === 'NotAllowedError' || err.name === 'SecurityError');
      showToast(
        denied
          ? 'Permiso de cámara denegado. Activalo en los ajustes de la app.'
          : 'No se pudo abrir la cámara.',
        4600
      );
    }
    return false;
  } finally {
    cameraStarting = false;
    btnCamera.removeAttribute('aria-busy');
  }
}

function disableCamera() {
  if (cameraStream) {
    cameraStream.getTracks().forEach((t) => {
      try { t.stop(); } catch (_) { /* nada */ }
    });
    cameraStream = null;
  }
  cameraFeedEl.srcObject = null;
  cameraOn = false;
  setCameraUi(false);
}

function toggleCamera() {
  cameraAutoStarted = false;
  if (cameraOn) disableCamera();
  else enableCamera();
}

// Si la app pasa a segundo plano, liberamos la cámara (privacidad/batería).
document.addEventListener('visibilitychange', () => {
  if (document.hidden && cameraOn) {
    cameraAutoStarted = false;
    disableCamera();
  }
});

// ---------------------------------------------------------------------
// CONTROLES (zoom, chips)
// ---------------------------------------------------------------------
function setFov(value) {
  camera.fov = clamp(value, MIN_FOV, MAX_FOV);
  camera.updateProjectionMatrix();
  updateSpriteScales();
  btnZoomReset.textContent = `×${(BASE_FOV / camera.fov).toFixed(1)}`;
}

function pinchDistance(touches) {
  const dx = touches[0].clientX - touches[1].clientX;
  const dy = touches[0].clientY - touches[1].clientY;
  return Math.hypot(dx, dy);
}

function initControls() {
  let pinchStartDist = 0;
  let pinchStartFov = BASE_FOV;

  canvasEl.addEventListener('touchstart', (e) => {
    if (e.touches.length === 2) {
      pinchStartDist = pinchDistance(e.touches);
      pinchStartFov = camera.fov;
    }
  }, { passive: false });

  canvasEl.addEventListener('touchmove', (e) => {
    if (e.touches.length === 2 && pinchStartDist > 0) {
      e.preventDefault();
      setFov(pinchStartFov * (pinchStartDist / pinchDistance(e.touches)));
    }
  }, { passive: false });

  canvasEl.addEventListener('touchend', (e) => {
    if (e.touches.length < 2) pinchStartDist = 0;
  });

  canvasEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    setFov(camera.fov * (1 + e.deltaY * 0.001));
  }, { passive: false });

  btnZoomIn.addEventListener('click', () => setFov(camera.fov / 1.3));
  btnZoomOut.addEventListener('click', () => setFov(camera.fov * 1.3));
  btnZoomReset.addEventListener('click', () => setFov(BASE_FOV));

  btnTrails.addEventListener('click', () => {
    showTrails = !showTrails;
    btnTrails.classList.toggle('active', showTrails);
    redrawAstros();
  });

  btnCamera.addEventListener('click', toggleCamera);

  btnBelow.addEventListener('click', () => {
    showBelow = !showBelow;
    btnBelow.classList.toggle('active', showBelow);
    redrawAstros();
    buildSkyBackground();
  });

  btnList.addEventListener('click', () => {
    if (listSheetEl.classList.contains('hidden')) showListSheet();
    else listSheetEl.classList.add('hidden');
  });
  btnListClose.addEventListener('click', () => listSheetEl.classList.add('hidden'));
  listSearchEl.addEventListener('input', renderListSheet);

  // Selección con toque (área de toque generosa alrededor del astro)
  let pointerDown = null;
  let lastTapTime = 0;

  canvasEl.addEventListener('pointerdown', (e) => {
    if (!e.isPrimary) return;
    pointerDown = { x: e.clientX, y: e.clientY, moved: false };
  });

  canvasEl.addEventListener('pointermove', (e) => {
    if (!pointerDown || !e.isPrimary) return;
    if (Math.hypot(e.clientX - pointerDown.x, e.clientY - pointerDown.y) > 9) {
      pointerDown.moved = true;
    }
  });

  canvasEl.addEventListener('pointerup', (e) => {
    if (!pointerDown || !e.isPrimary) return;
    const moved = pointerDown.moved;
    pointerDown = null;
    if (moved) return;

    const now = performance.now();
    const isDoubleTap = now - lastTapTime < 300;
    lastTapTime = now;
    if (isDoubleTap) { setFov(BASE_FOV); return; }

    const hit = pickAstroAt(e.clientX, e.clientY);
    if (hit) selectBody(hit, true);
    else deselectBody();
  });

  // Calibración
  btnCalibrate.addEventListener('click', () => {
    if (calibActive) closeCalibration();
    else openCalibration();
  });
  btnCalSet.addEventListener('click', enterCalibAim);
  btnCalClose.addEventListener('click', closeCalibration);
  calibAimBtnEl.addEventListener('click', finishCalibAim);
  calibAimCancelEl.addEventListener('click', cancelCalibAim);
  btnCalReset.addEventListener('click', resetCalibration);

  // Ajuste fino de rumbo: slider y botones aplican incrementos relativos
  // sobre la corrección total, arrancando siempre en 0.
  fineAdjustSliderEl.addEventListener('input', () => {
    const v = parseFloat(fineAdjustSliderEl.value);
    if (!Number.isFinite(v)) return;
    const delta = normalize180(v - fineAdjustSessionDelta);
    fineAdjustSessionDelta = v;
    fineAdjustValueEl.textContent = formatFineDelta(fineAdjustSessionDelta);
    if (Math.abs(delta) >= 0.01) applyCorrectionDelta(delta);
  });

  fineAdjustStepsEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-step]');
    if (!btn) return;
    const step = parseFloat(btn.dataset.step);
    if (!Number.isFinite(step)) return;
    applyCorrectionDelta(step);
    setFineAdjustUi(fineAdjustSessionDelta + step);
  });
  calibTargetEl.addEventListener('change', onCalibTargetChange);

  btnInfoClose.addEventListener('click', deselectBody);
}

function redrawAstros() {
  if (lastCoords) createAstroObjects(currentAstros, lastCoords.lat);
}

// ---------------------------------------------------------------------
// CALIBRACIÓN DEL RUMBO
// ---------------------------------------------------------------------
// El magnetómetro puede venir desviado (interferencias, declinación
// magnética). Como la API entrega posiciones REALES (norte verdadero) y
// las estrellas se calculan con precisión, se apunta el teléfono a un
// astro visible y se corrige la diferencia. Ahora también se puede
// calibrar con estrellas brillantes y ajustar a mano con pasos de 0.5°.
const CALIB_PRIORITY_PLANETS = ['Moon', 'Venus', 'Jupiter', 'Saturn', 'Mars', 'Mercury', 'Uranus', 'Neptune', 'Pluto'];

const CALIB_MIN_ALT = 3;        // evita el horizonte (refracción, obstáculos)
const CALIB_MAX_ALT = 75;       // cerca del cenit el azimut es poco fiable
const CALIB_SAMPLE_MS = 1200;   // tiempo de medición con el teléfono quieto
const CALIB_MAX_ALT_DIFF = 20;  // tolerancia de altura al apuntar (grados)
const CALIB_MIN_STEADY = 0.98;  // estabilidad mínima de las muestras (0-1)

/** Guarda la corrección junto con la ubicación (la declinación cambia con el lugar). */
function readStoredCalib() {
  try {
    const raw = localStorage.getItem('nebula.calib');
    if (raw) {
      const o = JSON.parse(raw);
      if (o && Number.isFinite(o.corr) && Number.isFinite(o.lat)) return o;
    }
    const legacy = parseFloat(localStorage.getItem('nebula.headingCorrection'));
    if (Number.isFinite(legacy) && Math.abs(legacy) >= 0.5) {
      return { corr: legacy, lat: null, lon: null };
    }
  } catch (e) { /* sin almacenamiento */ }
  return null;
}

function restoreCalibration(lat, lon, isAbsolute) {
  const s = readStoredCalib();
  if (!isAbsolute) {
    // Con un sensor relativo el 0 de rumbo es arbitrario en cada arranque:
    // un ajuste guardado de otra sesión no sirve y correría el norte.
    headingCorrection = 0;
    if (s) {
      localStorage.removeItem('nebula.calib');
      localStorage.removeItem('nebula.headingCorrection');
    }
    updateYawQuaternion();
    if (hasSensorQuaternion) {
      targetQuaternion.copy(lastSensorQuaternion);
      if (camera) camera.quaternion.copy(targetQuaternion);
    }
    return;
  }
  if (s) {
    // El ajuste solo vale para el mismo tipo de referencia (brújula absoluta
    // vs. sensor relativo) y para la misma zona; si no, se reinicia.
    // Los ajustes guardados por versiones anteriores (sin campo `absolute`)
    // se descartan una vez para evitar arrastrar un desvío de rumbo viejo.
    const legacy = typeof s.absolute !== 'boolean';
    const refChanged = !legacy && s.absolute !== isAbsolute;
    const placeChanged = !legacy && !refChanged && s.lat != null &&
      (Math.abs(s.lat - lat) > 0.5 || Math.abs(s.lon - lon) > 0.5);
    if (legacy || refChanged || placeChanged) {
      headingCorrection = 0;
      localStorage.removeItem('nebula.calib');
      localStorage.removeItem('nebula.headingCorrection');
      showToast(legacy
        ? 'Se reinició el ajuste de rumbo guardado para recalibrar la brújula.'
        : refChanged
          ? 'Cambió el tipo de brújula (absoluta/relativa): se reinició el ajuste de rumbo.'
          : 'Ajuste de rumbo restablecido: cambiaste mucho de ubicación.', 4500);
    } else {
      headingCorrection = normalize180(s.corr);
    }
  }
  updateYawQuaternion();
  // Si los sensores ya entregaron una lectura, reaplicamos el ajuste guardado.
  if (hasSensorQuaternion) {
    targetQuaternion.copy(Q_YAW).multiply(lastSensorQuaternion);
    if (camera) camera.quaternion.copy(targetQuaternion);
  }
}

function saveCalibration() {
  try {
    localStorage.setItem('nebula.headingCorrection', String(headingCorrection));
    if (lastCoords) {
      localStorage.setItem('nebula.calib', JSON.stringify({
        corr: headingCorrection, lat: lastCoords.lat, lon: lastCoords.lon,
        ts: Date.now(), absolute: sensorIsAbsolute
      }));
    }
  } catch (e) { /* sin almacenamiento */ }
}

function calibCandidates() {
  const prio = (a) => {
    const i = CALIB_PRIORITY_PLANETS.indexOf(a.name);
    if (i !== -1) return i;
    if (a.name === 'Sun') return 50;
    if (a.type === 'star') return 20 + (Number.isFinite(a.magnitude) ? a.magnitude : 50);
    return 80;
  };
  return currentAstros
    .filter((a) => a.type !== 'dso')
    .filter((a) => a.altitude >= CALIB_MIN_ALT && a.altitude <= CALIB_MAX_ALT)
    .sort((a, b) => prio(a) - prio(b));
}

function getCalibTarget() {
  return currentAstros.find((a) => a.name === calibTargetEl.value) || null;
}

function setCalibMsg(text, ok = false) {
  calibMsgEl.textContent = text;
  calibMsgEl.classList.toggle('ok', ok);
  if (calibAimMsgEl) {
    calibAimMsgEl.textContent = text;
    calibAimMsgEl.classList.toggle('ok', ok);
  }
}

function updateCalibTargetRing() {
  const t = getCalibTarget();
  if (calibActive && t) {
    calibRing.visible = true;
    calibRing.position.copy(sphericalToCartesian(t.altitude, t.azimuth));
  } else {
    calibRing.visible = false;
  }
}

function onCalibTargetChange() {
  calibTargetBody = getCalibTarget();
  calibWarnEl.classList.toggle('hidden', calibTargetEl.value !== 'Sun');
  updateCalibTargetRing();
  updateCalibReadout(cameraAimAngles());

  if (calibMode === 'aim') {
    updateCalibAimReadout();
  }
}

function openCalibration() {
  // estrellas recién calculadas para apuntar con precisión
  refreshLocalSky(false);

  const candidates = calibCandidates();
  calibTargetEl.innerHTML = '';
  candidates.forEach((a) => {
    const opt = document.createElement('option');
    opt.value = a.name;
    opt.textContent = `${displayName(a)} · ${Math.round(a.altitude)}° ${cardinalOf(a.azimuth)}`;
    calibTargetEl.appendChild(opt);
  });

  calibActive = true;
  calibMode = 'select';
  calibSampling = null;
  calibTargetBody = candidates.length ? candidates[0] : null;
  btnCalibrate.classList.add('active');
  calibPanelEl.classList.remove('hidden');
  crosshairEl.classList.remove('hidden');
  crosshairEl.classList.remove('ok');
  crosshairEl.classList.remove('aim');
  calibReadoutEl.textContent = '';
  calibRing.visible = false;

  // Siempre mostramos el slider de ajuste fino al entrar a calibrar
  fineAdjustBarEl.classList.remove('hidden');

  if (candidates.length === 0) {
    calibTargetEl.classList.add('hidden');
    btnCalSet.disabled = true;
    calibWarnEl.classList.add('hidden');
    setCalibMsg('Ahora no hay ningún astro ni estrella brillante entre 3° y 75° de altura. Probá más tarde.');
    calibAimEl.classList.add('hidden');
    return;
  }

  calibTargetEl.classList.remove('hidden');
  calibTargetEl.value = calibTargetBody.name;
  btnCalSet.disabled = false;
  calibWarnEl.classList.add('hidden');
  setCalibMsg(
    'Elegí un astro que puedas ver a simple vista. Tocá Calibrar para apuntarlo con la mira y fijar el rumbo.'
  );
  onCalibTargetChange();
  updateCalibTargetRing();
}

function closeCalibration() {
  calibActive = false;
  calibMode = null;
  calibSampling = null;
  calibTargetBody = null;
  btnCalibrate.classList.remove('active');
  calibPanelEl.classList.add('hidden');
  calibAimEl.classList.add('hidden');
  crosshairEl.classList.add('hidden');
  crosshairEl.classList.remove('ok');
  crosshairEl.classList.remove('aim');
  calibRing.visible = false;
  // Si la cámara se encendió sola para calibrar, la apagamos al cerrar.
  if (cameraAutoStarted) {
    cameraAutoStarted = false;
    disableCamera();
  }
}

/** Entra en modo apuntar: se oculta el menú y queda solo la mira + botón Calibrar. */
function enterCalibAim() {
  calibMode = 'aim';
  calibPanelEl.classList.add('hidden');
  calibAimEl.classList.remove('hidden');
  crosshairEl.classList.add('hidden');
  crosshairEl.classList.add('aim');
  calibRing.visible = false;
  setCalibMsg(`Apuntá a ${displayName(calibTargetBody)} con la mira central y tocá Calibrar.`);
  updateCalibAimReadout();
}

/** Vuelve del modo apuntar al menú de elección de astro. */
function returnToCalibSelect() {
  calibMode = 'select';
  calibAimEl.classList.add('hidden');
  calibPanelEl.classList.remove('hidden');
  crosshairEl.classList.remove('aim');
  crosshairEl.classList.remove('hidden');
  updateCalibTargetRing();
}

/** Cancela el modo apuntar sin aplicar cambios y vuelve a elegir astro. */
function cancelCalibAim() {
  if (calibMode === 'aim') {
    returnToCalibSelect();
    setCalibMsg('Calibración cancelada. Elegí el astro y tocá Calibrar para apuntarlo.');
    updateCalibReadout(cameraAimAngles());
  }
}

/** Aplica la corrección desde el modo apuntar y vuelve a elegir astro. */
function finishCalibAim() {
  if (!calibTargetBody) calibTargetBody = getCalibTarget();
  if (!calibTargetBody) {
    setCalibMsg('No hay astro seleccionado. Elegí uno para calibrar.');
    return;
  }
  // Posición calculada al instante (evita usar alt/az de hace minutos)
  refreshLocalSky(false);
  const aim = cameraAimAngles();
  const delta = normalize180(calibTargetBody.azimuth - aim.az);
  const altDiff = Math.abs(aim.alt - calibTargetBody.altitude);

  if (altDiff > 20) {
    const msg = `La altura no coincide (mira a ${Math.round(aim.alt)}°, el astro está a ` +
      `${Math.round(calibTargetBody.altitude)}°). Mové el teléfono hasta tenerlo a la altura ` +
      'del astro e intentalo de nuevo.';
    setCalibMsg(msg);
    showToast(msg, 5000);
    return;
  }

  applyCorrectionDelta(delta);
  setCalibMsg(
    `Listo con ${displayName(calibTargetBody)}: ajuste de ${delta > 0 ? '+' : ''}${delta.toFixed(1)}° ` +
    `(total ${headingCorrection > 0 ? '+' : ''}${headingCorrection.toFixed(1)}°).`,
    true
  );

  // Volvemos al modo selección para elegir otro astro o cerrar
  returnToCalibSelect();
}

/** Readout del modo apuntar: muestra la desviación respecto al objetivo. */
function updateCalibAimReadout() {
  if (!calibTargetBody) return;
  const aim = cameraAimAngles();
  const dAz = normalize180(calibTargetBody.azimuth - aim.az);
  const dAlt = calibTargetBody.altitude - aim.alt;
  calibReadoutEl.textContent =
    `${displayName(calibTargetBody)}: az ${calibTargetBody.azimuth.toFixed(1)}° · alt ${calibTargetBody.altitude.toFixed(1)}°\n` +
    `Mira:         az ${aim.az.toFixed(1)}° · alt ${aim.alt.toFixed(1)}°\n` +
    `Desviación:   ${dAz > 0 ? '+' : ''}${dAz.toFixed(1)}° az · ${dAlt > 0 ? '+' : ''}${dAlt.toFixed(1)}° alt`;
  if (calibAimMsgEl) {
    calibAimMsgEl.textContent =
      `${displayName(calibTargetBody)} · az ${dAz > 0 ? '+' : ''}${dAz.toFixed(1)}° · alt ${dAlt > 0 ? '+' : ''}${dAlt.toFixed(1)}°`;
    calibAimMsgEl.classList.toggle('ok', Math.abs(dAz) < 3 && Math.abs(dAlt) < 3);
  }
}

function resetCalibration() {
  applyCorrectionDelta(-headingCorrection);
  setFineAdjustUi(0);
  setCalibMsg('Corrección restablecida a 0°.', true);
}

function startCalibrationSampling() {
  if (calibSampling || !getCalibTarget()) return;
  calibSampling = {
    start: performance.now(),
    sinSum: 0, cosSum: 0, altSum: 0, n: 0,
    target: { ...getCalibTarget() }
  };
  btnCalSet.disabled = true;
  setCalibMsg('Midiendo… mantené el teléfono quieto apuntando al astro.');
}

function calibTick() {
  const aim = cameraAimAngles();

  if (calibMode === 'aim') {
    if (readoutFrame % 10 === 0) updateCalibAimReadout();
    return;
  }

  if (calibSampling) {
    const az = THREE.MathUtils.degToRad(aim.az);
    calibSampling.sinSum += Math.sin(az);
    calibSampling.cosSum += Math.cos(az);
    calibSampling.altSum += aim.alt;
    calibSampling.n += 1;
    if (performance.now() - calibSampling.start >= CALIB_SAMPLE_MS) finishCalibration();
    return;
  }

  readoutFrame += 1;
  if (readoutFrame % 10 === 0) updateCalibReadout(aim);
}

function updateCalibReadout(aim) {
  const t = getCalibTarget();
  if (!t || calibSampling) return;
  const dAz = normalize180(t.azimuth - aim.az);
  const dAlt = t.altitude - aim.alt;
  calibReadoutEl.textContent =
    `${displayName(t)}:  az ${t.azimuth.toFixed(1)}° · alt ${t.altitude.toFixed(1)}°\n` +
    `Tu mira:      az ${aim.az.toFixed(1)}° · alt ${aim.alt.toFixed(1)}°\n` +
    `Desviación: ${dAz > 0 ? '+' : ''}${dAz.toFixed(1)}° az · ${dAlt > 0 ? '+' : ''}${dAlt.toFixed(1)}° alt`;
  // la mira se pone verde si la diferencia es menor a 3°
  crosshairEl.classList.toggle('ok', Math.abs(dAz) < 3 && Math.abs(dAlt) < 3);
}

function finishCalibration() {
  const s = calibSampling;
  calibSampling = null;
  btnCalSet.disabled = false;
  if (!s || s.n === 0) return;

  const meanSin = s.sinSum / s.n;
  const meanCos = s.cosSum / s.n;
  const steadiness = Math.hypot(meanSin, meanCos);
  const meanAz = norm360(THREE.MathUtils.radToDeg(Math.atan2(meanSin, meanCos)));
  const meanAlt = s.altSum / s.n;

  if (steadiness < CALIB_MIN_STEADY) {
    setCalibMsg('Te moviste demasiado durante la medición. Intentalo de nuevo.');
    return;
  }

  const altDiff = Math.abs(meanAlt - s.target.altitude);
  if (altDiff > CALIB_MAX_ALT_DIFF) {
    setCalibMsg(
      `La altura no coincide (apuntabas a ${Math.round(meanAlt)}° y el astro está a ` +
      `${Math.round(s.target.altitude)}°). Fijate que sea el astro correcto e intentalo de nuevo.`
    );
    return;
  }

  const delta = normalize180(s.target.azimuth - meanAz);
  applyCorrectionDelta(delta);
  setCalibMsg(
    `Listo con ${displayName(s.target)}: ajuste de ${delta > 0 ? '+' : ''}${delta.toFixed(1)}° ` +
    `(total ${headingCorrection > 0 ? '+' : ''}${headingCorrection.toFixed(1)}°). ` +
    'Comprobá con otro astro; si algo queda corrido, usá el ajuste fino.',
    true
  );
}

// ---------------------------------------------------------------------
// ASTROS EN LA ESCENA
// ---------------------------------------------------------------------
/** Tamaño base del sprite según el tipo y el brillo. */
function dotSizeFor(a) {
  if (a.type === 'sun') return 26;
  if (a.type === 'moon') return 10;
  if (a.type === 'planet') return 6.5;
  if (a.type === 'dso') return 6.5;
  // Si la fuente no da magnitud, tamaño fijo (sin inventar brillo).
  if (!Number.isFinite(a.magnitude)) return 4.5;
  return clamp(3.6 + (2.3 - a.magnitude) * 2.4, 3.2, 10);
}

/** Dibuja el arco diario y marcas horarias (solo Sol, Luna y planetas). */
function addTrace(astro, lat, color, opacity) {
  const trace = computeTrace(astro.altitude, astro.azimuth, lat);
  if (!trace) return;

  const threeColor = new THREE.Color(color);
  const points = trace.map((p) => sphericalToCartesian(p.alt, p.az));
  astroGroup.add(new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(points),
    new THREE.LineBasicMaterial({
      color: threeColor, transparent: true,
      opacity: 0.55 * opacity, depthTest: false
    })
  ));

  const hourly = trace
    .filter((p) => p.min !== 0 && ((p.min % 60) + 60) % 60 === 0)
    .map((p) => sphericalToCartesian(p.alt, p.az));
  if (hourly.length) {
    astroGroup.add(new THREE.Points(
      new THREE.BufferGeometry().setFromPoints(hourly),
      new THREE.PointsMaterial({
        color: threeColor, size: 1.0, sizeAttenuation: true,
        map: createCircleTexture('#ffffff'),
        transparent: true, alphaTest: 0.1,
        opacity: 0.9 * opacity, depthTest: false
      })
    ));
  }
}

/** Crea sprites (círculo + nombre), fase lunar y trazados de cada astro. */
function createAstroObjects(astros, lat) {
  disposeGroupChildren(astroGroup);
  moonSprite = null;

  let sunEntry = null, moonEntry = null;
  astros.forEach((a) => {
    if (a.name === 'Sun') sunEntry = a;
    if (a.name === 'Moon') moonEntry = a;
  });

  astros.forEach((astro) => {
    const above = astro.altitude > 0;
    const isSun = astro.type === 'sun';
    const dimBelow = (above ? 1 : 0.4);

    // El Sol siempre se dibuja (tenue si está bajo el horizonte);
    // el astro seleccionado también se muestra aunque esté bajo el horizonte.
    const shownBelow = isSun || showBelow || astro.name === selectedName;
    if (!above && !shownBelow) return;

    const color = bodyColor(astro);
    const opacity = above ? 1 : dimBelow;
    const pos = sphericalToCartesian(astro.altitude, astro.azimuth);
    const isPlanetLike = astro.type === 'sun' || astro.type === 'moon' || astro.type === 'planet';
    // Para no saturar el cielo: solo las estrellas más brillantes llevan etiqueta
    const wantsLabel = isPlanetLike || astro.type === 'dso' ||
      (astro.type === 'star' && (!Number.isFinite(astro.magnitude) || astro.magnitude <= 1.6));

    // Trazado diario (solo cuerpos "movidos")
    if (showTrails && isPlanetLike) addTrace(astro, lat, color, opacity);

    // Círculo (Sol con resplandor; DSO con anillo; Luna con fase luego)
    const isDso = astro.type === 'dso';
    const dotSize = dotSizeFor(astro);
    const dotMaterial = new THREE.SpriteMaterial({
      map: isSun ? createSunTexture()
        : isDso ? createRingTexture(color, 7)
        : createCircleTexture(color, astro.type === 'star' ? 0.55 : 0.5),
      transparent: true, depthTest: false, opacity,
      blending: isSun ? THREE.AdditiveBlending : THREE.NormalBlending
    });
    const dot = new THREE.Sprite(dotMaterial);
    setSpriteBase(dot, dotSize, dotSize, 0.6);
    dot.position.copy(pos);
    dot.userData.bodyName = astro.name;
    dot.userData.isDot = true;
    astroGroup.add(dot);

    if (astro.type === 'moon') {
      moonSprite = dot;
      if (sunEntry) {
        const sunPos = sphericalToCartesian(sunEntry.altitude, sunEntry.azimuth);
        dot.userData.sunDir = sunPos.sub(pos).normalize();
      }
    }

    // Nombre (reubicado por updateSpriteScales al hacer zoom)
    if (!wantsLabel) return;

    const label = createTextSprite(displayName(astro), color);
    label.material.opacity = opacity * 0.95;
    label.userData.anchor = pos.clone();
    label.userData.dotHalf = (isSun ? 12 : dotSize) / 2;
    dot.userData.label = label;
    astroGroup.add(label);
  });

  // Líneas y nombres de constelaciones (agrupadas por constellation.id)
  drawConstellations(astros);

  // Fase lunar real (si hay Sol y Luna en la lista)
  refreshMoonPhase();

  // Reaplica la selección y refresca la ficha si está abierta
  if (selectedName) {
    const sel = astros.find((a) => a.name === selectedName);
    if (sel) {
      selectBody(sel, false);
      if (!infoCardEl.classList.contains('hidden')) showInfoCard(sel);
    } else {
      deselectBody();
    }
  }

  updateSpriteScales();
}

/**
 * Dibuja constelaciones con las estrellas visibles del catálogo:
 * - agrupa por constellation.id (dato real de AstronomyAPI /search);
 * - conecta las estrellas visibles con el árbol de expansión mínima
 *   (líneas tenues, sin pares de líneas hardcodeados);
 * - escribe el nombre de la constelación en el centroide visible.
 */
function drawConstellations(astros) {
  // Quita las líneas/etiquetas previas antes de redibujar
  for (let i = astroGroup.children.length - 1; i >= 0; i--) {
    const c = astroGroup.children[i];
    if (c.userData.isConstellation) {
      astroGroup.remove(c);
      if (c.geometry) c.geometry.dispose();
      if (c.material) c.material.dispose();
    }
  }

  const groups = new Map();
  for (const a of astros) {
    if (a.type !== 'star' || a.altitude <= 0) continue;
    const c = a.constellation;
    const cid = c && (c.id || c.name);
    if (!cid) continue;
    if (!groups.has(cid)) {
      groups.set(cid, { name: (c && c.name) || cid, stars: [] });
    }
    groups.get(cid).stars.push(a);
  }

  const linePositions = [];
  for (const group of groups.values()) {
    const stars = group.stars;
    if (stars.length < 2) continue;

    const pts = stars.map((s) => sphericalToCartesian(s.altitude, s.azimuth, 1));
    const inTree = new Set([0]);
    while (inTree.size < stars.length) {
      let best = null;
      for (const i of inTree) {
        for (let j = 0; j < stars.length; j++) {
          if (inTree.has(j)) continue;
          const ang = Math.acos(clamp(pts[i].dot(pts[j]), -1, 1));
          if (!best || ang < best.ang) best = { i, j, ang };
        }
      }
      if (!best) break;
      inTree.add(best.j);
      const p1 = sphericalToCartesian(stars[best.i].altitude, stars[best.i].azimuth);
      const p2 = sphericalToCartesian(stars[best.j].altitude, stars[best.j].azimuth);
      linePositions.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
    }

    // Centroide de las estrellas visibles (dirección media normalizada)
    let cx = 0, cy = 0, cz = 0;
    for (const p of pts) { cx += p.x; cy += p.y; cz += p.z; }
    const len = Math.hypot(cx, cy, cz);
    if (len > 1e-6) {
      const label = createTextSprite(group.name, '#7fa6d9');
      setSpriteBase(label, 26, 6.5, 1);
      label.material.opacity = 0.65;
      label.userData.isConstellation = true;
      label.position.copy(new THREE.Vector3(cx / len, cy / len, cz / len)
        .multiplyScalar(SKY_RADIUS + 1));
      astroGroup.add(label);
    }
  }

  if (linePositions.length) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(linePositions, 3));
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
      color: 0x3d5f8a, transparent: true, opacity: 0.35, depthTest: false
    }));
    lines.userData.isConstellation = true;
    astroGroup.add(lines);
  }
}

// ---------------------------------------------------------------------
// FASE LUNAR (textura y datos)
// ---------------------------------------------------------------------
function findByName(name) {
  return currentAstros.find((a) => a.name === name) || null;
}

function moonPhaseNow() {
  const sun = findByName('Sun'), moon = findByName('Moon');
  if (!sun || !moon || !lastCoords) return null;
  return moonPhase(
    { alt: sun.altitude, az: sun.azimuth },
    { alt: moon.altitude, az: moon.azimuth },
    lastCoords.lat, lastCoords.lon, daysFromJ2000(Date.now())
  );
}

/** Redibuja la textura de la Luna si la iluminación cambió perceptiblemente. */
function refreshMoonPhase() {
  const ph = moonPhaseNow();
  if (!moonSprite) return;
  if (ph) moonSprite.userData.phase = ph;
  if (moonSprite.userData.phase) {
    const k = moonSprite.userData.phase.illum;
    const old = moonSprite.material.map;
    moonSprite.material.map = createMoonTexture(k);
    moonSprite.material.needsUpdate = true;
    if (old) old.dispose();
  }
}

// ---------------------------------------------------------------------
// UBICACIÓN
// Usa el plugin nativo @capacitor/geolocation (permisos runtime de Android)
// y cae a navigator.geolocation en navegador. Siempre con tiempo límite
// para que la app nunca quede colgada en "Buscando tu ubicación…".
// ---------------------------------------------------------------------
function isUnimplemented(err) {
  const msg = String((err && err.message) || err || '');
  return /not implemented|unimplemented|unavailable|not available|not found|bridge-unavailable/i.test(msg);
}

function withTimeout(promise, ms, message) {
  let timer;
  const limit = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms);
  });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

function browserGeolocation() {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) {
      reject(new Error('Este dispositivo no soporta geolocalización.'));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      (err) => {
        const messages = {
          1: 'Permiso de ubicación denegado. Activalo en los ajustes de la app e intentalo de nuevo.',
          2: 'No se pudo determinar tu ubicación. Revisá que el GPS esté activado.',
          3: 'Se agotó el tiempo esperando la ubicación.'
        };
        reject(new Error(messages[err.code] || 'Error desconocido de ubicación.'));
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
    );
  });
}

async function getLocation() {
  const bridge = capBridge();

  const attempt = (async () => {
    if (!bridge) return browserGeolocation();

    let perm = null;
    try {
      perm = await callNative('Geolocation', 'requestPermissions');
    } catch (e) {
      // APK viejo sin el plugin nativo: probamos el geolocalizador del WebView.
      if (isUnimplemented(e)) return browserGeolocation();
      throw e;
    }
    if (perm && perm.location && perm.location !== 'granted') {
      throw new Error('Permiso de ubicación denegado. Activalo en los ajustes de la app e intentalo de nuevo.');
    }

    let pos;
    try {
      pos = await callNative('Geolocation', 'getCurrentPosition', {
        enableHighAccuracy: true,
        timeout: 12000,
        maximumAge: 60000
      });
    } catch (e) {
      if (isUnimplemented(e)) return browserGeolocation();
      throw e;
    }
    return { lat: pos.coords.latitude, lon: pos.coords.longitude };
  })();

  try {
    return await withTimeout(attempt, 30000, 'Se agotó el tiempo esperando la ubicación.');
  } catch (e) {
    const msg = String((e && e.message) || e);
    if (/denied|denegado|permission/i.test(msg)) {
      throw new Error('Permiso de ubicación denegado. Activalo en los ajustes de la app e intentalo de nuevo.');
    }
    if (/timeout|timed out|in time|agotó/i.test(msg)) {
      throw new Error('Se agotó el tiempo esperando la ubicación. Revisá que el GPS esté activado y volvé a intentar.');
    }
    throw new Error(msg || 'No se pudo determinar tu ubicación. Revisá que el GPS esté activado.');
  }
}

// ---------------------------------------------------------------------
// DATOS DEL CIELO: un solo GET al JSON de GitHub (0 requests a AstronomyAPI)
// Si el fetch falla, se reutiliza el último JSON descargado (caché local)
// y las posiciones alt/az se recalculan para la hora y el lugar actuales.
// ---------------------------------------------------------------------
const OFFLINE_KEY = 'nebula.lastEphemeris';

function saveRawCache(data) {
  try {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify({ ts: Date.now(), data }));
  } catch (e) { /* sin almacenamiento */ }
}

function loadRawCache() {
  try {
    const o = JSON.parse(localStorage.getItem(OFFLINE_KEY) || 'null');
    if (!o || !o.data || typeof o.data !== 'object') return null;
    return o;
  } catch (e) { return null; }
}

/** fetch con AbortController: evita quedar colgado si la red no responde. */
async function fetchWithTimeout(url, options, ms) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Devuelve { astros, source, cacheTs }.
 * source = 'github' (descarga nueva o caché de 5 min) | 'offline' (último fetch guardado).
 * Lanza error solo si no hay red y tampoco existe un fetch anterior guardado.
 */
async function fetchAstros(lat, lon) {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  if (apiCache && apiCache.key === key && Date.now() - apiCache.timestamp < CACHE_TTL_MS) {
    return apiCache.result;
  }

  // 1) Leer el JSON de GitHub (datos precalculados por el bot)
  try {
    const result = await fetchFromGitHubJSON(lat, lon);
    if (result && result.astros && result.astros.length) {
      apiCache = { key, timestamp: Date.now(), result };
      return result;
    }
  } catch (e) {
    console.warn('GitHub JSON no disponible:', e.message);
  }

  // 2) Respaldo permitido: usar el último fetch que haya funcionado
  const cached = loadRawCache();
  if (cached && cached.data) {
    const astros = convertEphemerisToLocal(cached.data, lat, lon);
    if (astros && astros.length) {
      console.log('Usando el último JSON descargado (offline)');
      const result = { astros, source: 'offline', cacheTs: cached.ts };
      apiCache = { key, timestamp: Date.now(), result };
      return result;
    }
  }

  throw new Error('No se pudo obtener datos del cielo. Revisá tu conexión.');
}

/** Lee nebula-astro.json desde GitHub Raw y convierte RA/Dec -> alt/az local */
async function fetchFromGitHubJSON(lat, lon) {
  if (!GITHUB_RAW_URL || GITHUB_RAW_URL.includes('TU_USUARIO')) {
    throw new Error('GITHUB_RAW_URL no configurada');
  }

  // Cache local del JSON de GitHub (5 min)
  if (githubCache && Date.now() - githubCache.timestamp < 5 * 60 * 1000) {
    const astros = convertEphemerisToLocal(githubCache.data, lat, lon);
    return astros ? { astros, source: 'github' } : null;
  }

  const res = await fetchWithTimeout(GITHUB_RAW_URL, { cache: 'no-store' }, 12000);
  if (!res.ok) throw new Error(`GitHub HTTP ${res.status}`);

  const data = await res.json();
  const astros = convertEphemerisToLocal(data, lat, lon);
  if (!astros) return null;

  githubCache = { data, timestamp: Date.now() };
  saveRawCache(data);
  return { astros, source: 'github' };
}

let githubCache = null;

function finiteOrNull(v) {
  const n = toNumber(v);
  return Number.isFinite(n) ? n : null;
}

/** Crea un astro local calculando alt/az con equatorialToHorizontal. */
function astroFromEquatorial(entry, name, type, lat, lon, d, extra = {}) {
  if (!entry || !Number.isFinite(entry.ra) || !Number.isFinite(entry.dec)) return null;
  let ra = entry.ra, dec = entry.dec;
  if (entry.epoch === 'J2000') {
    const prec = precessTo(d, ra, dec);
    ra = prec.ra; dec = prec.dec;
  }
  const h = equatorialToHorizontal(ra, dec, lat, lon, d);
  return {
    name,
    label: extra.label || entry.label || null,
    type,
    ra: entry.ra,
    dec: entry.dec,
    epoch: entry.epoch || 'of-date',
    altitude: h.alt,
    azimuth: h.az,
    magnitude: finiteOrNull(entry.magnitude),
    color: entry.color || null,
    distanceAU: finiteOrNull(entry.distanceAU),
    constellation: entry.constellation || null,
    source: entry.source || 'github'
  };
}

/** Convierte los datos ecuatoriales del JSON a alt/az local */
function convertEphemerisToLocal(data, lat, lon) {
  if (!data || typeof data !== 'object') return null;

  const now = Date.now();
  const d = daysFromJ2000(now);
  const out = [];

  // 1) Cuerpos del sistema solar (Sol, Luna, planetas)
  for (const [name, body] of Object.entries(data.bodies || {})) {
    let entry = null;
    if (body.equatorial && Number.isFinite(body.equatorial.ra) && Number.isFinite(body.equatorial.dec)) {
      entry = {
        ra: body.equatorial.ra,
        dec: body.equatorial.dec,
        epoch: body.epoch || 'of-date',
        magnitude: body.magnitude,
        distanceAU: body.distanceAU,
        source: 'AstronomyAPI /positions'
      };
    } else if (body.horizontalGreenwich &&
      Number.isFinite(body.horizontalGreenwich.alt) &&
      Number.isFinite(body.horizontalGreenwich.az)) {
      // Respaldo: pasar horizontal de Greenwich a equatorial y de ahí a local
      const eq = horizontalToEquatorial(
        body.horizontalGreenwich.alt, body.horizontalGreenwich.az, 0, 0, d);
      if (eq) {
        entry = {
          ra: eq.ra, dec: eq.dec, epoch: 'of-date',
          magnitude: body.magnitude, distanceAU: body.distanceAU,
          source: 'AstronomyAPI /positions'
        };
      }
    }
    const astro = astroFromEquatorial(entry, name, bodyType(name), lat, lon, d);
    if (astro) out.push(astro);
  }

  // 2) Estrellas y objetos de cielo profundo (/search)
  const objects = (data.objects && data.objects.data) ||
    (data.stars && data.stars.data) || {};
  for (const [key, obj] of Object.entries(objects)) {
    const type = obj.type === 'dso' ? 'dso' : 'star';
    const label = obj.label || null;
    const astro = astroFromEquatorial(obj, key, type, lat, lon, d, { label });
    if (astro) out.push(astro);
  }

  return out.length ? out : null;
}

// ---------------------------------------------------------------------
// SENSORES: OrientationSensor -> absolute -> normal (cadena robusta)
// ---------------------------------------------------------------------

/**
 * Puerta de estabilización: evita fijar el rumbo inicial con la primera
 * lectura (el magnetómetro/giroscopio puede tardar en asentarse o entregar
 * un valor transitorio). Acepta cuando varias lecturas cercanas coinciden.
 */
function createStabilityGate() {
  const start = performance.now();
  const yaws = [];
  const dir = new THREE.Vector3();
  const yawOf = (q) => {
    dir.set(0, 0, -1).applyQuaternion(q);
    return norm360(THREE.MathUtils.radToDeg(Math.atan2(dir.x, -dir.z)));
  };
  return (q) => {
    yaws.push(yawOf(q));
    if (yaws.length > 8) yaws.shift();
    const elapsed = performance.now() - start;
    if (yaws.length >= 4 && elapsed >= 250) {
      const ref = yaws[yaws.length - 1];
      if (yaws.every((y) => Math.abs(normalize180(y - ref)) <= 10)) return true;
    }
    // Si el teléfono se está moviendo, no rechazamos la fuente: tras 1.5 s
    // aceptamos la última lectura para no quedar colgados en "Iniciando sensores".
    return elapsed >= 1500 && yaws.length >= 2;
  };
}

async function initSensors() {
  if ('AbsoluteOrientationSensor' in window) {
    try {
      await startGenericSensor();
      activeSensorName = 'OrientationSensor';
      sensorIsAbsolute = true;
      return;
    } catch (e) {
      console.warn('AbsoluteOrientationSensor no disponible, usando fallback:', e);
    }
  }
  const chain = [];
  if ('ondeviceorientationabsolute' in window) chain.push('deviceorientationabsolute');
  chain.push('deviceorientation');

  let lastErr = null;
  for (const evName of chain) {
    try {
      const absolute = await startDeviceOrientation(evName);
      activeSensorName = evName;
      sensorIsAbsolute = !!absolute;
      return;
    } catch (e) { lastErr = e; }
  }
  throw new Error((lastErr && lastErr.message) ||
    'No se pudo acceder a los sensores de orientación del dispositivo.');
}

async function startGenericSensor() {
  for (const name of ['accelerometer', 'gyroscope', 'magnetometer']) {
    try {
      const status = await navigator.permissions.query({ name });
      if (status.state === 'denied') throw new Error(`Permiso denegado para ${name}.`);
    } catch (e) {
      if (e.message && e.message.startsWith('Permiso denegado')) throw e;
      // algunos WebViews no reconocen estos nombres: se ignora
    }
  }

  return new Promise((resolve, reject) => {
    const sensor = new AbsoluteOrientationSensor({ frequency: 60 });
    const settled = createStabilityGate();
    let gotReading = false;

    sensor.addEventListener('reading', () => {
      if (!sensor.quaternion) return;
      // Sensor (ENU) -> mundo Three.js + compensación de pantalla.
      const qSensor = new THREE.Quaternion().fromArray(sensor.quaternion);
      const q = Q_ENU_TO_THREE.clone().multiply(qSensor).multiply(getScreenQuaternion());
      if (!gotReading) {
        if (!settled(q)) return;
        gotReading = true;
        resolve();
      }
      applyTargetQuaternion(q);
    });

    sensor.addEventListener('error', (event) => {
      const err = event.error || new Error('Error desconocido del sensor.');
      if (!gotReading) reject(err);
      else showToast(`Falló el sensor de orientación: ${err.message}`);
    });

    sensor.start();
    setTimeout(() => {
      if (!gotReading) {
        try { sensor.stop(); } catch (_) { /* nada */ }
        reject(new Error('El sensor no entregó lecturas.'));
      }
    }, 3500);
  });
}

function startDeviceOrientation(eventName) {
  return new Promise((resolve, reject) => {
    let gotReading = false;
    let isAbsolute = false;
    const euler = new THREE.Euler();
    const settled = createStabilityGate();

    const handler = (e) => {
      const compass = Number.isFinite(e.webkitCompassHeading) ? e.webkitCompassHeading : null;
      let alpha = e.alpha;
      if (compass != null) alpha = norm360(360 - compass); // iOS: heading horario
      if (alpha == null || e.beta == null || e.gamma == null) return;

      const abs = eventName === 'deviceorientationabsolute' || e.absolute === true || compass != null;
      if (abs) isAbsolute = true;
      euler.set(
        THREE.MathUtils.degToRad(e.beta),
        THREE.MathUtils.degToRad(alpha),
        -THREE.MathUtils.degToRad(e.gamma),
        'YXZ'
      );
      const q = new THREE.Quaternion()
        .setFromEuler(euler)
        .multiply(Q_ENU_TO_THREE)
        .multiply(getScreenQuaternion());
      if (!gotReading) {
        if (!settled(q)) return;
        gotReading = true;
        resolve(isAbsolute);
      }
      applyTargetQuaternion(q);
    };

    window.addEventListener(eventName, handler, true);
    setTimeout(() => {
      if (!gotReading) {
        window.removeEventListener(eventName, handler, true);
        reject(new Error(`El evento ${eventName} no entregó lecturas.`));
      }
    }, 3500);
  });
}

// ---------------------------------------------------------------------
// SELECCIÓN, FICHA Y LISTA DE ASTROS
// ---------------------------------------------------------------------
const TAG_ES = { sun: 'Sol', moon: 'Satélite', planet: 'Planeta', star: 'Estrella', dso: 'C. prof.' };

/** Astro más cercano al toque (proyección en pantalla, radio ~38 px). */
function pickAstroAt(px, py) {
  const w = window.innerWidth, h = window.innerHeight;
  const v = new THREE.Vector3();
  const dirTmp = new THREE.Vector3();
  const fwd = camera.getWorldDirection(new THREE.Vector3());
  const vis = (a) => a.altitude > 0 || showBelow || a.type === 'sun' || a.name === selectedName;

  let best = null, bestD = 38;
  for (const a of currentAstros) {
    if (!vis(a)) continue;
    v.copy(sphericalToCartesian(a.altitude, a.azimuth));
    dirTmp.copy(v).sub(camera.position);
    if (dirTmp.dot(fwd) <= 0) continue;      // detrás de la cámara
    v.project(camera);
    if (v.x < -1.15 || v.x > 1.15 || v.y < -1.15 || v.y > 1.15) continue;
    const sx = ((v.x + 1) / 2) * w;
    const sy = ((1 - v.y) / 2) * h;
    const d = Math.hypot(sx - px, sy - py);
    if (d < bestD) { bestD = d; best = a; }
  }
  return best;
}

function selectBody(body, openCard = true) {
  selectedName = body.name;
  const size = dotSizeFor(body) * 2.1 + 4;
  setSpriteBase(selectedRing, size, size, 0.75);
  selectedRing.visible = true;
  selectedRing.position.copy(sphericalToCartesian(body.altitude, body.azimuth));
  if (openCard) showInfoCard(body);
  updateSpriteScales();
}

function deselectBody() {
  selectedName = null;
  selectedRing.visible = false;
  infoCardEl.classList.add('hidden');
  hideAstroPointer();
}

function infoCell(label, value) {
  return `<div class="cell"><b>${label}</b>${value}</div>`;
}

function magText(a) {
  // Solo magnitud real provista por la fuente; si no hay, se muestra "—".
  return Number.isFinite(a.magnitude) ? a.magnitude.toFixed(1) : '—';
}

function distText(a) {
  // Solo distancia real de la API (cuerpos del sistema solar, en UA).
  return Number.isFinite(a.distanceAU) ? `${a.distanceAU.toFixed(2)} UA` : '—';
}

function showInfoCard(a) {
  const color = bodyColor(a);
  infoDotEl.style.background = color;
  infoDotEl.style.color = color;
  infoNameEl.textContent = displayName(a);
  infoTypeEl.textContent = TYPE_LABEL_ES[a.type] || '';

  infoGridEl.innerHTML =
    infoCell('Altitud', `${a.altitude >= 0 ? '+' : '−'}${Math.abs(a.altitude).toFixed(0)}°`) +
    infoCell('Azimut', `${a.azimuth.toFixed(0)}° ${cardinalOf(a.azimuth)}`) +
    infoCell('Magnitud', magText(a)) +
    infoCell('Distancia', distText(a)) +
    (a.constellation && a.constellation.name
      ? infoCell('Constelación', a.constellation.name)
      : '');

  let note = '';
  if (a.altitude < 0) {
    note = 'Bajo el horizonte en este momento (no visible).';
  } else if (a.type === 'moon') {
    const ph = moonPhaseNow();
    if (ph) {
      note = `Luna ${ph.waxing ? 'creciente' : 'menguante'} · ` +
        `${Math.round(ph.illum * 100)} % iluminada.`;
    }
  } else if (a.type === 'dso') {
    note = 'Objeto difuso: se observa mejor con binoculares o telescopio.';
  } else if (a.type === 'sun') {
    note = '⚠ Nunca mires directamente al Sol: esta ficha es solo de consulta.';
  }
  infoNoteEl.textContent = note;
  infoNoteEl.classList.toggle('hidden', !note);
  infoCardEl.classList.remove('hidden');
}

function normalizeSearch(text) {
  return String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

function renderListSheet() {
  const q = normalizeSearch(listSearchEl.value);
  const sorted = [...currentAstros]
    .sort((x, y) => y.altitude - x.altitude)
    .filter((a) => !q ||
      normalizeSearch(displayName(a)).includes(q) ||
      normalizeSearch(a.name).includes(q));

  listBodyEl.innerHTML = '';
  if (!sorted.length) {
    const empty = document.createElement('div');
    empty.className = 'list-empty';
    empty.textContent = 'No encontré astros con ese nombre.';
    listBodyEl.appendChild(empty);
    return;
  }

  sorted.forEach((a) => {
    const b = document.createElement('button');
    b.className = 'list-item' + (a.altitude < 0 ? ' below' : '');
    b.innerHTML =
      `<span class="li-dot" style="background:${bodyColor(a)}"></span>` +
      `<span class="li-name">${displayName(a)}</span>` +
      `<span class="li-tag">${TAG_ES[a.type]}</span>` +
      `<span class="li-alt">${a.altitude.toFixed(0)}° · ${cardinalOf(a.azimuth)}</span>`;
    b.addEventListener('click', () => {
      listSheetEl.classList.add('hidden');
      selectBody(a, true);
    });
    listBodyEl.appendChild(b);
  });
}

function showListSheet() {
  listSearchEl.value = '';
  renderListSheet();
  listSheetEl.classList.remove('hidden');
}

/**
 * Señalador con flecha hacia el astro seleccionado. Se muestra en un anillo
 * alrededor del centro de la pantalla cuando el astro queda fuera de la vista
 * (o detrás del teléfono); si ya está en pantalla se oculta.
 */
function hideAstroPointer() {
  astroPointerEl.classList.add('hidden');
}

function updateAstroPointer() {
  if (!selectedName || calibActive || !camera || !listSheetEl.classList.contains('hidden')) {
    hideAstroPointer();
    return;
  }
  const a = currentAstros.find((x) => x.name === selectedName);
  if (!a) {
    hideAstroPointer();
    return;
  }

  // Dirección del astro en coordenadas de la cámara (x derecha, y arriba, -z al frente)
  const dir = sphericalToCartesian(a.altitude, a.azimuth, 1);
  dir.applyQuaternion(camera.quaternion.clone().invert());

  if (dir.z < -0.05) {
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    const nx = dir.x / (-dir.z) / (tanHalf * camera.aspect);
    const ny = dir.y / (-dir.z) / tanHalf;
    if (Math.abs(nx) <= 0.9 && Math.abs(ny) <= 0.85) {
      hideAstroPointer();
      return;
    }
  }

  let dx, dy;
  if (dir.z < -0.05) {
    dx = dir.x;
    dy = dir.y;
  } else {
    // Detrás del teléfono: indicamos hacia qué lado girar y si está más arriba o abajo
    const aim = cameraAimAngles();
    const dAz = normalize180(a.azimuth - aim.az);
    const turn = Math.sin(THREE.MathUtils.degToRad(dAz));
    dx = Math.abs(turn) > 0.08 ? turn : (dAz >= 0 ? 1 : -1);
    dy = Math.abs(dir.y) > 0.25 ? dir.y : 0;
  }
  const len = Math.hypot(dx, dy);
  if (len < 1e-4) { dx = 1; dy = 0; } else { dx /= len; dy /= len; }

  const w = window.innerWidth, h = window.innerHeight;
  const top = 68;
  const bottom = Math.max(top + 120, h - 178);
  const cx = w / 2;
  const cy = (top + bottom) / 2;
  const rx = Math.max(40, Math.min(w / 2 - 44, 150));
  const ry = Math.max(24, (bottom - top) / 2 - 34);

  astroPointerEl.style.left = `${cx + dx * rx}px`;
  astroPointerEl.style.top = `${cy - dy * ry}px`;
  astroPointerBadgeEl.style.color = bodyColor(a);
  astroPointerArrowEl.style.transform =
    `rotate(${THREE.MathUtils.radToDeg(Math.atan2(-dy, dx))}deg)`;
  astroPointerLabelEl.textContent =
    displayName(a) + (a.altitude < 0 ? ' · bajo horizonte' : '');
  astroPointerEl.classList.remove('hidden');
}

// ---------------------------------------------------------------------
// animate()
// ---------------------------------------------------------------------
const camRight = new THREE.Vector3();
const camUp = new THREE.Vector3();

function animate() {
  requestAnimationFrame(animate);

  // Suavizado para atenuar el temblor del magnetómetro
  if (hasFirstReading) {
    camera.quaternion.slerp(targetQuaternion, SLERP_FACTOR);
  }

  // La parte iluminada de la Luna debe mirar hacia el Sol en pantalla
  if (moonSprite && moonSprite.userData.sunDir) {
    camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
    camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const d = moonSprite.userData.sunDir;
    moonSprite.material.rotation = Math.atan2(d.dot(camUp), d.dot(camRight));
  }

  if (calibActive) calibTick();

  updateAstroPointer();

  renderer.render(scene, camera);
}

// ---------------------------------------------------------------------
// ACTUALIZACIONES PERIÓDICAS
// ---------------------------------------------------------------------
/** Cada ~5 min: reintenta el JSON de GitHub (0 requests a AstronomyAPI). */
function scheduleRefresh() {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(async () => {
    if (!lastCoords) return;
    try {
      const res = await fetchAstros(lastCoords.lat, lastCoords.lon);
      currentAstros = res.astros;
      createAstroObjects(currentAstros, lastCoords.lat);
      updateHud();
    } catch (e) {
      console.warn('No se pudo actualizar:', e);
    }
  }, CACHE_TTL_MS + 1000);
}

/** Cada 1 min: recalcula alt/az de todos los astros (paso del tiempo sidéreo). */
function scheduleLocalRefresh() {
  if (localTimer) clearInterval(localTimer);
  localTimer = setInterval(() => {
    if (!lastCoords) return;
    refreshLocalSky(true);
    buildSkyBackground();
    refreshMoonPhase();
    updateHud();
    if (!listSheetEl.classList.contains('hidden')) renderListSheet();
  }, 60 * 1000);
}

// ---------------------------------------------------------------------
// ARRANQUE
// ---------------------------------------------------------------------
async function main() {
  showLoading();
  try {
    if (!renderer) initThreeJS();

    setLoadingMsg('Buscando tu ubicación…');
    lastCoords = await getLocation();

    setLoadingMsg('Consultando efemérides…');
    const data = await fetchAstros(lastCoords.lat, lastCoords.lon);
    currentAstros = data.astros;
    if (data.source === 'offline' && data.cacheTs) {
      const mins = Math.max(1, Math.round((Date.now() - data.cacheTs) / 60000));
      showToast(`Sin conexión: usando los últimos datos descargados (hace ${mins} min). Calibrá el rumbo si hace falta.`, 5000);
    }
    createAstroObjects(currentAstros, lastCoords.lat);
    buildSkyBackground();

    setLoadingMsg('Iniciando sensores…');
    sensorIsAbsolute = false;
    try {
      await initSensors();
    } catch (e) {
      console.warn('Sensores no disponibles:', e);
      activeSensorName = 'sin sensores';
      sensorIsAbsolute = false;
      hasFirstReading = true; // cámara fija apuntando al norte
      showToast('No hay sensores de orientación: la vista queda fija hacia el norte.', 4200);
    }

    // El ajuste guardado depende del tipo de brújula (absoluta o relativa):
    // se restaura recién ahora que sabemos cuál se está usando.
    restoreCalibration(lastCoords.lat, lastCoords.lon, sensorIsAbsolute);

    // El slider de ajuste fino arranca siempre en 0 (recorte de esta sesión).
    fineAdjustBarEl.classList.remove('hidden');
    setFineAdjustUi(0);

    splashHide();
    controlsEl.classList.remove('hidden');
    zoomEl.classList.remove('hidden');
    updateHud();
    if (activeSensorName !== 'sin sensores' && !sensorIsAbsolute) {
      showToast('Rumbo relativo: este dispositivo no dio una brújula absoluta. Usá Calibrar con un astro para orientar el norte.', 6000);
    }

    if (!animating) {
      animating = true;
      animate();
    }
    scheduleRefresh();
    scheduleLocalRefresh();
  } catch (err) {
    console.error(err);
    showError(err.message || 'Error inesperado.');
  }
}

retryBtn.addEventListener('click', main);
main();
