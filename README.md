# Instalación de Rs-Agent-Ai

<img width="400" height="370" alt="Rs-Agent-Ai" src="docs/image/icon.png">

## Qué necesitas

- Windows 10 u 11, o Linux con escritorio gráfico **X11** (o XWayland).
- Una **clave de API** de al menos un proveedor: Claude (Anthropic), ChatGPT (OpenAI), Gemini (Google), DeepSeek, NVIDIA NIM, OpenRouter o cualquier servicio compatible con OpenAI. Se crea en la web de cada proveedor.
- Internet para hablar con el proveedor.

## Windows

1. Descarga el instalador `.exe` de la página de **Releases** del proyecto y comprueba que su suma coincide con la de `SHA256SUMS.txt`.
2. Haz doble clic en el `.exe`.
3. Abre **Rs-Agent-Ai** desde el menú Inicio.

**Para que el Betatester funcione al 100 %:** no necesitas instalar nada más, pero Windows debe tener un idioma con *reconocimiento de texto* (OCR), por ejemplo español: *Configuración › Hora e idioma › Idioma y región › Agregar un idioma*. Para probar páginas web hace falta Edge o Chrome (Edge ya viene con Windows).

**Si tu antivirus pregunta algo** (Avast, por ejemplo, con la protección de carpetas): la app guarda capturas dentro de la carpeta del proyecto que estés probando. Pulsa **Permitir aplicación** o añade Rs-Agent-Ai a las excepciones.

## Linux

Elige **una** de estas dos formas.

### Paquete `.deb` (Debian, Ubuntu, Mint…) — recomendado

```bash
sudo apt install ./Rs-Agent-Ai_*.deb
```

`apt` instala solo lo que el Betatester necesita (`xdotool`, `imagemagick`, `tesseract-ocr` y el idioma español). Opcional, para leer los nombres de botones e iconos de apps de escritorio y probar páginas web:

```bash
sudo apt install python3-gi gir1.2-atspi-2.0 chromium
```

### AppImage (cualquier distribución)

```bash
chmod +x Rs-Agent-Ai-*.AppImage
./Rs-Agent-Ai-*.AppImage
```

El AppImage no puede instalar paquetes del sistema. Para usar el Betatester ejecuta una vez:

```bash
sudo apt install xdotool imagemagick tesseract-ocr tesseract-ocr-spa
```

(en otras distribuciones, busca los mismos paquetes con su gestor: `dnf`, `pacman`, `zypper`…). Si falta algo, la app te lo dice con el comando exacto.

### Notas de Linux

- **Wayland puro** no permite controlar ventanas de otras apps: inicia sesión con *Xorg* o usa XWayland.
- Instala un **keyring** (`gnome-keyring` o `kwallet`) para que tus claves se guarden en el almacén seguro del sistema. Sin él, la app las cifra con una clave local, que es menos seguro, y te avisa al abrir.

## Primer arranque

1. Abre **☰ › Configuración › Proveedores** y pega tu clave de API.
2. Elige proveedor y modelo arriba y escribe tu primer mensaje.
3. Si quieres la interfaz en inglés: **Configuración › General › Idioma**.

## Dónde guarda la app tus datos

| Qué | Dónde |
|---|---|
| Claves de API (cifradas), chats, ajustes | Carpeta de datos de la app: `%APPDATA%\Rs-Agent-Ai` en Windows, `~/.config/Rs-Agent-Ai` en Linux |
| Registro de errores | `logs/app.log` dentro de esa carpeta (botón **Configuración › General › Abrir registro**) |
| Permisos, capturas y reportes de cada proyecto | Carpeta `.agente` dentro del proyecto |

## Desinstalar

- Windows: *Configuración › Aplicaciones* y desinstala Rs-Agent-Ai.
- Linux: `sudo apt remove rs-agent-ai` (`.deb`) o borra el AppImage.
- Para borrar también tus datos, elimina la carpeta de datos de la tabla anterior.

## Si algo falla

Mira [`GUIA-DE-USO.md`](docs/GUIA-DE-USO.md). Al pedir ayuda, adjunta el registro de errores (**Abrir registro**): oculta tus claves automáticamente.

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
