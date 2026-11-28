# Guía de uso de Rs-Agent-Ai

## La pantalla

- **Arriba:** proveedor, clave, modelo y esfuerzo de razonamiento. El botón **⚡ Medir velocidad** prueba qué tan rápido responde el modelo.
- **Menú ☰:** tus sesiones recientes, el tema claro/oscuro y la **Configuración**.
- **Centro:** la conversación y, abajo, el cuadro de mensaje. Adjunta archivos con 📎, arrastrándolos o pegándolos.
- **Derecha:** el panel de resultados (imágenes, modelos 3D, enlaces) y, en proyectos, el árbol de archivos.

## Conversar

1. Pulsa **Nuevo chat** y escribe. **Enter** envía y **Shift + Enter** hace un salto de línea.
2. Puedes adjuntar imágenes, PDF, Word, Excel, PowerPoint, texto y código.
3. Escribe `/` para activar una **skill** y `#` para usar una herramienta MCP.

## Trabajar en un proyecto

1. Pulsa **Nuevo proyecto** y elige una carpeta de tu equipo.
2. Dentro del proyecto puedes crear varios chats. Menciona archivos con `@ruta`.
3. Elige el **modo del agente**:

| Modo | Qué hace | Cuándo usarlo |
|---|---|---|
| **Plan** | Solo lee y propone un plan | Entender un proyecto o decidir cómo abordar un cambio |
| **Builder** | Edita archivos y ejecuta comandos, **pidiéndote permiso** | Hacer los cambios |
| **Betatester** | Prueba la app como lo haría una persona y reporta errores | Revisar que todo funciona |

Crear y editar archivos puede aprobarse solo (**Configuración › General › Aprobar ediciones solas**). **Eliminar** y **ejecutar comandos** siempre preguntan.

### Si algo sale mal

- **Deshacer** (botón del proyecto) revierte el último cambio de archivos del agente.
- **Permisos del proyecto** abre las reglas de `.agente/permisos.json`: por comando o ruta puedes *permitir*, *preguntar* o *bloquear*.

## El Betatester paso a paso

1. Abre tu proyecto y elige el modo **Betatester**.
2. Pídele, por ejemplo: *"Prueba el formulario de registro y dime qué falla"*.
3. La app te pregunta antes de abrir tu aplicación. **Permitir** autoriza sus acciones durante **10 minutos** (o hasta que lo detengas). Abrir o reiniciar una app siempre pide permiso.
4. Mientras prueba, la app tiene un **marco azul con la etiqueta "Rs Studios AI"**: así sabes qué ventana está manejando el Betatester. No uses el ratón en esa ventana mientras trabaja.
5. Al terminar, guarda un reporte en `.agente/reports` dentro del proyecto, con los pasos para repetir cada error y una captura de cada uno.

Qué sabe hacer: leer lo que hay en pantalla, hacer clic, escribir, rellenar campos, elegir en listas, pasar el ratón, arrastrar, subir archivos, manejar diálogos (avisos de la web y ventanas Abrir/Guardar del sistema), cambiar el tamaño de la ventana (móvil, tableta, escritorio), esperar a que cargue algo, comparar pantallas, medir tiempos y memoria, revisar la accesibilidad (etiquetas, contraste, teclado) y probar varias apps a la vez.

**Pruebas repetibles:** pídele *"graba este recorrido como `registro`"*; se guarda en `.agente/scripts`. Más tarde, *"reproduce `registro`"* lo repite y dice qué pasos pasaron o fallaron, útil para comprobar que un arreglo no rompió nada.

Si corrige el código mientras la app de prueba está abierta, la cierra por completo y la abre de nuevo con la versión nueva.

## Skills, agentes y MCP

- **Skills:** instrucciones reutilizables. En **Skills › Nueva skill** pones nombre, comando y las instrucciones; en cualquier chat las activas escribiendo `/comando`.
- **Agentes:** instrucciones fijas por proveedor, en archivos que puedes editar (**Agent › Abrir carpeta**).
- **MCP:** conecta herramientas externas en **Configuración › MCP**: servidores locales (un comando) o remotos (una URL, con inicio de sesión).

## Configuración

| Sección | Para qué sirve |
|---|---|
| General | Idioma, aprobar ediciones, sonidos, avisos, esfuerzo de razonamiento, límite de pasos, registro de errores, tutorial |
| Proveedores | Claves de API (varias por proveedor) |
| Uso y costos | Precios por modelo y costo estimado de cada turno |
| Apariencia | Estilo, tema y fondo personalizado |
| Proyectos | Permisos y deshacer del proyecto abierto |
| MCP | Servidores de herramientas |
| Atajos | Teclas del chat |

## Privacidad y seguridad

- Tus claves se guardan **cifradas en tu equipo** y solo se envían al proveedor que elijas.
- Lo que escribas, adjuntes o lea el agente de tu proyecto **se envía al proveedor del modelo**. No incluyas datos que no quieras compartir con él.
- El agente solo trabaja dentro de la carpeta del proyecto y no accede a direcciones de redes privadas.
- Con el Betatester, la app que pruebas puede mostrar datos reales: úsalo con datos de prueba.

## Problemas frecuentes

**No aparece ningún modelo o dice "sin key".** Falta la clave de ese proveedor: **Configuración › Proveedores**.

**El Betatester dice que falta una herramienta (Linux).** Instala `xdotool`, `imagemagick`, `tesseract-ocr` y `tesseract-ocr-spa` (mira [`INSTALACION.md`](INSTALACION.md)).

**El Betatester no lee el texto de la pantalla (Windows).** Añade un idioma con OCR en la configuración de idioma de Windows.

**El antivirus avisa por las capturas.** Permite la aplicación o añade una excepción para Rs-Agent-Ai.

**En Linux la app no controla ninguna ventana.** Estás en Wayland: inicia sesión con Xorg.

**Se cerró sola o mostró "Ocurrió un error inesperado".** Abre **Configuración › General › Abrir registro** y envía `app.log`. Oculta tus claves automáticamente.

**Abrí la app dos veces.** Solo se permite una ventana: la segunda vez se trae al frente la que ya estaba abierta.

**Quiero cambiar el idioma.** **Configuración › General › Idioma** (Automático, Español o English). Los mensajes que incluyen nombres o números pueden seguir en español.
