# Changelog

## 1.7.0 — 2026-11-29

### Novedades
- **Crear proyecto** (pantalla de inicio y botón **+** del Explorador). Hay 17 plantillas con su estructura de carpetas, README, `.gitignore` y pruebas:
  - Python: básico, FastAPI, Flask y Django;
  - Node: básico, Express, Vue + Vite, Quasar + Vite y React + Vite;
  - Go: programa y API con net/http;
  - Rust: programa, librería y API con Axum;
  - PHP: MVC simple y API JSON, que funcionan sin Composer;
  - HTML/CSS/JS.

  La ventana detecta las versiones instaladas de cada lenguaje: sistema, mise, pyenv, uv, nvm, fnm, asdf y rustup. Con la versión elegida:
  - crea el `.venv` (con uv si está instalado);
  - fija la versión con `.python-version`, `.nvmrc`, `mise.toml`, `go.mod` o `rust-toolchain.toml`;
  - prepara el proyecto en la terminal: `git init`, `.venv` + dependencias, `npm install`, `go mod tidy` o `cargo build`.

  Si falta un lenguaje, la ventana muestra el comando para instalarlo y lo ejecuta en la terminal.
- **Crear proyecto → En un contenedor (Podman o Docker).** El proyecto corre dentro de una imagen oficial con la versión que elijas. Las versiones salen en vivo de Docker Hub y las imágenes ya descargadas se marcan con ✓. Así no hace falta instalar el lenguaje: por ejemplo Python 3.11 con 3.12 en el sistema, o PHP sin tener PHP.
  - Se crean `Containerfile`, `compose.yaml` y `.devcontainer/devcontainer.json` (que también abren VS Code, JetBrains y DevPod).
  - Servicios opcionales: PostgreSQL, MySQL y Redis, con healthchecks para que la app espere a que la base de datos esté lista. Se agregan sus librerías (`psycopg`, `pymysql`, `pg`, `mysql2`, `redis`) y las direcciones en `.env.example`.
  - El código queda en la carpeta y se monta en `/app`. Con Podman sin root, los archivos que crea el contenedor siguen siendo tuyos.
  - **▶ Ejecutar** corre el archivo dentro del contenedor (`podman compose run --rm app …`), y la vista previa usa `podman compose up`.
- **▶ Ejecutar archivo** ahora respeta el proyecto. Primero entra en su carpeta, aunque la terminal esté en otro proyecto, y luego:
  - Python: usa el `.venv` y corre los archivos de un paquete como módulo (`python -m app.main`). Antes fallaba con `ModuleNotFoundError: No module named 'app'`. Las pruebas `test_*.py` se corren con pytest.
  - Go: `go run .` en un `package main`.
  - Rust: `cargo run`, `cargo run --bin` o `cargo test`, desde la carpeta que tiene el `Cargo.toml`.
  - PHP: un sitio con `public/index.php` arranca su servidor.
- La terminal nueva entra sola en el `.venv` del proyecto, sin escribir nada en pantalla. La vista previa usa el `.venv` (uvicorn, flask, manage.py) y los comandos del `.oweecode.json` de los proyectos creados.
- **Panel de Contenedores: proyectos compose.** Cada proyecto de `podman compose` / `docker compose` aparece en una tarjeta propia (como en Podman Desktop) con:
  - su carpeta y cuántos servicios están corriendo;
  - botones para todo el grupo: **▶ Levantar**, **■ Detener**, **↻** reiniciar, **⟳** reconstruir, **≣** logs en la terminal, **>_** terminal dentro de la app, **📂** abrir la carpeta y **🗑** quitar (`compose down`, los volúmenes se conservan);
  - sus puertos: 🌐 abre la web en el navegador de OweeCode y 🗄 copia `127.0.0.1:puerto` de la base de datos.

  Si la carpeta abierta tiene `compose.yaml` y no hay nada levantado, aparece un botón para levantarla. «Este proyecto» incluye ahora los contenedores compose de la carpeta.
- **Bases de datos en los dos modos de Crear proyecto.** También en «En esta computadora»: el código corre en local y solo PostgreSQL, MySQL o Redis van en contenedor. Cada plantilla con backend trae un módulo de conexión listo (`app/db.py`, `src/db.js`, `internal/db`, `src/Database.php`) y una forma de probarlo:
  - una ruta `/api/db` en FastAPI, Flask, Express, Go API y PHP;
  - un comando en el resto: `python -m app.db`, `node src/db.js` o `go run ./cmd/dbcheck`.

  Los puertos se eligen solos, saltando los que ya usa otro servicio o contenedor.
- **Plantilla Tkinter (escritorio).** Avisa si ese Python no tiene Tk (`python3-tk`) y ofrece instalarlo. En contenedor usa la imagen completa de Python y comparte tu pantalla (X11/XWayland).
- OweeCode repara solo el socket de Podman cuando desaparece (por ejemplo tras reiniciar), que antes hacía fallar `podman compose` con «failed to connect to the docker API».
- **Flujos → Funciones y llamadas:** qué función llama a cuál en todo el proyecto (PHP, JavaScript/TypeScript, Vue, React, Svelte, HTML, Go, Python y Rust, leídos con tree-sitter), con el puente del frontend al backend: `fetch`/`axios`/`http.post`/`$.ajax`/`<form action>`/wrappers propios → ruta (`Router::post`, Laravel, Express, gin/chi/echo/net-http, Flask, FastAPI, Django, axum, actix, Next.js) → controlador, e `invoke('cmd')` → `#[tauri::command]`. Buscador de funciones, rutas y archivos; cadena de llamadas de 1 a 4 niveles; panel con el código y sus llamadas; **✨ Explicar cómo funciona** con la IA configurada. Un proyecto de 2600 archivos se analiza en unos 4 segundos.
- **Diseño:**
  - una pestaña por archivo que conserva su estado al cambiar de pestaña;
  - panel **</> Código** con el editor de OweeCode y sincronización en los dos sentidos (sustituye al editor de código de GrapesJS);
  - **ramas `v-if`** (se ve una por bloque y se elige cuál);
  - **textos reales** de vue-i18n en el lienzo;
  - **componentes propios** como cajas con su nombre, que se abren con **↪**;
  - **▶ Vista previa real** con tu servidor de desarrollo;
  - **ƒ → Flujos** desde los `@click`;
  - recarga cuando el archivo cambia en el editor o en el disco.
- Abrir un resultado del buscador global o «Abrir en la línea» lleva el cursor a esa línea (antes abría el archivo arriba).
- El mapa del proyecto incluye ahora la carpeta `src-tauri` (el backend Rust de los proyectos Tauri).
- Las pantallas nuevas están traducidas a los 8 idiomas.

### Correcciones
- **Diseño estropeaba algunos `.vue` al guardar.** Desde ahora, al guardar:
  - se conserva el contenido de `<template v-if>` / `v-else-if` y de los slots (antes desaparecía);
  - los `<button>` nativos conservan su contenido (antes quedaba «Send»);
  - los `q-btn` con `:label` ya no reciben un `label="Send"` falso;
  - `{{ a > b }}` ya no se guarda como `&gt;`;
  - el template ya no se aplana en una sola línea;
  - los componentes vacíos vuelven a escribirse como `<Componente />`.

  Si guardaste un archivo desde Diseño con una versión anterior, revisa su copia `.owee.bak`.
- En Diseño, los atajos (Supr, Ctrl+Z) solo actúan sobre la pestaña de Diseño visible y nunca mientras escribes en otro campo.

## 1.6.0 — 2026-11-08

### Novedades
- **Chat de equipo de Oweeme dentro del editor:** nuevo panel **Oweeme** en la barra lateral. Te conectas con un token personal `owc_` (se crea en oweeme.com → Chat de equipo → Tokens) que se guarda en el llavero del sistema y nunca pasa por la interfaz web; las peticiones salen desde Rust.
- La sala cuyo repositorio coincide con el `remote` de Git del proyecto abierto se abre sola (SSH, HTTPS y `.git` se reconocen como el mismo repositorio).
- **Adjuntar selección:** envía el código seleccionado con su archivo y rama como contexto.
- Crear salas desde el editor (con el repositorio del proyecto ya rellenado) y elegir servidor: oweeme.com, `oweeme_pod` local u otro.
- **Compartir en el chat:** código seleccionado, el archivo activo completo, tu flujo (o el mapa del proyecto) como imagen de lo que se ve en el marco de la pestaña Flujos (o del diagrama completo si está cerrada), comprimida a menos de 300 KB, y tu vista previa del navegador (con la dirección de tu red local para que el equipo la abra). Lo que comparten los demás se abre con un clic: abrir el archivo en tu proyecto o abrir la vista previa.
- **Pestaña Tareas:** el tablero del proyecto vinculado a la sala. Abrir una tarea, comentarla y moverla de columna; el cliente ve el cambio en su propuesta de Oweeme.
- **Capturas en el chat:** pega una captura con Ctrl+V (OweeCapture la deja en el portapapeles con Ctrl+Alt+S), arrástrala o elígela; se comprime sola a menos de 300 KB.
- Si tu token es antiguo (solo chat), el panel explica cómo crear uno nuevo con permiso de tareas y ofrece «Cambiar token».
- **Tareas y Git:** la rama `bella-7-paypal` muestra «Trabajando en BELLA-7»; tras un commit que menciona la tarea, OweeCode ofrece comentarlo en ella y pasarla a Revisión.
- Los enlaces de los mensajes, comentarios y vistas previas compartidas se abren en el navegador del sistema.
- Las imágenes del chat se ven más nítidas: PNG cuando cabe en 300 KB y los flujos se dibujan directamente a 2400 px.
- Oweeme guarda las imágenes del chat 30 días; después el mensaje muestra «Imagen caducada».

### Correcciones
- Las imágenes, capturas y archivos compartidos no llegaban al chat (solo el texto): el comando de envío no recibía el adjunto.

## 1.5.1

### Correcciones
- El editor mostraba el código en blanco (texto invisible y numeración rota) en la versión instalada: el CSP bloqueaba los estilos que CodeMirror añade dinámicamente.

## 1.5.0

### Novedades
- **Navegador integrado con proyectos:** detecta los servidores que corren en cualquier puerto (80, 3000, 8000, 9000…), sugiere cómo arrancar los de tu proyecto, sirve carpetas HTML estáticas, vista dividida de dos puertos, recarga automática al guardar (y cambio de CSS en vivo sin recargar), y favoritos por proyecto.
- **FTP / SFTP / FTPS como FileZilla:** navegación por teclado, cola de transferencias con pausa y reintento, confirmación antes de sobrescribir, **sincronización de carpetas** (comparar, revisar y aplicar), y un botón de desconectar que cierra la pestaña.
- **Seguridad:** verificación de claves de host SFTP, FTPS con certificados fijados, contraseñas en el llavero del sistema y política de seguridad de contenido (CSP).
- **Flujos de negocio:** diseña procesos conectando bloques, ejecútalos con scripts en cualquier lenguaje, siembra datos de ejemplo en tu base, genera código base en 10 lenguajes y mapea tu proyecto abriendo cada archivo.
- **Diseño visual:** edita archivos Quasar/Vue/HTML directamente y un diseñador de interfaces nativas para **Qt (C++/QML/PySide), GTK, Godot y juegos**.
- **Móvil y escritorio:** diagnóstico del proyecto para Capacitor, Android, Flutter, Qt, GTK y Godot.
- **Idiomas:** las pantallas nuevas están traducidas a español, inglés, alemán, francés, coreano, chino, japonés y ruso.
- Pantalla de carga con el logo al abrir la aplicación.

### Correcciones
- El explorador vuelve a cargarse al actualizar el proyecto y las Preferencias detectan las herramientas instaladas.
- Subidas FTPS completas (antes se cortaban) y transferencias en modo binario.

## 1.4.2
- Mensaje claro cuando el auto-actualizador no puede actualizar una instalación .deb/.rpm en Linux.
