> Nota: tras la reorganización del proyecto (`src/main/...`), las referencias a `main.js:N` de este informe corresponden al código original. Los PoC ya apuntan a las rutas nuevas.

# Revisión 2 de los parches — Rs-Agent-Ai

**Fecha:** 2026-11-15 (segunda ronda de parches) · **Base:** `git diff` de `main.js`, `perms.js`, `tools.js`
**Método:** re-ejecución de los 13 PoC de `security/poc/` contra el código actual +
revisión del diff + `npm test` → **249 tests · 245 pass · 0 fail · 4 skip**.

---

## 1. Veredicto

**Los 15 hallazgos de la auditoría original están cerrados y verificados**, y cada uno
tiene test de regresión en `tests/security.test.js`. La segunda ronda ha cerrado
también los residuos que dejé en la revisión anterior (R-01, R-02, R-03, R-06, R-07,
R-08, R-09) y el vector H-07 en su parte de control de permisos.

Lo que queda son **4 cosas de baja severidad**, de las cuales dos son de
*consentimiento informado* (la app le dice al usuario una cosa y hace otra) y una es
un residuo de diseño del Betatester.

| Hallazgo | Estado | Verificación |
|---|---|---|
| H-01 escritura sin permiso | ✅ cerrado | PoC-04: los 8 payloads de escritura → `safe=false` |
| H-02 SSRF por redirección | ✅ cerrado | PoC-10: 302 a `127.0.0.1` y a `169.254.169.254` bloqueados |
| H-03 SSRF local/privado | ✅ cerrado | PoC-05: loopback, `localhost`, `::1`, 10/172.16/192.168 bloqueados |
| H-04 rutas bloqueadas en `run_command` | ✅ cerrado | PoC-03: `cat secrets/api.key` → `ask` |
| H-05 bypass por mayúsculas | ✅ cerrado | PoC-02: `Secrets/api.key` → `block` |
| H-06 DLL planting | ✅ cerrado | PoC-09: la DLL plantada **no** se carga; la real va a carpeta aleatoria |
| H-07 enganche CDP | 🟡 **control arreglado, falta transparencia** | `test_open` pide permiso **siempre**; el diálogo no dice a qué se conecta |
| H-08 autorización del Betatester | ✅ cerrado | TTL 10 min (`BT_TTL`), reset en `agent:stop` |
| H-09 `ws:set` amplio | ✅ cerrado | `validWorkspace()` en `ws:set`, `ws:pick` **y** `chats:open` |
| H-10 globs incoherentes | ✅ cerrado | PoC-07: motor único, `**/secrets/**` cubre la raíz, plantilla activa |
| H-11 bloqueo de comandos | ✅ cerrado | PoC-06: sufijos de ruta/URL también bloquean; `ls` no bloquea `lsof` |
| H-12 `key:set` | ✅ cerrado | PoC-01: sin excepciones, solo proveedores válidos |
| H-13 `read_file` sin filtro | ✅ cerrado | PoC-02: `guard()` en `read_file` y `list_dir` |
| H-14 `.agente/` | ✅ cerrado | test "H-14: .agente pide permiso incluso para leer" |
| R-01 `allowPrivate` sin DNS | ✅ cerrado | PoC-12: metadata por nombre DNS bloqueada **aunque** haya `allowPrivate` |
| R-02 plantilla débil | ✅ cerrado | PoC-07: `.env*`, `*.pem`, `*.key`, `id_rsa*`, `.npmrc`, `.pypirc`, `.aws/credentials`, `.ssh/**`, `secrets/**` |
| R-03 sufijos en bloqueos | ✅ cerrado | PoC-06 |
| R-04 `tooBroad` inconsistente | ✅ cerrado | `validWorkspace()` en las tres entradas |
| R-06 `ws:set` acepta ficheros | ✅ cerrado | PoC-08: ahora exige `isDirectory()` |
| R-07 `get-*` genérico | ✅ cerrado | allowlist `GET_CMDS` |
| R-08 `date -s` | ✅ cerrado | regex endurecida |
| R-09 ruta dentro de URL | ✅ cerrado | PoC-06/`check-residuos` |

### Lo que queda abierto

| # | Severidad | Hallazgo | Dónde |
|---|---|---|---|
| **O-01** | Baja | **El diálogo de `test_open` no dice a qué se conecta**: `bt.describe()` devuelve `Enganchar la ventana "undefined"` cuando el enganche es por puerto, y el renderer no muestra los argumentos (ni puerto, ni título, ni URL) | `betatester/index.js:29`, `renderer/renderer.js:847` |
| **O-02** | Baja | **Textos obsoletos**: la app sigue diciendo que el Betatester queda autorizado "hasta cerrar la app" cuando ahora caduca a los 10 min | `main.js:210`, `renderer/renderer.js:643` y `:852`, `doc/README.md:21` |
| **O-03** | Baja-Media | DNS rebinding (TOCTOU): `checkTarget()` resuelve el nombre y `fetch()` vuelve a resolverlo | `tools.js:182` vs `tools.js:202` |
| **O-04** | Info | Secretos en transcripciones (`chats/*.json`) y copias (`backups/`); `keys.json` en base64 sin keyring; `mode 0600` ignorado en Windows | `main.js:22-51`, `backup.js` |
| **O-05** | Info | Bugs menores: `patchChat`/`readKeys` sin control de concurrencia; el detector de bucles se elude cambiando un espacio en los args | `main.js:389`, `main.js:584` |

---

## 2. Parches concretos para lo que queda

### O-01 — transparencia del diálogo de `test_open`

Hoy el usuario aprueba "Enganchar la ventana "undefined"" sin saber el puerto ni la
página. Con `test_open` pidiendo permiso siempre, el control existe, pero **no es
informado**. Un agente con prompt injection podría engancharse al navegador con tu
sesión iniciada y la aprobación parecería inocua.

```js
// betatester/index.js
function describe(name, a = {}) {
  switch (name) {
    case 'test_open':
      if (a.attach && a.port) return `Enganchar el navegador del puerto ${a.port}`;
      if (a.attach) return `Enganchar la ventana "${a.title || '(sin título)'}"`;
      ...
  }
}
```
y en el renderer, mostrar los argumentos de la acción (port, title, url, command):

```js
// renderer/renderer.js -> testAct(ev)
const args = ev.args || {};
if (args.port) info.append(h('code', 'cmd', 'puerto ' + args.port));
if (args.title) info.append(h('code', 'cmd', args.title));
if (args.url)   info.append(h('code', 'cmd', args.url));
```
Ideal: listar los objetivos reales antes de conectar (`GET /json/list` → título + URL
de cada pestaña) y mostrarlos en el diálogo. `cdp.pickTarget()` ya existe; basta un
`cdp.listTargets(port)` síncrono-ish para el `previewFor`.

### O-02 — textos coherentes con la caducidad

```js
// main.js:210
'Controla el mouse y el teclado sobre la app. Al permitir, el Betatester queda autorizado 10 minutos (o hasta que pulses Detener).'
// renderer/renderer.js:643
'Permitir las acciones del Betatester durante 10 minutos'
// renderer/renderer.js:852
'Controla el mouse y el teclado sobre la app. Al pulsar "Permitir" se autorizan las acciones del Betatester durante 10 minutos.'
// doc/README.md:21
- Al pulsar "Permitir" se autoriza el Betatester durante 10 minutos (o hasta que pulses Detener).
```

### O-03 — DNS rebinding

`checkTarget()` resuelve el nombre y `fetch()` lo vuelve a resolver (TOCTOU clásico).
Para cerrarlo hay que fijar la IP resuelta y mandar el `Host` original:

```js
// tools.js: conectar al address resuelto, no al nombre
const { lookup } = require('dns');
const conn = (hostname, opts) => ({ ...opts, lookup: (h, o, cb) => {
  if (h === hostname) return cb(null, pinned.address, pinned.family);
  lookup(h, o, cb);
} });
```
Alternativa pragmática: resolver y comparar **dos veces** (antes y después del fetch)
y abortar si cambió — no es perfecto, pero corta el ataque más simple.

---

## 3. Notas sobre el parche (sin riesgo de regresión)

- **`tokPrefix` extiende el último bloque** cuando el token real lo prolonga con
  `.`/`:`/`/`/`\`. Efecto colateral aceptado: bloquear `cat` también bloquea
  `cat.txt`; bloquear `ls` **no** bloquea `lsof` ✓.
- **`cmdPaths` extrae la ruta de una URL** dentro del comando
  (`curl http://x/secrets/k` → `secrets/k`) ✓.
- **`GET_CMDS`** es una allowlist: `Get-ChildItem` sigue siendo de solo lectura, pero
  `get-cualquier-cosa.exe` ya no lo es. Si usas otros cmdlets de lectura, añádelos.
- **La plantilla ampliada** bloquea `**/.ssh/**` y `**/secrets/**`: si un proyecto
  tiene carpetas con esos nombres pero con contenido que sí quieres leer, desbloquéalas
  en `rutas.permitir` (mismo patrón) — el orden de reglas es: `bloquear` > `preguntar` >
  `permitir`, así que hay que quitar el patrón de `bloquear`, no añadirlo a `permitir`.
- **`validWorkspace()`** ahora rechaza la carpeta personal exacta y las del sistema.
  `ws:pick` con una de esas carpetas no da error visible: el diálogo simplemente no
  cambia de proyecto → conviene avisar ("elige una subcarpeta, no la carpeta personal").
- **`btGrant()`** renueva la caducidad en cada aprobación → el TTL es "10 min desde la
  última acción", no "10 min en total". Es el comportamiento razonable.
- **La comprobación de metadata hace un DNS lookup en cada `fetch_url`** (y en cada
  salto de redirección): ~1-5 ms, aceptable.

---

## 4. Cobertura de tests

`npm test` → **249 tests · 245 pass · 0 fail · 4 skip**.

Tests de regresión añadidos para cada hallazgo (en `tests/security.test.js`):
H-01, H-02 ×3, H-03 ×4, H-04, H-05, H-06, H-07, H-08, H-09, H-10 ×2, H-11, H-12,
H-13, H-14, R-01 ×2, R-02, R-03/R-09, R-07, R-08, B-01, B-03, B-07.

**Faltan** tests de regresión para: O-01 (texto del diálogo), O-02 (textos de la UI),
O-03 (DNS rebinding) y O-04/O-05 (bugs menores).

---

## 5. Cómo reproducir

```bash
node security/poc/run-all.js        # 13 PoC: solo queda O-01/O-02 marcado
node security/poc/check-residuos.js  # tabla rápida de cobertura de reglas
npm test                             # suite del repo
```


---

# Revisión 3 — hallazgos abiertos

| # | Estado | Qué se hizo |
|---|---|---|
| **O-01** | ✅ cerrado | `describe('test_open')` dice el puerto, la ventana y que podrá leer y controlar lo que muestre; nunca "undefined" (test en `robustez.test.js`) |
| **O-02** | ✅ cerrado | Los textos del renderer, del aviso del runner y el README dicen "10 minutos" |
| **O-03** | ✅ cerrado | `fetch_url` fija las direcciones validadas con un `lookup` propio (`pinnedFetch`); cada redirección se valida y se fija de nuevo |
| **O-04** | 🟡 mejorado | Sin keyring las claves se cifran con AES-256-GCM y una semilla local (antes base64). Sigue sin proteger frente a quien copie también la semilla. `mode 0600` se sigue ignorando en Windows |
| **O-05** | ✅ cerrado | Nombres temporales únicos en todas las escrituras atómicas; las lecturas de `keys`, `skills` y `mcp` conservan una copia del JSON dañado antes de sobrescribirlo |

Además: registro de errores (`core/log.js`), manejo de `uncaughtException`/`unhandledRejection`, instancia única y aviso de lectura de `oauth` en el registro.

## Revisión 4 — seguridad menor

| Tema | Estado |
|---|---|
| Permisos privados en Windows | ✅ `core/private.js`: `icacls` (solo el usuario actual) para `keys.json`, `mcp.json`, la semilla y la carpeta del registro; chmod 0600/0700 en Linux. Si no se pueden aplicar se anota en el registro |
| Claves antiguas sin keyring | ✅ `upgradeKeys()` pasa las claves en base64 al cifrado local al arrancar |
| `catch {}` vacíos | 🟡 76 → los que ocultaban fallos reales (JSON de chats, permisos, notificaciones, OAuth, vista previa de cambios, `registro.log`) ahora se anotan; el resto es limpieza de procesos o respaldo con valor por defecto |
| `permisos.json` dañado | ✅ `addCommand` ya no lo sobrescribe en silencio: guarda `permisos.json.corrupto-<fecha>` |
| Semilla local | ⚠️ sigue sin proteger frente a quien pueda leer la carpeta de datos del usuario |
