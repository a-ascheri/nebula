# Contexto del proyecto Nebula

## Qué es

Este repositorio es el backend de datos de la app **Nebula**. Un GitHub Action
consulta **AstronomyAPI v2** cada 10 minutos y publica las posiciones del Sol,
la Luna y los planetas en `nebula-astro.json`, para que la app las consuma sin
gastar cuota de la API ni exponer credenciales.

El repo es público: todo lo que se commitea (incluido `nebula-astro.json`) es
visible para cualquiera.

## Estructura

```text
.github/workflows/actualizar-nebula.yml  Workflow que actualiza los datos
tools/actualizar-nebula.js               Script Node.js que consulta la API y genera el JSON
nebula-astro.json                        Datos generados (único archivo que modifica el bot)
AGENTS.md                                Este archivo
```

No hay `package.json`, dependencias externas, build ni tests. El script usa
solo módulos nativos de Node (`fs`, `https`) en CommonJS y corre con Node 24.

## Cómo funciona

- **Disparo**: `schedule` cada 10 minutos (`*/10 * * * *`) y `workflow_dispatch`
  manual. Un push común a `main` **no** dispara el workflow.
- **Concurrencia**: grupo `actualizar-nebula`, sin cancelar corridas en curso.
- **Permisos**: `contents: write` para que el job pueda commitear.
- **Secretos**: `NEBULA_APP_ID` y `NEBULA_APP_SECRET` (GitHub Secrets, auth
  básica contra AstronomyAPI). Nunca escribirlos, imprimirlos ni commitearlos.
  Si faltan, el script registra un error y termina con código 0 sin tocar el
  JSON.
- **Cuerpos**: `Sun`, `Moon`, `Mercury`, `Venus`, `Mars`, `Jupiter`, `Saturn`,
  `Uranus`, `Neptune`, `Pluto`.
- **Consulta**: `GET https://api.astronomyapi.com/api/v2/bodies/positions` con
  `latitude=0`, `longitude=0`, `elevation=0` y fecha/hora UTC actuales.
- **Cálculo**: el script toma `alt`/`az` horizontales (Greenwich) y los
  convierte a `ra`/`dec` ecuatoriales con `daysFromJ2000`, `gmstDeg` y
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

- `ra`: grados, normalizado a `[0, 360)`.
- `dec`, `alt`: grados.
- `az`: grados.
- Las claves de `bodies` son los nombres en inglés de los 10 cuerpos.
- `nebula-astro.json` lo reescribe únicamente el bot; no editarlo a mano salvo
  que sea una corrección deliberada. Si se cambia el esquema, hay que coordinar
  con la app que lo consume.

## Convenciones

- Idioma del repo: **español** en comentarios, logs, nombres de archivo y
  commits.
- El historial está dominado por commits automáticos del bot; no reescribir
  historia ni hacer force-push a `main`.
- Mantener el script sin dependencias externas y compatible con Node 24.
- El script sale siempre con código 0 incluso ante errores de API; los fallos
  se ven en los logs del workflow, no como job rojo.
- No commitear credenciales, tokens ni archivos temporales.

## Verificación

```sh
node --check tools/actualizar-nebula.js
node -e "JSON.parse(require('fs').readFileSync('nebula-astro.json','utf8'))"
gh run list -R a-ascheri/nebula -L 5
gh run view -R a-ascheri/nebula <run-id> --log
```

Ejecutar `node tools/actualizar-nebula.js` localmente sin los secretos
configurados es seguro: avisa que faltan y no modifica `nebula-astro.json`.
Para probar contra la API real harían falta credenciales y se sobrescribiría el
JSON local.
