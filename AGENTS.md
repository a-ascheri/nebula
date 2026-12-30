# Contexto del proyecto Nebula

## Qué es

**Nebula** es una app móvil tipo SkyView/planetario: muestra el cielo en tiempo
real según la ubicación y los sensores del teléfono. Este repositorio contiene
todo el proyecto:

- La app web/Android (HTML + CSS + JS vanilla con Three.js + Capacitor).
- El backend de datos: un GitHub Action consulta **AstronomyAPI v2** cada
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
  js/sky-catalog.js               Catálogo local de estrellas/DSO + matemática astronómica
  js/splash.js                    Secuencia de la intro web (window.NebulaSplash)
  img/, manifest.json             Iconos webp y PWA
resources/                        Iconos/splash fuente (para @capacitor/assets)
android/                          Proyecto nativo Android generado por Capacitor
  app/src/main/java/com/nebula/MainActivity.java   Pantalla completa inmersiva
  app/src/main/AndroidManifest.xml                 Permisos: INTERNET, ubicación, cámara; portrait
capacitor.config.json             appId com.nebula, webDir www, CapacitorHttp habilitado
package.json                      Capacitor 8 (+ geolocation); script android:copy
tools/actualizar-nebula.js        Script Node.js que consulta la API y genera el JSON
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
  1. Caché en memoria 5 min y un respaldo provisorio en `localStorage`
     (`nebula.lastSky`, válido 1 h y para coordenadas cercanas) que se usa si
     todo lo demás falla. Guardar el último cielo como base para recalibrar sin
     conexión es una idea a futuro, no un requisito actual.
  2. `fetchFromGitHubJSON()`: lee `nebula-astro.json` desde
     `raw.githubusercontent.com/a-ascheri/nebula/refs/heads/main/` (cache 5 min)
     y convierte RA/Dec a alt/az local con `equatorialToHorizontal` según
     lat/lon y hora actual. Es la fuente principal.
  3. Fallback: AstronomyAPI directa con `APP_ID` / `APP_SECRET`. Esas variables
     **no están definidas en el cliente a propósito**: las credenciales viven
     solo en GitHub Secrets del workflow para no exponerlas en un repo público.
     No agregarlas a `app.js`; si el JSON de GitHub falla, el camino de API
     directa queda inerte y la app muestra error (o usa el respaldo local).
- **Catálogo local (`sky-catalog.js`)**: estrellas brillantes (`STARS`), objetos
  de cielo profundo (`DEEP_SKY`), nombres en español, y matemática:
  `daysFromJ2000`, `gmstDeg`, `precessTo`, `equatorialToHorizontal`,
  `horizontalToEquatorial`, `galacticToEquatorial`, `milkyWayPoints`,
  `eclipticLongitude`, `moonPhase`. No hay estrellas decorativas aleatorias: el
  fondo solo dibuja la Vía Láctea real (plano galáctico J2000 proyectado a
  alt/az local en dos capas suaves). Se recalcula cada minuto
  (`scheduleLocalRefresh`) y la API/JSON cada ~5 min (`scheduleRefresh`).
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
  lunar dibujada en el sprite de la Luna.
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
- **Consulta**: `GET https://api.astronomyapi.com/api/v2/bodies/positions` con
  `latitude=0`, `longitude=0`, `elevation=0` y fecha/hora UTC actuales.
- **Cálculo**: el script toma `alt`/`az` horizontales (Greenwich) y los convierte
  a `ra`/`dec` ecuatoriales con `daysFromJ2000`, `gmstDeg` y
  `horizontalToEquatorial`. Si la conversión falla, el cuerpo queda solo con
  `horizontalGreenwich`.
- **Publicación**: el workflow commitea `nebula-astro.json` solo si cambió, con
  mensaje `chore: actualizar efemérides Nebula [skip ci]`. Antes de pushear hace
  `git rebase -X ours --empty=drop origin/main`; si el rebase falla, lo aborta y
  no publica nada (gana la corrida más nueva).

## Contrato de `nebula-astro.json`

```jsonc
{
  "timestamp": "2026-12-30T17:14:37.853Z",   // ISO 8601 UTC de la consulta
  "source": "AstronomyAPI v2",
  "referenceLocation": { "latitude": 0, "longitude": 0 },
  "bodies": {
    "Sun": {
      "name": "Sun",
      "equatorial": { "ra": 279.90035413839155, "dec": -23.12276912620679 },
      "horizontalGreenwich": { "alt": 11.1, "az": 246.41 }
      // "distanceAU" opcional si la API devuelve la distancia
    }
  }
}
```

- `ra`: grados, normalizado a `[0, 360)`; `dec`, `alt`, `az`: grados.
- Claves de `bodies`: nombres en inglés de los 10 cuerpos.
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
