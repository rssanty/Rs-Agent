# betatester

Lógica del modo Betatester de Rs-Agent-Ai. Vive en `src/main/betatester/` y se usa desde `agent/tools.js` y `agent/runner.js`.

- `index.js`: herramientas `test_*` que ve el modelo, descripciones y qué pide aprobación.
- `detect.js`: detecta si el proyecto es web, de escritorio o de consola y cómo ejecutarlo.
- `session.js`: abre la app, mira la pantalla, hace clic, escribe, pulsa teclas y cierra.
- `grid.js`: cuadrícula, zoom y conversión de texto de pantalla a celdas.
- `win.js`: capa de Windows (PowerShell): ventanas, captura, OCR de Windows, mouse y teclado.
- `report.js`: reporte en `.agente/reports/`; cada error puede incrustar su captura.
- `cdp.js`: conexión de depuración (Chrome/Edge/Electron): clic, hover, arrastrar (incluye HTML5), teclado, diálogos de JavaScript, selector de archivos, tamaño de ventana, métricas y marco azul dentro de la página.
- `overlay.js`: marco azul "Rs Studios AI" para apps nativas (ventana transparente de Electron que sigue a la app y se oculta al capturar).
- `diff.js`: compara dos capturas y genera una imagen con lo cambiado en rojo (`test_diff`).
- `a11y.js`: revisión de accesibilidad y de navegación con Tab (`test_a11y`).
- `script.js`: graba y carga guiones de regresión en `.agente/scripts/` (`test_record`, `test_replay`).
- `linux.js`: capa de Linux (xdotool, imagemagick, tesseract, AT-SPI opcional).
- `selftest.js`: prueba real en Windows con el Bloc de notas. Ejecuta `npm run selftest`.

## Herramientas

| Herramienta | Qué hace | Pide aprobación |
|---|---|---|
| `test_detect`, `test_look`, `test_wait`, `test_diff`, `test_perf`, `test_a11y`, `test_use`, `test_record`, `test_console`, `test_report`, `test_close` | Solo miran, miden o gestionan sesiones | No |
| `test_click`, `test_hover`, `test_drag`, `test_fill`, `test_select`, `test_upload`, `test_dialog`, `test_type`, `test_key`, `test_scroll`, `test_resize` | Actúan sobre la app | Sí (una vez por sesión de pruebas) |
| `test_open`, `test_restart`, `test_replay` | Lanzan procesos | Siempre |

## Cómo funciona

- **Sesiones**: cada sesión (`principal` por defecto) tiene su propia app, capturas y consola. `test_use` cambia de sesión.
- **Cambios de código**: `tools.js` avisa (`codeChanged`) cuando se escribe o edita un archivo; la app abierta se marca como desactualizada y `session.freshen` la cierra por completo y la abre de nuevo antes de la siguiente acción. Los números `#` cambian tras reabrir.
- **Capturas**: se guardan en `.agente/screens/` sin pisar las anteriores. En Windows, PowerShell escribe solo en una carpeta temporal privada y Node copia el archivo al proyecto, para no tocar carpetas protegidas (Escritorio, Documentos) ante antivirus como Avast.
- **Iconos nativos**: se combinan OCR, detección por forma y árbol de accesibilidad (UI Automation en Windows, AT-SPI en Linux). Si el elemento tiene nombre accesible, aparece como `[botón] Nombre`.
- **Diálogos**: los de JavaScript se aceptan o cancelan con `test_dialog`; los del sistema (Abrir/Guardar) se controlan con `action: native` y solo aceptan archivos de la carpeta del proyecto.
- **Subir archivos**: en web/Electron se rellena el campo o se intercepta el selector; en apps nativas se abre el diálogo y se escribe la ruta (Linux: un archivo por vez).
- **Guiones**: guardan el texto de los elementos usados, no su número, para que se puedan repetir aunque cambie la pantalla.
