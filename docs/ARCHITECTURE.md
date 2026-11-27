# Arquitectura

Rs-Agent-Ai es una app Electron con dos procesos: el **principal** (`src/main`) ejecuta el agente y accede al sistema; el **renderer** (`src/renderer`) solo dibuja la interfaz y habla con el principal por IPC a través de `preload.js` (`contextIsolation` activo, sin `nodeIntegration`).

## Proceso principal (`src/main`)

| Carpeta | Responsabilidad |
|---|---|
| `main.js` | Arranque: registra los canales IPC, crea la ventana, inicia MCP y cierra todo al salir. |
| `core/` | `state.js` (estado compartido), `paths.js` (rutas), `storage.js` (cifrado y JSON atómico), `window.js` (ventana y `emit`), `notify.js` (avisos). |
| `ipc/` | Un módulo por dominio (`workspace`, `providers`, `chats`, `settings`, `mcp`, `notify`, `system`, `agent`). Solo validan la entrada y delegan en `services/` y `agent/`. `index.js` los registra. |
| `services/` | Lógica de datos sin UI: claves, chats, skills, agentes, precios, fondo, adjuntos, menciones y configuración MCP. |
| `agent/` | `runner.js` (bucle: modelo → permisos → herramienta → eventos), `providers.js` (clientes de cada modelo), `tools.js`, `perms.js`, `diff.js`, `backup.js`, `compact.js`, `extract.js`, `prompt.js`. |
| `mcp/` | `client.js` (JSON-RPC por stdio y HTTP), `oauth.js` (descubrimiento, registro dinámico, PKCE y renovación). |
| `betatester/` | Herramientas `test_*` para probar apps. Ver [`betatester.md`](betatester.md). |

### Razonamiento que se devuelve al proveedor

Algunos modelos exigen recibir de vuelta su razonamiento en los pasos siguientes de una tarea con herramientas (si no, responden 400). `agent/providers.js` lo captura del stream de cualquier proveedor compatible con OpenAI, lo guarda en el historial (`rt` en el mensaje; `extra` en cada llamada) y solo lo reenvía a la familia que lo usa: Gemini (`thought_signature` de cada llamada), OpenRouter (`reasoning_details`) y DeepSeek (`reasoning_content`). Se detecta por proveedor o por la URL, así que también funciona con una URL propia. Claude ya lo hace con los bloques `raw`.

### Flujo de un mensaje

1. El renderer llama `api.send(texto, opciones)` → canal `agent:send` (`ipc/agent.js`).
2. `agent/runner.js` arma el historial (adjuntos de `services/attachments.js`, menciones `#` de `services/mentions.js`) y llama al proveedor.
3. Por cada herramienta pedida decide si necesita aprobación (`perms.js`, reglas del proyecto, tipo de herramienta), emite `action` y espera `agent:approve`.
4. Ejecuta (`tools.js` o `mcp/client.js`), emite `action_done` y vuelve a llamar al modelo hasta que no haya más herramientas.
5. Guarda el chat (`services/chats.js`) y emite `done`.

## Renderer (`src/renderer`)

`index.html` carga los scripts de `js/` en orden; comparten el ámbito global (sin bundler). El orden está en el propio `index.html` y cada archivo empieza con un comentario que indica su función:

`core` → `messages` → `navigation` → `providers` → `projects` → `composer` → `status` → `autocomplete` → `actions` → `results-panel` → `chats` → `skills` → `agents` → `settings*` → `dialogs` → `tree` → `welcome` → `events` → `tutorial`.

`events.js` va al final: arranca la app y procesa los eventos del agente.

### Estilos

Cada estilo es un conjunto de variables CSS bajo `[data-style=<id>]` (con su versión `[data-theme=dark]` y clara) en `styles/app.css`, más `--rs` (escala de los bordes redondeados) y `--ui` (tipografía). La lista de estilos está en `STYLES` (`js/core.js`), se aplica al arrancar y se guarda en `localStorage` (`rs.style`). Para añadir uno: agregar su entrada en `STYLES` y sus tres bloques de CSS; el test de consistencia comprueba que la paleta esté completa.

## Datos del usuario

Se guardan en la carpeta de datos de la app (`agente-ia`): `keys.json` (cifrado), `chats/`, `skills.json`, `prices.json`, `agents/`, `mcp.json` (secretos cifrados), `oauth.json` (cifrado), `backups/` y `background/`.

## Pruebas

- `tests/unit`: módulos aislados (permisos, herramientas, proveedores, MCP, menciones, betatester…).
- `tests/integration`: coherencia entre `preload`, IPC y HTML, y revisiones estáticas de seguridad.
- `tests/e2e`: Electron real (se omite si no hay pantalla).
- `security/poc`: pruebas de concepto del informe de seguridad (`node security/poc/run-all.js`).
