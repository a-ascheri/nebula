# Contexto del proyecto Nebula

## Qué es

**Nebula** es una app móvil tipo SkyView/planetario: muestra el cielo en tiempo
real según la ubicación y los sensores del teléfono. Este repositorio contiene
todo el proyecto:

- La app web/Android (HTML + CSS + JS vanilla con Three.js + Capacitor).
- El backend de datos: un GitHub Action consulta **AstronomyAPI v3** cada
  10 minutos y publica `nebula-astro.json`, que la app consume desde GitHub Raw
  para no gastar cuota de la API ni exponer credenciales.

El repo es público: todo lo que se commitea (incluido `nebula-astro.json`) es
visible para cualquiera. Los secretos `NEBULA_APP_ID` / `NEBULA_APP_SECRET`
viven solo en GitHub Secrets.

## Estructura

```text
www/                              App web (se sirve tal cual, sin empaquetador)
  index.html                      DOM: canvas 3D, splash, HUD, paneles, chips, sliders
  css/style.css                   Estilos de la UI (paneles, calibración, cámara, luz roja, etc.)
  css/splash.css                  Estilos de la intro/splash
  js/app.js                       Lógica principal (ES module, ~2000 líneas)
  js/sky-catalog.js               Matemática astronómica local (sin catálogos hardcodeados)
  js/splash.js                    Secuencia de la intro web (window.NebulaSplash)
  img/, manifest.json             Iconos webp y PWA
resources/                        Iconos/splash fuente (para @capacitor/assets)
android/                          Proyecto nativo Android generado por Capacitor
  app/src/main/java/com/nebula/MainActivity.java   Pantalla completa inmersiva
  app/src/main/AndroidManifest.xml                 Permisos: INTERNET, ubicación, cámara; portrait
capacitor.config.json             appId com.nebula, webDir www, CapacitorHttp habilitado
package.json                      Capacitor 8 (+ geolocation); script android:copy
tools/actualizar-nebula.js        Script Node.js que consulta la API y genera el JSON
tools/constelaciones-iau.js       Tabla de fronteras IAU (Roman 1987) para asignar constelación
nebula-astro.json                 Datos generados por el bot (no editar a mano)
.github/workflows/actualizar-nebula.yml  Workflow de actualización cada 10 min
AGENTS.md                         Este archivo
```

`node_modules/`, `android/app/src/main/assets/public/` y los artefactos de
build están en `.gitignore` (no se versionan).

## App web: arquitectura y flujo

- **Sin bundler**: `www/` se sirve directo al WebView/navegador. `app.js` es un
  ES module que importa Three.js desde un import map en `index.html`
  (`three@0.160.0` vía jsDelivr CDN, requiere internet) y `./sky-catalog.js`.
- **Bridge nativo**: no se puede importar `@capacitor/...` dentro de `app.js`
  (el navegador no resuelve esos nombres). Se usa `window.Capacitor.nativePromise`
  a través de `callNative(plugin, method, options)`; en navegador común cae a
  los fallbacks web.
- **Arranque (`main()`)**: muestra splash → pide ubicación → restaura
  calibración guardada → obtiene astros → calcula cielo local → inicia sensores
  → oculta splash (`window.NebulaSplash.hide()`) → loop `animate()`.
- **Ubicación (`getLocation()`)**: plugin nativo `Geolocation`
  (`requestPermissions` + `getCurrentPosition`) y fallback a
  `navigator.geolocation`; siempre con timeouts.
- **Datos del cielo (`fetchAstros(lat, lon)`)**:
  1. La app hace **0 requests a AstronomyAPI**: solo lee `nebula-astro.json`
     desde GitHub Raw (`fetchFromGitHubJSON()`, cache en memoria 5 min).
     Convierte RA/Dec a alt/az local con `equatorialToHorizontal` según lat/lon
     y hora actual (precesa a la fecha los objetos J2000 de `/search`).
  2. Si el fetch falla, usa el **último fetch guardado** en `localStorage`
     (`nebula.lastEphemeris`: el JSON crudo de la descarga anterior) y recalcula
     alt/az para la hora y el lugar actuales. No hay catálogo hardcodeado ni
     datos inventados; si nunca hubo fetch, muestra error.
  3. Magnitud, color y distancia salen del JSON: si la fuente no los provee,
     `magnitude`/`distanceAU` quedan `null` (la ficha muestra `—`) y el color es
     un genérico igual para todos (`GENERIC_COLOR`). No usar colores ni
     magnitudes hardcodeadas.
- **Matemática local (`sky-catalog.js`)**: solo funciones y etiquetas de UI:
  `daysFromJ2000`, `gmstDeg`, `precessTo`, `equatorialToHorizontal`,
  `horizontalToEquatorial`, `galacticToEquatorial`, `milkyWayPoints`,
  `eclipticLongitude`, `moonPhase`. No contiene catálogos de estrellas/DSO. No
  hay estrellas decorativas aleatorias: el fondo solo dibuja la Vía Láctea real
  (plano galáctico J2000 proyectado a alt/az local en dos capas suaves). Las
  posiciones se recalculan cada minuto (`scheduleLocalRefresh`) y el JSON se
  reintenta cada ~5 min (`scheduleRefresh`).
- **Sensores (`initSensors`)**: `AbsoluteOrientationSensor` →
  `deviceorientationabsolute` → `deviceorientation`; el cuaternión se pasa a
  Three.js (`Q_ENU_TO_THREE`, compensación de pantalla) con `slerp` para
  suavizar. Si no hay sensores, la cámara queda fija al norte.
- **Calibración de rumbo**: `headingCorrection` persistido en `localStorage`,
  afinado por objetivo (planetas/estrellas visibles) con mira, muestreo de
  estabilidad y tolerancias (`CALIB_*`), más slider de ajuste fino siempre
  visible.
- **Funciones de UI**: splash, cámara trasera como fondo (modo alineación),
  zoom por pinch/botones (`FOV` 15–110), trazado de arcos, astros bajo el
  horizonte, lista de astros, ficha de astro, toasts, modo luz roja y fase
  lunar dibujada en el sprite de la Luna. Las estrellas visibles se agrupan por
  `constellation.id` y se dibujan líneas tenues (árbol de expansión mínima,
  sin pares hardcodeados) más el nombre de la constelación en el centroide
  visible (`drawConstellations`).
- **Idioma de la UI y los textos**: español (incluye voseo argentino).

## Android / Capacitor

- Capacitor 8, `appId: com.nebula`, `webDir: www`, orientación portrait,
  `CapacitorHttp` habilitado.
- `MainActivity` extiende `BridgeActivity` y activa pantalla completa inmersiva.
- Flujo típico: `npm install` (si no hay `node_modules`) y
  `npm run android:copy` (`npx cap copy android`) para copiar `www/` al proyecto
  Android; el build nativo se hace con Gradle/Android Studio. Los assets
  copiados (`android/app/src/main/assets/public/`) no se versionan.
- El splash nativo está desactivado a propósito: la intro se dibuja en web
  (`www/js/splash.js` + `splash.css`).

## Backend de datos (workflow)

- **Disparo**: `schedule` cada 10 minutos (`*/10 * * * *`) y `workflow_dispatch`
  manual. Un push común a `main` **no** dispara el workflow.
- **Concurrencia**: grupo `actualizar-nebula`, sin cancelar corridas en curso.
- **Permisos**: `contents: write` para que el job pueda commitear.
- **Secretos**: `NEBULA_APP_ID` y `NEBULA_APP_SECRET` (auth básica contra
  AstronomyAPI). Nunca escribirlos, imprimirlos ni commitearlos. Si faltan, el
  script registra un error y termina con código 0 sin tocar el JSON.
- **Cuerpos**: `Sun`, `Moon`, `Mercury`, `Venus`, `Mars`, `Jupiter`, `Saturn`,
  `Uranus`, `Neptune`, `Pluto`.
- **Consulta cuerpos**: `GET https://api.astronomyapi.com/api/v3/positions`
  con `latitude=0`, `longitude=0`, `from`/`to` = instante UTC actual y
  `timezone=UTC` (sin `bodies` devuelve los 10). v3 entrega números y RA/Dec en
  marco J2000: guarda `rightAscension` (horas → grados), `declination`,
  `altitude`/`azimuth` (respaldo Greenwich), `magnitude` y `distance.au`.
- **Consulta objetos**: `GET https://api.astronomyapi.com/api/v3/search` con
  `matchType=fuzzy` para ~120 estrellas y DSOs (RA horas / Dec grados J2000).
  Solo busca los que faltan en el JSON previo (o `missing` con más de 24 h),
  espaciando 1,5 s por request (~40/min, debajo de 60/min). La primera corrida
  hace ~120 búsquedas; después, en régimen normal, no gasta cuota extra.
- **Constelaciones**: `/search` de v3 ya no devuelve la constelación; el bot la
  asigna localmente con `constelacionDe()` (`tools/constelaciones-iau.js`),
  usando la tabla oficial de fronteras IAU (Roman 1987) y precesando RA/Dec
  J2000 a B1875. No hay llamadas extra ni datos inventados.
- **Límites free**: 1.000 requests/día, 60/min; el bot hace ~144/día de cuerpos
  (10 posiciones = 1 request; v3 cuenta 1 por cada 500 posiciones) y las
  búsquedas son puntuales. Sin imágenes ni star journeys.
- **Publicación**: el workflow commitea `nebula-astro.json` solo si cambió, con
  mensaje `chore: actualizar efemérides Nebula [skip ci]`. Antes de pushear hace
  `git rebase -X ours --empty=drop origin/main`; si el rebase falla, lo aborta y
  no publica nada (gana la corrida más nueva).

## Contrato de `nebula-astro.json`

```jsonc
{
  "timestamp": "2026-12-30T17:14:37.853Z",   // ISO 8601 UTC de la consulta
  "source": "AstronomyAPI v3",
  "referenceLocation": { "latitude": 0, "longitude": 0 },
  "bodies": {
    "Sun": {
      "name": "Sun",
      "equatorial": { "ra": 279.90035413839155, "dec": -23.12276912620679 },
      "epoch": "J2000",
      "horizontalGreenwich": { "alt": 11.1, "az": 246.41 },
      "magnitude": -26.77762,
      "distanceAU": 0.98378
    }
  },
  "objects": {
    "timestamp": "2026-12-30T17:14:37.853Z",
    "source": "AstronomyAPI v3 /search",
    "data": {
      "Sirius": {
        "id": "Sirius", "name": "Sirius", "type": "star",
        "ra": 101.2875, "dec": -16.7161, "epoch": "J2000",
        "constellation": { "id": "cma", "name": "Canis Major" },
        "magnitude": null, "color": null, "distanceAU": null,
        "source": "AstronomyAPI v3 /search"
      },
      "M42": {
        "id": "M42", "name": "Orion Nebula", "type": "dso",
        "label": "Nebulosa de Orión",
        "ra": 83.85, "dec": -4.61, "epoch": "J2000",
        "constellation": { "id": "ori", "name": "Orion" },
        "magnitude": null, "color": null, "distanceAU": null
      },
      "AlgúnObjeto": { "missing": true, "attemptedAt": "..." }
    }
  }
}
```

- `ra`: grados, normalizado a `[0, 360)`; `dec`, `alt`, `az`: grados.
- Cuerpos y objetos se guardan en `epoch: "J2000"`; la app los precesa a la fecha
  con `precessTo()` antes de pasar a horizontal.
- Claves de `bodies`: nombres en inglés de los 10 cuerpos.
- `objects.data`: estrellas (`type: "star"`) y DSOs (`type: "dso"`); las
  entradas `missing: true` no tienen coordenadas y la app las ignora.
- La app prioriza `equatorial` y usa `horizontalGreenwich` solo como respaldo.
- Solo lo reescribe el bot; si se cambia el esquema, actualizar
  `convertEphemerisToLocal()` en `www/js/app.js`.

## Convenciones

- Idioma del repo: **español** en comentarios, logs, UI, nombres de archivo y
  commits.
- El historial tiene muchos commits automáticos del bot; no reescribir historia
  ni hacer force-push a `main`.
- Mantener `tools/actualizar-nebula.js` sin dependencias externas y compatible
  con Node 24.
- El script de datos sale siempre con código 0 incluso ante errores de API; los
  fallos se ven en los logs del workflow, no como job rojo.
- La app web no tiene build step ni dependencias npm en runtime: evitar agregar
  bundler o imports de paquetes en `www/js`.
- No commitear credenciales, tokens, `node_modules/` ni archivos generados.

## Verificación

```sh
# Sintaxis
node --check tools/actualizar-nebula.js
node --check www/js/splash.js
node --input-type=module --check < www/js/app.js
node --input-type=module --check < www/js/sky-catalog.js

# JSON de datos
node -e "JSON.parse(require('fs').readFileSync('nebula-astro.json','utf8'))"

# Probar la web en local (módulos ES requieren http, no file://)
python3 -m http.server 8000 -d www

# Workflow
gh run list -R a-ascheri/nebula -L 5
gh run view -R a-ascheri/nebula <run-id> --log
```

Ejecutar `node tools/actualizar-nebula.js` localmente sin los secretos
configurados es seguro: avisa que faltan y no modifica `nebula-astro.json`.
Para probar contra la API real harían falta credenciales y se sobrescribiría el
JSON local. En navegador de escritorio la app puede funcionar con ubicación y
datos, pero sensores/cámara/calibración están pensados para el teléfono.
