# Rs-Agent-Ai

<img width="200" alt="Rs-Agent-Ai" src="build/icon.png">

Agente de IA de escritorio multi-proveedor, hecho con Electron. Conversa con el modelo que prefieras, trabaja sobre carpetas de tu equipo y, en modo **Betatester**, prueba tus aplicaciones como lo haría una persona y te entrega un reporte con capturas.

## Características

- **Multi-proveedor:** Claude (Anthropic), ChatGPT (OpenAI), Gemini (Google), DeepSeek, NVIDIA NIM, OpenRouter o cualquier servicio compatible con OpenAI. Puedes guardar varias claves por proveedor.
- **Tres modos de agente:**
  - **Plan:** solo lee y propone un plan.
  - **Builder:** edita archivos y ejecuta comandos pidiendo permiso.
  - **Betatester:** prueba la app y reporta errores.
- **Permisos por proyecto:** reglas en `.agente/permisos.json` para permitir, preguntar o bloquear comandos y rutas. Eliminar y ejecutar comandos siempre preguntan.
- **Deshacer** los cambios de archivos del agente.
- **Adjuntos:** imágenes, PDF, Word, Excel, PowerPoint, texto y código.
- **Skills, agentes y MCP:** instrucciones reutilizables y herramientas externas (servidores locales o remotos con inicio de sesión).
- **Betatester:** herramientas `test_*` para apps web y de escritorio (Windows y Linux/X11): ver pantalla, clic, escribir, arrastrar, diálogos, accesibilidad, rendimiento y pruebas repetibles. Más detalle en [`docs/betatester.md`](docs/betatester.md).
- **Seguro por diseño:** `contextIsolation` activo, claves cifradas en el almacén del sistema y revisión de seguridad con PoC en [`security/`](security/REVISION.md).

## Instalación

Descarga el instalador desde la página de **Releases**:

| Sistema | Archivo |
|---|---|
| Windows 10/11 | `.exe` |
| Linux (Debian, Ubuntu, Mint…) | `.deb` |
| Linux (Fedora, RHEL, openSUSE…) | `.rpm` |
| Linux (cualquier distribución) | `.AppImage` |

Los pasos completos, los requisitos del Betatester y cómo desinstalar están en [`docs/INSTALACION.md`](docs/INSTALACION.md).

## Primeros pasos

1. Abre **☰ › Configuración › Proveedores** y pega tu clave de API.
2. Elige proveedor y modelo arriba y escribe tu primer mensaje.

Guía completa: [`docs/GUIA-DE-USO.md`](docs/GUIA-DE-USO.md).

## Rs Studios AI

El Betatester muestra un marco azul con la etiqueta **Rs Studios AI** en la ventana de la app bajo prueba.

## Herramientas del Betatester

| Herramienta | Descripción |
|---|---|
| `test_detect` | Analiza el proyecto y dice qué tipo es (web, escritorio, consola) y cómo ejecutarlo. |
| `test_open` | Lanza el proyecto y enfoca su ventana. Web: levanta el servidor y abre una ventana del navegador. Escritorio: ejecuta y enfoca la ventana. |
| `test_restart` | Cierra la app por completo y la abre de nuevo con los mismos argumentos. |
| `test_look` | Captura la ventana y devuelve el texto visible con su celda en una cuadrícula. En Windows también lee nombres de botones e iconos por accesibilidad. |
| `test_wait` | Espera a que aparezca/desaparezca un texto o N segundos. |
| `test_click` | Hace clic en un elemento o celda de la vista actual. |
| `test_hover` | Pasa el mouse sobre un elemento sin hacer clic. |
| `test_drag` | Arrastra desde un elemento hasta otro o un desplazamiento. |
| `test_fill` | Rellena un campo: hace clic, borra y escribe. |
| `test_select` | Elige una opción de un desplegable `<select>`. |
| `test_upload` | Sube archivos: indica el campo y las rutas. |
| `test_dialog` | Maneja diálogos: alertas, confirmaciones, prompts, diálogos nativos del sistema. |
| `test_type` | Escribe texto con el teclado en la ventana de la app. |
| `test_key` | Pulsa una tecla o combinación (enter, tab, esc, ctrl+s, etc.). |
| `test_scroll` | Desplaza con la rueda del mouse. |
| `test_diff` | Compara la pantalla actual con la referencia y guarda imagen de lo cambiado. |
| `test_resize` | Cambia el tamaño de la ventana (presets: mobile, tablet, desktop). |
| `test_perf` | Mide rendimiento: arranque, carga, memoria, CPU, nodos DOM. |
| `test_a11y` | Revisa accesibilidad: imágenes sin alt, campos sin etiqueta, contraste, navegación Tab. |
| `test_use` | Varias apps a la vez: lista sesiones o cambia a una. |
| `test_record` | Graba el recorrido para repetirlo como prueba de regresión. |
| `test_replay` | Reproduce un guion grabado y dice qué pasos pasaron o fallaron. |
| `test_console` | Muestra errores y avisos de la consola del navegador/app. |
| `test_report` | Guarda un reporte de pruebas con capturas incrustadas. |
| `test_close` | Cierra por completo la app de la sesión activa. |

## Betatester durante 10 minutos

La autorización del Betatester dura **10 minutos** y se revoca al parar. No es "hasta cerrar la app".

## Desarrollo

Requisitos: Node.js 20.12 o superior (la integración continua usa Node 22).

```bash
npm install          # instala dependencias
npm start            # abre la app con Electron
npm test             # pruebas (node --test)
npm run lint         # ESLint
npm run selftest     # prueba nativa del Betatester (en Linux: xvfb-run -a npm run selftest)
npm run dist         # crea los instaladores en dist/
npm run dist:dir     # empaqueta sin instalador (más rápido para probar)
```

Para los instaladores, copia `.env.example` como `.env` y rellena lo que necesites (analítica y firma del `.exe`). `.env` nunca se sube a git ni entra en el instalador.

En Linux, el Betatester necesita `xdotool`, `imagemagick`, `tesseract-ocr` y `tesseract-ocr-spa`.

### Estructura

| Carpeta | Contenido |
|---|---|
| `src/main/` | Proceso principal: agente, proveedores, herramientas, MCP y Betatester |
| `src/renderer/` | Interfaz |
| `tests/` | Pruebas unitarias, de integración y e2e |
| `scripts/` | Utilidades de compilación |
| `security/` | Revisión de seguridad y PoC |
| `docs/` | Documentación |

Más detalle en [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).

## Licencia

Apache-2.0. Ver [`LICENSE`](LICENSE) y [`NOTICE`](NOTICE).

Autor: @Rs_Santi14
