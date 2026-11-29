<div align="center">

<img src="oweecode/src-tauri/icons/128x128.png" width="96" height="96" style="border-radius: 20px;" />

# OweeCode

**El IDE moderno para el desarrollador que quiere todo en un solo lugar**

*Ligero · Rápido · Construido con Rust*

[![Versión](https://img.shields.io/github/v/release/oweeme/oweecode?label=versión&color=2e9e87)](https://github.com/oweeme/oweecode/releases/latest)
[![Plataforma](https://img.shields.io/badge/plataforma-Linux%20%7C%20Windows%20%7C%20macOS-blue)](https://github.com/oweeme/oweecode/releases/latest)
[![Licencia](https://img.shields.io/badge/licencia-MIT-green)](LICENSE)

[🌐 Página web](https://oweeme.github.io/oweecode/) · [⬇️ Descargar](#instalación) · [✨ Características](#características) · [📖 Manual de uso](#manual-de-uso) · [🌐 oweeme.com](https://oweeme.com)

</div>

---

## ¿Qué es OweeCode?

OweeCode es un entorno de desarrollo integrado (IDE) de escritorio creado por **Héctor Martínez** ([oweeme.com](https://oweeme.com)), pensado para las necesidades reales del desarrollador moderno. Construido con **Tauri 2**, **Vue 3** y **Rust**, combina la velocidad nativa de las aplicaciones de escritorio con la flexibilidad del ecosistema web.

A diferencia de editores pesados que consumen gigabytes de RAM, OweeCode es **ligero, rápido y tiene todo lo que necesitas** sin plugins adicionales: editor, terminal, base de datos, FTP, cliente API y asistente de IA — todo integrado.

---

## Novedades de la 1.7.0

- 🆕 **Crear proyecto:** 18 plantillas (Python, Tkinter, FastAPI, Flask, Django, Node, Express, Vue, Quasar, React, Go, Rust, Axum, PHP, HTML) con carpetas, README y pruebas, usando la versión del lenguaje que tengas instalada (sistema, mise, uv, pyenv, nvm, rustup…) y su `.venv`.
- 📦 **O en un contenedor (Podman o Docker):** cualquier versión de la imagen oficial sin instalar el lenguaje, con PostgreSQL, MySQL o Redis y el código de conexión listo.
- 🐳 **Panel de Contenedores con proyectos compose:** levantar, detener, reconstruir, logs, terminal y puertos de todo el grupo con un clic.
- 🔀 **Flujos → Funciones y llamadas:** qué función llama a cuál en todo el proyecto, del frontend al backend, con explicación por IA.
- 🎨 **Diseño:** una pestaña por archivo que conserva su estado, editor de código propio, ramas `v-if`, textos reales de i18n y vista previa real.
- ▶ **Ejecutar archivo** según el proyecto (`.venv`, `python -m`, `go run .`, `cargo`, contenedor).

## Novedades de la 1.6.0

- 💬 **Chat de equipo de Oweeme dentro del editor:** salas por proyecto o repositorio, con la sala de tu repositorio abierta sola.
- 📎 **Comparte sin salir del IDE:** código seleccionado, el archivo completo, tu vista previa (con la dirección de tu red local) y **tu flujo como imagen** de lo que ves en pantalla.
- 🖼 **Capturas al chat:** pega con Ctrl+V lo que capturas con OweeCapture; se comprime sola a menos de 300 KB y en PNG cuando cabe, para que el texto se lea nítido.
- ✅ **Tareas del proyecto:** ver, comentar y mover las tareas del tablero de Oweeme; tu rama (`bella-7-…`) indica la tarea y tras un commit puedes pasarla a Revisión.
- 🔗 Los enlaces del chat se abren en tu navegador.

Antes, en la 1.5: navegador con proyectos, FTP como FileZilla, flujos de negocio ejecutables, diseño visual de Quasar/Vue/HTML y de interfaces nativas, y 8 idiomas.

Detalle completo en el [CHANGELOG](CHANGELOG.md).

---

## Características

### ✏️ Editor de código avanzado
- Resaltado de sintaxis para **JS, TS, Vue, PHP, Go, Python, Rust, HTML, CSS, SQL, C++** y más
- Autocompletado inteligente
- Búsqueda y reemplazo en el archivo (`Ctrl+F`)
- Búsqueda en todo el proyecto (`Ctrl+Shift+F`)
- Múltiples tabs abiertos simultáneamente
- Navegación `Ctrl+Tab` entre archivos abiertos
- Zoom de fuente (`Ctrl+` / `Ctrl-`)
- Word wrap togglable

### 🗂️ Explorador de archivos
- Árbol de archivos con expansión/colapso
- Crear, renombrar, eliminar archivos y carpetas
- Drag & drop para mover archivos
- Mostrar/ocultar archivos ocultos (`.env`, `.htaccess`…)
- **Navegación por teclado**: `↑↓` mover · `Enter` abrir · `→←` expandir/colapsar · `F2` renombrar
- Reveal automático del archivo activo en el árbol

### 🆕 Crear proyecto
- Plantillas con estructura de carpetas, README, `.gitignore` y pruebas:
  - **Python**: básico, FastAPI, Flask, Django;
  - **Node**: básico, Express, Vue, Quasar, React;
  - **Go**: programa, API;
  - **Rust**: programa, librería, Axum;
  - **PHP**: MVC, API JSON;
  - **HTML/CSS/JS**.
- Detecta las versiones instaladas de cada lenguaje: sistema, mise, pyenv, uv, nvm, fnm, asdf, rustup.
- Usa la versión que elijas:
  - Python: `.venv` creado con ese intérprete (o con uv);
  - Node: `.nvmrc` y `engines`;
  - Go: `go.mod`;
  - Rust: `rust-toolchain.toml`;
  - opcional: `mise.toml`.
- Muestra los archivos y los comandos antes de crear nada. La preparación (`.venv` + dependencias, `npm install`, `go mod tidy`, `cargo build`) se ejecuta en la terminal integrada.
- Si falta el lenguaje, te da el comando para instalarlo.
- **O en un contenedor (Podman o Docker):**
  - eliges la versión de la imagen oficial (lista en vivo de Docker Hub) y no instalas el lenguaje;
  - opcionalmente agregas PostgreSQL, MySQL o Redis;
  - genera `Containerfile`, `compose.yaml` y `devcontainer.json`;
  - ▶ Ejecutar y la vista previa corren dentro del contenedor.

### 📦 Contenedores y proyectos compose
- Un **pod** de Podman agrupa contenedores que comparten la red: se hablan por `localhost`, se encienden juntos y se puede exportar a Kubernetes.
- Un **proyecto compose** (lo que crea OweeCode) son contenedores separados en una red común, que se encuentran por nombre (`mysql:3306`). Funciona igual con Podman y con Docker.
- El panel muestra cada proyecto compose en una tarjeta con:
  - **▶ Levantar**, **■ Detener**, **↻** reiniciar y **⟳** reconstruir;
  - **≣** logs, **>_** terminal dentro de la app y **📂** abrir su carpeta;
  - sus puertos: 🌐 abre la web, 🗄 copia la dirección de la base de datos.

**Combinaciones habituales** (en Crear proyecto):

| Quiero | Plantilla | Dónde se ejecuta | Marcar |
|---|---|---|---|
| PHP + MySQL | PHP | En un contenedor | MySQL |
| Go + MySQL | Go API | En un contenedor (o en tu computadora) | MySQL |
| Python + PostgreSQL | FastAPI / Flask | Cualquiera | PostgreSQL |
| Tkinter + MySQL | Tkinter (escritorio) | En esta computadora | MySQL (queda en contenedor) |

Para probar la conexión, abre `/api/db` o ejecuta el comando «Probar la base de datos» del README del proyecto.

### 💾 Base de datos integrada
Compatible con **MySQL, MariaDB, PostgreSQL y SQLite** sin instalar nada extra.
- Explorador visual de tablas y conexiones
- Vista de datos con paginación
- **Edición inline** de filas (doble clic para editar)
- **Insertar** nuevas filas con formulario visual
- **Eliminar** filas con confirmación
- **Vista de estructura** de la tabla (columnas, tipos, índices, claves)
- **Editar estructura**: añadir, modificar y eliminar columnas (ALTER TABLE)
- **Crear tablas** desde el IDE con constructor visual
- Editor SQL con ejecución de consultas personalizadas
- Soporte completo para tipos: `FLOAT`, `TEXT`, `DATE`, `DECIMAL`, `JSON`, `BLOB` y más

### 🖥️ Terminal integrada
- Terminal real con **PTY** (no simulada)
- Múltiples sesiones de terminal simultáneas
- Aliases útiles: `ll`, `la`, `lt`, `grep` con colores
- Comando `e <archivo>` para abrir archivos directamente en el editor desde la terminal
- Soporte completo de colores ANSI

### 🐳 Gestión de contenedores
Compatible con **Podman** (preferido) y **Docker**, sin salir del IDE.
- Crear, iniciar, detener, reiniciar y eliminar contenedores desde un formulario visual
- Plantillas por lenguaje (Node, PHP, Python, Java, C#, Rust, Go) que montan el proyecto abierto automáticamente
- Stack **Nginx + PHP-FPM** con un clic, generando la configuración de Nginx dentro del proyecto
- Vincular una base de datos (MariaDB/PostgreSQL) a un contenedor de app en la misma red
- Ver logs en vivo, editar la configuración de un contenedor existente
- **Exportar** un contenedor a `.tar` (commit + save) para llevarlo a otra máquina
- Filtro "solo este proyecto" para encontrar rápido los contenedores que le corresponden a la carpeta abierta

### 🤖 Asistente de IA
Conecta con los mejores modelos de IA directamente desde el IDE:
- **Claude** (Anthropic) — Sonnet, Opus, Haiku
- **DeepSeek** — DeepSeek Coder, DeepSeek Chat
- **Gemini** (Google) — 2.0 Flash, 1.5 Pro
- **OpenAI** — GPT-4o, GPT-4 Turbo
- **Groq** — inferencia ultra rápida, capa gratis generosa
- **OpenRouter** — catálogo de modelos gratis consultado en vivo
- **Ollama** — modelos locales sin internet, y modelos cloud de Ollama (login opcional)
- Contexto automático del archivo/selección activa en cada consulta
- Memoria de proyecto compartida (`AGENTS.md`) — el resumen de cada conversación queda en el repo, así lo puede leer cualquier otra herramienta de IA (Claude Code, Aider, etc.)

### ⬡ Agente de IA local (Ollama)
Un agente con acceso real al proyecto, corriendo 100% en tu máquina — pensado para no depender de ninguna API paga ni mandar tu código a ningún servidor externo.
- Pestaña propia en el área de trabajo (menú de IA ⚡ → "Agente (Ollama)")
- Lee, busca y escribe archivos del proyecto; usa git (status, diff, stage, commit); ejecuta comandos de shell puntuales
- Crea y gestiona contenedores Podman/Docker para el proyecto (ver sección de Contenedores) — etiquetados automáticamente para poder filtrarlos después
- **Toda acción que modifique algo pide tu aprobación explícita antes de ejecutarse** — nunca escribe, borra ni corre nada sin confirmación
- Confinado a la carpeta del proyecto abierto — no puede tocar archivos fuera de ahí
- Instalación guiada de Ollama y descarga de modelos con progreso en vivo, incluidos los recomendados (`qwen2.5-coder` 3B y 7B) y cualquier otro modelo que tu hardware soporte — accesible desde la pestaña del Agente o desde **Preferencias**
- Soporte para modelos cloud de Ollama (`ollama signin`) si preferís no bajar nada a disco

### ◆ Claude Code CLI (workspace)
- Abre **Claude Code CLI** como tab en el área de trabajo (`Ctrl+Shift+C`)
- Igual que la extensión de VS Code pero en OweeCode
- Botón "Enviar archivo" — pasa el contexto del archivo activo al CLI
- Usa tu suscripción Claude Pro sin API key adicional

### ◈ Gemini CLI (workspace)
- Abre **Gemini CLI** como tab en el área de trabajo (`Ctrl+Shift+G`)
- Autenticado con tu cuenta de Google
- Misma experiencia que la terminal pero embebida en el IDE

### ✦ Aider (workspace)
- CLI de código abierto para pares de programación asistida por IA, embebido como tab
- **Selector de proveedor y modelo propio**, independiente del panel de Chat — cada uno con su clave guardada por separado, así podés tener Chat y Aider usando modelos distintos a la vez
- Funciona con cualquiera de los proveedores soportados, incluido Ollama en local

### GitHub Copilot CLI (workspace)
- Abre **Copilot CLI** como tab en el área de trabajo
- Requiere una cuenta de GitHub con Copilot (hay plan gratuito limitado)

### 📡 Cliente FTP / SFTP
- Conexiones FTP y SFTP guardadas
- Explorador de archivos remotos
- Subir, descargar, crear y eliminar archivos/carpetas remotas
- Edición directa de archivos remotos en el editor

### 💬 Chat de equipo de Oweeme
- Panel **Oweeme** en la barra lateral: salas de tu equipo en [oweeme.com](https://oweeme.com) sin salir del editor
- Conexión con un token personal `owc_` (se crea en oweeme.com → Chat de equipo → Tokens para OweeCode), guardado en el llavero del sistema; las peticiones salen desde Rust
- Abre sola la sala vinculada al repositorio Git del proyecto
- **Compartir:** código seleccionado, archivo completo, vista previa del navegador y tu flujo o mapa del proyecto **como imagen** del marco que ves; lo recibido se abre con un clic
- **Capturas:** Ctrl+V, arrastrar o elegir; se comprimen a menos de 300 KB. Oweeme guarda las imágenes del chat 30 días
- **Tareas del proyecto:** ver, comentar y mover tareas del tablero de Oweeme; la rama (`bella-7-…`) indica en qué tarea trabajas y los commits se enlazan a ella

### 🔀 Flujos: funciones y llamadas
- **Quién llama a quién en todo el proyecto:** funciones, métodos, clases y archivos de PHP, JavaScript/TypeScript (Vue, React, Svelte, HTML), Go, Python y Rust, leídos con tree-sitter (sin ejecutar nada, todo en tu equipo)
- **Del frontend al backend:** une `fetch`, `axios`, `http.post`, `$.ajax`, `<form action>` y tus propios wrappers (`api('POST', '/x')`) con su ruta (`Router::post`, Laravel, Express, gin/chi/echo/net-http, Flask, FastAPI, Django, axum, actix, Next.js) y su controlador; `invoke('cmd')` con su `#[tauri::command]`; `include`/`require` de PHP
- **Buscador:** escribe `login`, `POST /api/login`, `AuthController::login` o un archivo y ves la cadena: quién la llama a la izquierda, qué llama a la derecha (1 a 4 niveles)
- **Panel del código** con colores de sintaxis, quién la llama y qué llama, y **abrir en la línea exacta**
- **✨ Explicar cómo funciona:** la IA que tengas configurada lee el código de la cadena y explica el flujo paso a paso, citando archivo:línea
- Línea continua = conexión segura; punteada = adivinada solo por el nombre (se pueden ocultar). En proyectos con módulos copiados, elige el más cercano por carpeta

### 🎨 Diseño visual de páginas Vue/Quasar y HTML
- Abre un `.vue` o `.html` existente, edítalo visualmente y **guárdalo en el mismo archivo** (se deja una copia `.owee.bak`); el template se guarda ordenado, una etiqueta por línea
- **Una pestaña por archivo** que conserva su estado al cambiar de pestaña; los componentes (`<HiloChat>`) se abren en su propia pestaña con **↪**
- **Panel </> Código:** el archivo tal como se guardará, en el editor de OweeCode, sincronizado en los dos sentidos con el lienzo; al seleccionar un elemento salta a su línea
- **Ramas `v-if`:** el lienzo muestra una rama de cada `v-if / v-else-if / v-else` y eliges cuál (cargando, error, vacío, con datos)
- **🌐 Textos reales:** lee tus traducciones de vue-i18n y muestra «Elige una conversación» en lugar de `{{ t('reka.pick') }}`
- **Componentes propios** como cajas con su nombre y props
- **▶ Vista previa real:** tu app corriendo (`quasar dev`, `vite`…) al lado del lienzo, recargada al guardar
- **ƒ → Flujos:** desde un botón con `@click="cargarLista"`, ve su cadena hasta el backend
- Si el archivo cambia en el editor o en el disco, el diseño se recarga (o te avisa si tienes cambios sin guardar)

### ⚡ Cliente API REST
- Constructor de peticiones HTTP (GET, POST, PUT, DELETE, PATCH)
- Headers, params, body (JSON, form-data, raw)
- Colecciones de requests guardadas
- Visualizador de respuesta con formato JSON

---

## Instalación

### ⬇️ Descargar el instalador

Ve a la página de [Releases](https://github.com/oweeme/oweecode/releases/latest) y descarga el instalador para tu sistema:

| Sistema | Archivo |
|---------|---------|
| 🐧 Linux (Debian/Ubuntu/Neon/Mint) | `OweeCode_x.x.x_amd64.deb` |
| 🐧 Linux (cualquier distro) | `OweeCode_x.x.x_amd64.AppImage` |
| 🪟 Windows | `OweeCode_x.x.x_x64-setup.exe` |
| 🍎 macOS | `OweeCode_x.x.x_x64.dmg` |

### 🐧 Linux — instalación con .deb (recomendado)

```bash
# Instalar
sudo dpkg -i OweeCode_*.deb

# Si falta alguna dependencia
sudo apt-get install -f
```

Después aparece en tu menú de aplicaciones como **OweeCode**.

### 🐧 Linux — AppImage (sin instalación)

```bash
chmod +x OweeCode_*.AppImage
./OweeCode_*.AppImage
```

### 🪟 Windows

1. Descarga el archivo `.exe`
2. Ejecuta como administrador
3. Sigue el instalador
4. Si Windows Defender muestra una advertencia: clic en **"Más información"** → **"Ejecutar de todas formas"**

### 🍎 macOS

1. Descarga el archivo `.dmg`
2. Abre el `.dmg` y arrastra **OweeCode** a la carpeta **Aplicaciones**
3. Si aparece advertencia de seguridad: **Preferencias del Sistema** → **Seguridad** → **"Abrir de todas formas"**

---

## Manual de uso

### Abrir un proyecto

1. Clic en el ícono de **Explorador** en la barra lateral izquierda (o `Ctrl+B`)
2. Clic en el ícono de carpeta junto al nombre del proyecto
3. Selecciona la carpeta raíz de tu proyecto
4. El árbol de archivos se cargará automáticamente

### Crear un proyecto nuevo

1. En la pantalla de inicio pulsa **Crear proyecto**, o el botón **+** junto al nombre de la carpeta en el Explorador.
2. Elige el lenguaje y la plantilla, escribe el nombre y la ubicación.
3. En **Versión** elige el intérprete o compilador. La lista muestra de dónde viene cada uno (sistema, mise, uv, nvm, rustup…) y cuál está activo. Si no hay ninguno, la ventana muestra el comando para instalarlo: pulsa **Instalar**, espera a que termine en la terminal y vuelve a abrir la ventana.
4. En **Dónde se ejecuta** elige:
   - **En esta computadora:** usa lo instalado aquí y es lo más rápido.
   - **En un contenedor:** necesita Podman (o Docker) con compose; si falta, la ventana da el comando para instalarlo. Eliges:
     - la **versión de la imagen** (la lista se actualiza desde Docker Hub; ✓ = ya descargada);
     - los servicios: PostgreSQL (`127.0.0.1:5433`), MySQL (`127.0.0.1:3307`) o Redis (`127.0.0.1:6380`). Usan puertos distintos de los habituales para no chocar con bases de datos ya instaladas. Usuario y contraseña: `app`/`app`, base `app`.

   Comandos del modo contenedor:
   - `podman compose up`: levanta el servidor.
   - `podman compose run --rm app bash`: abre una terminal dentro del contenedor.
   - `podman compose down`: lo detiene.
   - Si cambias `requirements.txt` o la imagen en `Containerfile`, ejecuta `podman compose build`.
5. Opciones:
   - crear el `.venv` con uv;
   - gestor de paquetes (npm/pnpm/yarn/bun);
   - módulo de Go;
   - fijar la versión con mise;
   - iniciar Git;
   - preparar ahora.
6. A la derecha ves los archivos y los comandos que se ejecutarán. Pulsa **Crear proyecto**: se abre la carpeta, el README y el archivo principal, y la terminal prepara el proyecto.
7. Para ejecutarlo, usa los comandos de la sección *Ejecutar* del README, o **▶** en la vista previa del navegador, que los lee de `.oweecode.json`.

### Editar archivos

- **Abrir**: clic en cualquier archivo en el explorador, o `Enter` con el teclado
- **Guardar**: `Ctrl+S`
- **Cerrar tab**: clic en `×` del tab, o `Ctrl+W`
- **Buscar en archivo**: `Ctrl+F`
- **Buscar en proyecto**: `Ctrl+Shift+F`
- **Navegar entre tabs**: `Ctrl+Tab` (siguiente) / `Ctrl+Shift+Tab` (anterior)

### Conectar a una base de datos

1. Clic en el ícono de **Base de datos** en la barra lateral
2. Clic en **"+ Nueva conexión"**
3. Selecciona el driver: MySQL / MariaDB / PostgreSQL / SQLite
4. Ingresa host, puerto, usuario, contraseña y base de datos
5. Clic en **Conectar**
6. Las tablas aparecerán en el árbol — clic para abrirlas como tabs

### Usar el Asistente de IA

1. Clic en el ícono de **IA** en la barra lateral (o `Ctrl+Shift+A`)
2. Selecciona el proveedor (Claude, DeepSeek, Gemini, OpenAI u Ollama)
3. Ingresa tu API key (solo la primera vez)
4. Escribe tu consulta y presiona `Enter`

**Tip:** Selecciona código en el editor antes de preguntar — el AI recibe el contexto automáticamente.

### Usar el Agente de IA local (Ollama)

1. Clic en el menú de IA (⚡) en la barra lateral → **"Agente (Ollama)"**
2. Si es la primera vez, clic en el botón ⚙ del header (o en **Preferencias**) para instalar Ollama y bajar los modelos recomendados
3. Elegí el modelo en el selector del header de la pestaña
4. Escribí lo que necesitás — leer/escribir archivos, correr un comando, crear un contenedor, etc.
5. Cuando el agente proponga una acción que modifica algo, vas a ver una tarjeta de confirmación — **Aprobar** o **Rechazar** antes de que se ejecute

> Para tareas de varios pasos encadenados (por ejemplo, un contenedor de app vinculado a uno de base de datos), conviene pedirlas de a un paso por mensaje — los modelos locales chicos son más confiables así.

### Usar Claude Code CLI

1. Clic en el botón **◆** (naranja) en la barra lateral, o `Ctrl+Shift+C`
2. Se abre como tab en el área de trabajo
3. Interactúa con Claude Code directamente
4. Clic en **"Enviar archivo"** para pasar el archivo activo como contexto

> Requiere `claude` instalado: `npm install -g @anthropic-ai/claude-code`

### Usar Gemini CLI

1. Clic en el botón **◈** (azul) en la barra lateral, o `Ctrl+Shift+G`
2. Se abre como tab en el área de trabajo

> Requiere `gemini` instalado: `npm install -g @google/gemini-cli`

### Conectar por FTP / SFTP

1. Clic en el ícono de **FTP** en la barra lateral
2. Clic en **"+ Nueva conexión"**
3. Ingresa host, puerto, usuario y contraseña
4. Selecciona protocolo FTP o SFTP
5. Clic en **Conectar** — se abre el explorador remoto como tab

### Hacer peticiones API

1. Clic en el ícono de **API** (rayo) en la barra lateral
2. Clic en **"+ Nueva petición"**
3. Selecciona método (GET, POST, PUT…) e ingresa la URL
4. Agrega headers, params o body según necesites
5. Clic en **Enviar** — la respuesta aparece en el panel inferior

### Ver qué llama una función (Flujos → Funciones y llamadas)

1. Abre la carpeta del proyecto y la pestaña **Flujos**
2. Pulsa **Funciones y llamadas** (la primera vez analiza el proyecto: unos segundos)
3. Escribe en el buscador, por ejemplo `login`, y elige la función, la ruta o el archivo; o elige una ruta de **Puntos de entrada**
4. A la izquierda ves quién la llama y a la derecha qué llama; **doble clic** en una caja la pone en el centro y **clic** muestra su código
5. **Abrir en la línea** lleva al editor; **✨ Explicar cómo funciona** pide a la IA que explique la cadena
6. Si cambiaste mucho código, pulsa **↻ Reanalizar**

### Diseñar una página Vue/Quasar existente

1. En **Flujos → Mapa del proyecto**, selecciona el archivo `.vue` y pulsa **Abrir en Diseño** (se abre su pestaña 🎨)
2. Selecciona un elemento: si es parte de un `v-if`, la barra **Rama visible** permite elegir qué estado ver; si es un componente, **↪** lo abre en otra pestaña; si tiene `@click`, **ƒ … ↗** muestra su cadena en Flujos
3. **</> Código** muestra el archivo que se guardará; edítalo y pulsa **Aplicar al diseño** (Ctrl+Enter)
4. **▶ Vista previa** muestra tu app real; si tu servidor de desarrollo no está corriendo, el panel te sugiere cómo arrancarlo
5. **Guardar en el archivo** escribe el `.vue` (con copia `.owee.bak`) y actualiza la pestaña de código de ese archivo si está abierta

> El lienzo no ejecuta Vue: los `v-for` se ven una vez y las expresiones `{{ }}` que no son traducciones se muestran tal cual. Para ver el resultado real usa **▶ Vista previa**.

---

## Atajos de teclado

| Atajo | Acción |
|-------|--------|
| `Ctrl+B` | Mostrar/ocultar explorador |
| `Ctrl+S` | Guardar archivo |
| `Ctrl+W` | Cerrar tab activo |
| `Ctrl+Tab` | Siguiente tab |
| `Ctrl+Shift+Tab` | Tab anterior |
| `Ctrl+F` | Buscar en archivo |
| `Ctrl+Shift+F` | Buscar en proyecto |
| `Ctrl+\`` | Abrir/cerrar terminal |
| `Ctrl+Shift+A` | Abrir AI Assistant |
| `Ctrl+Shift+C` | Abrir Claude Code CLI |
| `Ctrl+Shift+G` | Abrir Gemini CLI |
| `Ctrl+=` | Aumentar zoom |
| `Ctrl+-` | Reducir zoom |
| `Ctrl+0` | Resetear zoom |
| `Alt+Z` | Toggle word wrap |
| `F2` | Renombrar archivo (en explorador) |
| `Escape` | Cerrar menús / paneles |

---

## Tecnología

OweeCode está construido con tecnología moderna y de alto rendimiento:

| Capa | Tecnología |
|------|-----------|
| Backend / Sistema | **Rust** + Tauri 2 |
| Frontend / UI | **Vue 3** + TypeScript |
| Editor de código | **CodeMirror 6** |
| Terminal | **xterm.js** + PTY nativo |
| Base de datos | **sqlx** (MySQL/PostgreSQL/SQLite) |
| Empaquetado | Tauri Bundler (.deb, .exe, .dmg) |

---

## Soporte y contacto

¿Tienes dudas, sugerencias o encontraste un bug?

- 📧 **Email**: [hector@oweeme.com](mailto:hector@oweeme.com)
- 🌐 **Web**: [oweeme.com](https://oweeme.com)
- 🐛 **Issues**: [github.com/oweeme/oweecode/issues](https://github.com/oweeme/oweecode/issues)

---

<div align="center">

Desarrollado con ❤️ por **Héctor Martínez** — [oweeme.com](https://oweeme.com)

</div>
