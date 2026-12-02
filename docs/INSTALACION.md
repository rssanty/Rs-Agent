# Instalación de Rs-Agent-Ai

<img width="400" height="370" alt="Rs-Agent-Ai" src="../build/icon.png">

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

Elige **una** de estas formas.

### Paquete `.deb` (Debian, Ubuntu, Mint…) — recomendado

```bash
sudo apt install ./Rs-Agent-Ai_*.deb
```

`apt` instala solo lo que el Betatester necesita (`xdotool`, `imagemagick`, `tesseract-ocr` y el idioma español). Opcional, para leer los nombres de botones e iconos de apps de escritorio y probar páginas web:

```bash
sudo apt install python3-gi gir1.2-atspi-2.0 chromium
```

### Paquete `.rpm` (Fedora, RHEL, openSUSE…)

```bash
sudo dnf install ./Rs-Agent-Ai-*.rpm
```

`dnf` instala solo lo que el Betatester necesita (`xdotool`, `ImageMagick`, `tesseract` y el idioma español `tesseract-langpack-spa`). En Fedora la app queda en el menú de aplicaciones, sin ejecutar nada a mano. Opcional, para leer los nombres de botones e iconos de apps de escritorio:

```bash
sudo dnf install python3-gobject at-spi2-core chromium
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

### Aviso de dependencias

Si falta algo de lo que necesita el Betatester (`xdotool`, ImageMagick, Tesseract o su idioma español), la app muestra un aviso **cada vez que la abres**, con el comando exacto para tu distribución (`apt`, `dnf`, `pacman` o `zypper`) y un botón para copiarlo. El aviso desaparece cuando instalas lo que falta. El resto de la app funciona igual mientras tanto.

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
- Linux: `sudo apt remove rs-agent-ai` (`.deb`), `sudo dnf remove rs-agent-ai` (`.rpm`) o borra el AppImage.
- Para borrar también tus datos, elimina la carpeta de datos de la tabla anterior.

## Si algo falla

Mira [`GUIA-DE-USO.md`](GUIA-DE-USO.md). Al pedir ayuda, adjunta el registro de errores (**Abrir registro**): oculta tus claves automáticamente.

## Betatester durante 10 minutos

La autorización del Betatester dura **10 minutos** y se revoca al parar. No es "hasta cerrar la app".