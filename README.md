# Rs-Agent-Ai

<img width="1408" height="768" alt="Rs-Agent-Ai" src="https://github.com/user-attachments/assets/8fec088e-8b3b-4e57-a1fa-692aecd1e6da" />

Agente de IA de escritorio para **Windows y Linux**, multi-proveedor (Claude, ChatGPT, Gemini, DeepSeek, NVIDIA, OpenRouter y cualquier URL compatible con OpenAI).

## Uso

```bash
npm install
npm start          # ejecutar
npm test           # pruebas automáticas (en Linux: xvfb-run -a npm test)
npm run dist       # instalador para tu sistema (electron-builder)
```

## Funciones

- **Modos**: *Plan* (solo lectura), *Builder* (edita y ejecuta con aprobación) y *Betatester* (prueba la app como un usuario).
- **Adjuntos**: imágenes, PDF, Word, Excel, PowerPoint, texto, código y cualquier otro archivo (botón 📎, arrastrar o pegar).
- **MCP**: conecta servidores locales (comando) o remotos (URL, con inicio de sesión OAuth) en *Ajustes → MCP*. Menciona una herramienta con `#nombre` y autocompleta con el teclado.
- **Panel de resultados**: las herramientas MCP muestran su resultado a la derecha, con visor 3D para archivos `.glb`, imágenes y enlaces.
- **Estilos de la app** (Ajustes → Apariencia): Ámbar (original), OpenCode, Grafito y Nord, cada uno en claro y oscuro.
- **Skills** (`/nombre`), **archivos del proyecto** (`@ruta`) y **agentes** (instrucciones por proveedor).
- **Permisos por proyecto** en `.agente/permisos.json` (comandos y rutas: permitir / preguntar / bloquear).
- **Deshacer** cambios del agente, compactación automática del chat y costo estimado por turno.

## Estructura del proyecto

```
├── build/                  Iconos del instalador
├── docs/                   Documentación (arquitectura, betatester)
├── security/               Informe de seguridad y pruebas de concepto
├── src/
│   ├── main/               Proceso principal (Electron)
│   │   ├── main.js         Punto de entrada y ciclo de vida
│   │   ├── preload.js      API segura expuesta al renderer
│   │   ├── core/           Estado, rutas, almacenamiento cifrado, ventana y avisos
│   │   ├── ipc/            Canales IPC, un módulo por dominio
│   │   ├── services/       Claves, chats, skills, adjuntos, menciones, configuración MCP…
│   │   ├── agent/          Bucle del agente, proveedores, herramientas, permisos, diff, backup
│   │   ├── mcp/            Cliente MCP (stdio y HTTP) y OAuth
│   │   └── betatester/     Pruebas automáticas de apps (web, Electron y escritorio)
│   └── renderer/           Interfaz
│       ├── index.html
│       ├── js/             Scripts por responsabilidad (se cargan en orden)
│       ├── styles/         Hoja de estilos
│       ├── assets/         Imágenes
│       ├── toast/          Ventana de avisos
│       └── vendor/         Librerías de terceros (model-viewer)
└── tests/
    ├── unit/               Pruebas de módulos
    ├── integration/        Coherencia IPC/HTML y seguridad
    ├── e2e/                Pruebas con Electron real
    └── fixtures/           Servidor MCP de prueba
```

Más detalle en [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Documentación

- [`docs/INSTALACION.md`](docs/INSTALACION.md): instalar en Windows y Linux, dependencias y primer arranque.
- [`docs/GUIA-DE-USO.md`](docs/GUIA-DE-USO.md): chats, proyectos, modos, Betatester y problemas frecuentes.
- [`docs/betatester.md`](docs/betatester.md): cómo funciona el Betatester por dentro.
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): arquitectura.

## Betatester

- **Web y Electron**: lee el DOM (botones, iconos con nombre, campos, shadow DOM, iframes) y la consola. Necesita Chrome/Edge/Chromium o, si no hay, usa una ventana propia. Funciona en Windows y Linux.
- **Apps nativas**: captura + OCR + clics del sistema. Windows (PowerShell) y Linux X11.
  Linux: `sudo apt install xdotool imagemagick tesseract-ocr tesseract-ocr-spa`. En Wayland puro, las apps nativas solo funcionan si corren con XWayland.
- Los `[icono?]` de apps nativas se detectan por forma (heurística). Si la app expone accesibilidad, los botones e iconos se leen por su nombre: Windows usa UI Automation; Linux usa AT-SPI (`sudo apt install python3-gi gir1.2-atspi-2.0`, opcional).
- **Marco azul "Rs Studios AI"**: toda app en prueba lo muestra para saber que la está manejando el Betatester (en web/Electron va dentro de la página; en apps nativas es una ventana transparente que no captura el mouse y se oculta durante las capturas).
- **Herramientas**: `test_detect`, `test_open`, `test_restart`, `test_look`, `test_wait`, `test_click`, `test_hover`, `test_drag`, `test_fill`, `test_select`, `test_upload`, `test_dialog`, `test_type`, `test_key`, `test_scroll`, `test_diff`, `test_resize`, `test_perf`, `test_a11y`, `test_use`, `test_record`, `test_replay`, `test_console`, `test_report`, `test_close`. Detalle en [`docs/betatester.md`](docs/betatester.md).
- **Varias apps a la vez**: `test_open` con `session` abre otra app sin cerrar las demás; `test_use` cambia de una a otra.
- **Reinicio completo**: `test_open` y `test_restart` cierran la app por completo antes de abrirla. Si el código cambia con la app abierta, la siguiente herramienta `test_*` la reabre sola con la versión nueva.
- **Guiones de regresión**: `test_record` graba el recorrido en `.agente/scripts/` y `test_replay` lo repite; los `test_wait` con texto sirven de comprobación.
- **Idioma**: Configuración › General › Idioma (Automático, Español o English). Traduce los textos fijos de la interfaz; los mensajes con datos variables pueden seguir en español.
- **Registro de errores**: `userData/logs/app.log` (rota a 1 MB, oculta claves y tokens). Los errores inesperados se guardan ahí y se avisa una sola vez.
- **Una sola instancia**: abrir la app otra vez trae al frente la ventana que ya existe.
- **Claves sin keyring** (Linux): se cifran con AES-256-GCM y una semilla local en `userData/.seed`; es menos seguro que el keyring. Los JSON dañados se conservan como `*.corrupto-<fecha>` en vez de perderse.
- `fetch_url` conecta solo a las direcciones ya validadas (anti DNS rebinding).
- Cada error del reporte puede llevar su captura (`screenshot` = número `#`) y se incrusta en `.agente/reports/`.
- Al pulsar "Permitir" en la primera acción se autoriza todo el Betatester durante 10 minutos (o hasta que detengas al agente). `test_open`, `test_restart` y `test_replay` siempre piden permiso.
- `npm run selftest` comprueba el control de ventanas en tu sistema.

## Seguridad

- Las claves se cifran con el almacén del sistema (keyring). Sin él se guardan sin cifrar y la app avisa.
- Las rutas de archivos no pueden salir de la carpeta de trabajo (ni por enlaces simbólicos).
- `run_command` puede ejecutar cualquier comando con tu aprobación: revisa lo que apruebas.
- Cada llamada a una herramienta MCP pide aprobación, salvo en los servidores donde actives "Sin preguntar".
- Los tokens OAuth y las variables de entorno de los servidores MCP se guardan cifrados.

## Licencia

Apache License 2.0. Ver `LICENSE` y `NOTICE`.
