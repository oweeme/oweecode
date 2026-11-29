// "Create project" templates: the folders and files of a new project for each language, the commands that
// prepare it (.venv, npm install, go mod tidy, cargo build…) with the language version the user picked, and
// how to run it. Pure functions: the window (NewProjectModal.vue) shows the plan, Rust writes the files
// (scaffold_project) and the setup runs in OweeCode's terminal so the user sees every step.

export type Lang = 'python' | 'node' | 'go' | 'rust' | 'php' | 'web'

export interface ToolVersion { version: string; path: string; source: string; venv: boolean; active: boolean; tk?: boolean }
export interface Toolchain { lang: Lang; versions: ToolVersion[]; tools: string[] }

export interface TemplateDef { id: string; lang: Lang; name: string; port?: number }

export const LANGS: { id: Lang; name: string; color: string }[] = [
  { id: 'python', name: 'Python', color: '#3572a5' },
  { id: 'node', name: 'JavaScript / Node', color: '#f7df1e' },
  { id: 'go', name: 'Go', color: '#00add8' },
  { id: 'rust', name: 'Rust', color: '#ce422b' },
  { id: 'php', name: 'PHP', color: '#8892be' },
  { id: 'web', name: 'HTML / CSS / JS', color: '#e44d26' },
]

export const TEMPLATES: TemplateDef[] = [
  { id: 'py-basic', lang: 'python', name: 'Python' },
  { id: 'py-tk', lang: 'python', name: 'Tkinter (escritorio)' },
  { id: 'py-fastapi', lang: 'python', name: 'FastAPI', port: 8000 },
  { id: 'py-flask', lang: 'python', name: 'Flask', port: 5000 },
  { id: 'py-django', lang: 'python', name: 'Django', port: 8000 },
  { id: 'node-basic', lang: 'node', name: 'Node.js' },
  { id: 'node-express', lang: 'node', name: 'Express API', port: 3000 },
  { id: 'node-vue', lang: 'node', name: 'Vue 3 + Vite', port: 5173 },
  { id: 'node-quasar', lang: 'node', name: 'Quasar + Vite', port: 5173 },
  { id: 'node-react', lang: 'node', name: 'React + Vite', port: 5173 },
  { id: 'go-cli', lang: 'go', name: 'Go' },
  { id: 'go-api', lang: 'go', name: 'Go API (net/http)', port: 8080 },
  { id: 'rust-bin', lang: 'rust', name: 'Rust' },
  { id: 'rust-lib', lang: 'rust', name: 'Rust (librería)' },
  { id: 'rust-axum', lang: 'rust', name: 'Axum API', port: 3000 },
  { id: 'php-basic', lang: 'php', name: 'PHP (MVC simple)', port: 8000 },
  { id: 'php-api', lang: 'php', name: 'PHP API JSON', port: 8000 },
  { id: 'web-static', lang: 'web', name: 'HTML + CSS + JS', port: 8080 },
]

export interface ProjectOptions {
  name: string
  /** absolute folder of the new project */
  dir: string
  template: string
  version?: ToolVersion | null
  git?: boolean
  install?: boolean
  /** node: npm | pnpm | yarn | bun */
  pm?: string
  /** python: make the .venv with uv instead of python -m venv */
  uv?: boolean
  /** go: module path (default: the project name) */
  module?: string
  /** a version manager to pin the version with (writes mise.toml when 'mise') */
  mise?: boolean
  /** run inside a container (Podman/Docker) with this image tag instead of the local toolchain */
  container?: ContainerOptions | null
  /** local mode: databases that run in containers next to the code (compose.yaml with only them) */
  services?: Service[]
  /** compose command for those services ("podman compose"…) */
  compose?: string
  /** host ports for those services (free ones, picked by the window) */
  ports?: Ports
}

export interface NewFile { path: string; content: string; exec?: boolean }
export interface RunCmd { label: string; command: string; port?: number }
export interface ProjectPlan { files: NewFile[]; setup: string[]; run: RunCmd[]; open: string; warnings: string[] }

import { containerize, imageOf, serviceDeps, servicesOnly, SERVICES, tagVersion, type ContainerOptions, type Ports, type Service } from './projectContainer'
import { applyDbPatch, dbPatch, localUrl } from './projectDb'

// ── names ──────────────────────────────────────────────────────────────────
/** "Mi Tienda 2" -> "mi-tienda-2": folder, npm, crate and module names. */
export function slug(name: string): string {
  return name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
    .replace(/[^a-z0-9._-]+/g, '-').replace(/^[-._]+|[-._]+$/g, '').replace(/-{2,}/g, '-') || 'proyecto'
}
/** Name usable as a Python package / Rust lib: "mi-tienda" -> "mi_tienda" (never starts with a digit). */
export const ident = (name: string) => { const s = slug(name).replace(/[-.]/g, '_'); return /^\d/.test(s) ? `p_${s}` : s }
export const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
const majorMinor = (v?: string) => (v ?? '').match(/^\d+\.\d+/)?.[0] ?? ''
const major = (v?: string) => (v ?? '').match(/^\d+/)?.[0] ?? ''
const binDir = (p: string) => p.slice(0, p.lastIndexOf('/'))

// ── shared files ───────────────────────────────────────────────────────────
const GITIGNORE: Record<Lang, string> = {
  python: '.venv/\n__pycache__/\n*.py[cod]\n.pytest_cache/\n.mypy_cache/\n.ruff_cache/\n*.egg-info/\ndist/\nbuild/\n.env\n*.sqlite3\n',
  node: 'node_modules/\ndist/\n.vite/\n.quasar/\ncoverage/\n*.log\n.env\n.env.*\n!.env.example\n',
  go: '/bin/\n*.exe\n*.test\n*.out\ncoverage.*\n.env\n',
  rust: '/target/\n**/*.rs.bk\n.env\n',
  php: '/vendor/\n.env\n*.log\n/storage/cache/\n',
  web: '.DS_Store\n*.log\n',
}

function readme(title: string, lang: string, desc: string, run: RunCmd[], setup: string[], tree: string[]) {
  return `# ${title}

${desc}

## Estructura

\`\`\`
${tree.join('\n')}
\`\`\`

## Preparar

${setup.length ? '```bash\n' + setup.join('\n') + '\n```' : 'No necesita instalar nada.'}

## Ejecutar

${run.map(r => `- ${r.label}:\n\n  \`\`\`bash\n  ${r.command}\n  \`\`\`${r.port ? `\n\n  Abre http://localhost:${r.port}` : ''}`).join('\n\n')}

---
Creado con OweeCode (${lang}).
`
}

/** Folder tree for the README and the window's preview: "app/", "  main.py"… */
export function fileTree(files: NewFile[]): string[] {
  const paths = files.map(f => f.path).sort((a, b) => {
    const pa = a.split('/'), pb = b.split('/')
    for (let i = 0; i < Math.min(pa.length, pb.length); i++) {
      if (pa[i] === pb[i]) continue
      const da = i < pa.length - 1 || a.endsWith('/'), db = i < pb.length - 1 || b.endsWith('/')
      if (da !== db) return da ? -1 : 1
      return pa[i].localeCompare(pb[i])
    }
    return pa.length - pb.length
  })
  const out: string[] = []
  const seen = new Set<string>()
  for (const p of paths) {
    const parts = p.replace(/\/$/, '').split('/')
    for (let i = 0; i < parts.length; i++) {
      const key = parts.slice(0, i + 1).join('/')
      if (seen.has(key)) continue
      seen.add(key)
      const dir = i < parts.length - 1 || p.endsWith('/')
      out.push(`${'  '.repeat(i)}${parts[i]}${dir ? '/' : ''}`)
    }
  }
  return out
}

// ── per language ───────────────────────────────────────────────────────────
interface Built { files: NewFile[]; setup: string[]; run: RunCmd[]; open: string; desc: string; warnings: string[] }

function python(o: ProjectOptions, t: TemplateDef, title: string): Built {
  const v = o.version
  const files: NewFile[] = []
  const warnings: string[] = []
  const py = '.venv/bin/python'
  let reqs: string[] = []
  let run: RunCmd[] = []
  let open = 'app/main.py'
  let desc = ''
  if (t.id === 'py-basic') {
    desc = 'Proyecto Python con su entorno virtual (.venv), un paquete `app` y pruebas con pytest.'
    reqs = ['pytest']
    files.push(
      { path: 'app/__init__.py', content: '' },
      { path: 'app/main.py', content: `"""Punto de entrada de ${title}."""\n\nfrom app.services.saludo import saludar\n\n\ndef main() -> None:\n    print(saludar("mundo"))\n\n\nif __name__ == "__main__":\n    main()\n` },
      { path: 'app/services/__init__.py', content: '' },
      { path: 'app/services/saludo.py', content: 'def saludar(nombre: str) -> str:\n    return f"Hola, {nombre}!"\n' },
      { path: 'tests/__init__.py', content: '' },
      { path: 'tests/test_saludo.py', content: 'from app.services.saludo import saludar\n\n\ndef test_saludar():\n    assert saludar("Ana") == "Hola, Ana!"\n' },
    )
    run = [{ label: 'Ejecutar', command: `${py} -m app.main` }, { label: 'Pruebas', command: `${py} -m pytest` }]
  } else if (t.id === 'py-tk') {
    desc = 'Aplicación de escritorio con Tkinter: `app/ui` tiene las ventanas, `app/services` la lógica (con pruebas). Tkinter viene con Python; en Ubuntu/Debian puede faltar el paquete `python3-tk`.'
    reqs = ['pytest']
    open = 'app/ui/ventana.py'
    files.push(
      { path: 'app/__init__.py', content: '' },
      { path: 'app/main.py', content: `"""Punto de entrada de ${title}."""\n\nfrom app.ui.ventana import Ventana\n\n\ndef main() -> None:\n    Ventana().mainloop()\n\n\nif __name__ == "__main__":\n    main()\n` },
      { path: 'app/ui/__init__.py', content: '' },
      { path: 'app/ui/ventana.py', content: `import tkinter as tk\nfrom tkinter import ttk\n\nfrom app.services.saludo import saludar\n\n\nclass Ventana(tk.Tk):\n    """Ventana principal: escribe un nombre y pulsa Saludar."""\n\n    def __init__(self) -> None:\n        super().__init__()\n        self.title(${JSON.stringify(title)})\n        self.geometry("380x180")\n        marco = ttk.Frame(self, padding=16)\n        marco.pack(fill="both", expand=True)\n        ttk.Label(marco, text="Tu nombre:").pack(anchor="w")\n        self.nombre = tk.StringVar(value="mundo")\n        entrada = ttk.Entry(marco, textvariable=self.nombre)\n        entrada.pack(fill="x", pady=6)\n        entrada.bind("<Return>", lambda _e: self.saludar())\n        ttk.Button(marco, text="Saludar", command=self.saludar).pack(anchor="e")\n        self.resultado = ttk.Label(marco, text="", font=("TkDefaultFont", 12, "bold"))\n        self.resultado.pack(anchor="w", pady=(10, 0))\n\n    def saludar(self) -> None:\n        self.resultado.config(text=saludar(self.nombre.get().strip() or "mundo"))\n` },
      { path: 'app/services/__init__.py', content: '' },
      { path: 'app/services/saludo.py', content: 'def saludar(nombre: str) -> str:\n    return f"Hola, {nombre}!"\n' },
      { path: 'tests/__init__.py', content: '' },
      { path: 'tests/test_saludo.py', content: 'from app.services.saludo import saludar\n\n\ndef test_saludar():\n    assert saludar("Ana") == "Hola, Ana!"\n' },
    )
    if (v && v.tk === false) warnings.push('tk')
    run = [{ label: 'Abrir la ventana', command: `${py} -m app.main` }, { label: 'Pruebas', command: `${py} -m pytest` }]
  } else if (t.id === 'py-fastapi') {
    desc = 'API con FastAPI: rutas en `app/routers`, modelos Pydantic en `app/schemas` y pruebas con TestClient.'
    reqs = ['fastapi', 'uvicorn[standard]', 'pytest', 'httpx']
    files.push(
      { path: 'app/__init__.py', content: '' },
      { path: 'app/main.py', content: `from fastapi import FastAPI\n\nfrom app.routers import items\n\napp = FastAPI(title="${title}")\napp.include_router(items.router)\n\n\n@app.get("/health")\ndef health() -> dict:\n    return {"ok": True}\n` },
      { path: 'app/routers/__init__.py', content: '' },
      { path: 'app/routers/items.py', content: `from fastapi import APIRouter, HTTPException\n\nfrom app.schemas.item import Item\n\nrouter = APIRouter(prefix="/items", tags=["items"])\n_items: dict[int, Item] = {}\n\n\n@router.get("/")\ndef listar() -> list[Item]:\n    return list(_items.values())\n\n\n@router.post("/", status_code=201)\ndef crear(item: Item) -> Item:\n    _items[item.id] = item\n    return item\n\n\n@router.get("/{item_id}")\ndef ver(item_id: int) -> Item:\n    if item_id not in _items:\n        raise HTTPException(404, "No existe")\n    return _items[item_id]\n` },
      { path: 'app/schemas/__init__.py', content: '' },
      { path: 'app/schemas/item.py', content: 'from pydantic import BaseModel\n\n\nclass Item(BaseModel):\n    id: int\n    nombre: str\n    precio: float = 0\n' },
      { path: 'tests/__init__.py', content: '' },
      { path: 'tests/test_api.py', content: 'from fastapi.testclient import TestClient\n\nfrom app.main import app\n\nclient = TestClient(app)\n\n\ndef test_health():\n    assert client.get("/health").json() == {"ok": True}\n\n\ndef test_items():\n    assert client.post("/items/", json={"id": 1, "nombre": "Té"}).status_code == 201\n    assert client.get("/items/1").json()["nombre"] == "Té"\n' },
      { path: '.env.example', content: '# Variables de entorno\nAPP_ENV=dev\n' },
    )
    run = [{ label: 'Servidor de desarrollo', command: `.venv/bin/uvicorn app.main:app --reload --port ${t.port}`, port: t.port }, { label: 'Pruebas', command: `${py} -m pytest` }]
  } else if (t.id === 'py-flask') {
    desc = 'Aplicación web con Flask: fábrica `create_app`, rutas en un blueprint, plantillas Jinja y archivos estáticos.'
    reqs = ['flask', 'pytest']
    open = 'app/routes.py'
    files.push(
      { path: 'app/__init__.py', content: 'from flask import Flask\n\n\ndef create_app() -> Flask:\n    app = Flask(__name__)\n    from app.routes import bp\n    app.register_blueprint(bp)\n    return app\n' },
      { path: 'app/routes.py', content: 'from flask import Blueprint, jsonify, render_template\n\nbp = Blueprint("main", __name__)\n\n\n@bp.get("/")\ndef inicio():\n    return render_template("index.html", titulo="' + title + '")\n\n\n@bp.get("/api/health")\ndef health():\n    return jsonify(ok=True)\n' },
      { path: 'app/templates/base.html', content: '<!doctype html>\n<html lang="es">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>{{ titulo }}</title>\n  <link rel="stylesheet" href="{{ url_for(\'static\', filename=\'style.css\') }}">\n</head>\n<body>\n  {% block content %}{% endblock %}\n</body>\n</html>\n' },
      { path: 'app/templates/index.html', content: '{% extends "base.html" %}\n{% block content %}\n<main>\n  <h1>{{ titulo }}</h1>\n  <p>Flask está funcionando.</p>\n</main>\n{% endblock %}\n' },
      { path: 'app/static/style.css', content: 'body { font-family: system-ui, sans-serif; margin: 0; }\nmain { max-width: 720px; margin: 48px auto; padding: 0 16px; }\n' },
      { path: 'tests/__init__.py', content: '' },
      { path: 'tests/test_app.py', content: 'from app import create_app\n\n\ndef test_health():\n    client = create_app().test_client()\n    assert client.get("/api/health").json == {"ok": True}\n' },
    )
    run = [{ label: 'Servidor de desarrollo', command: `.venv/bin/flask --app app run --debug --port ${t.port}`, port: t.port }, { label: 'Pruebas', command: `${py} -m pytest` }]
  } else {
    desc = 'Proyecto Django creado con `django-admin startproject` dentro de su .venv (carpeta de configuración `config/`).'
    reqs = ['django']
    open = 'requirements.txt'
    run = [{ label: 'Servidor de desarrollo', command: `${py} manage.py runserver ${t.port}`, port: t.port }, { label: 'Migraciones', command: `${py} manage.py migrate` }]
  }
  files.push({ path: 'requirements.txt', content: reqs.join('\n') + '\n' })
  files.push({ path: 'pyproject.toml', content: `[project]\nname = "${slug(o.name)}"\nversion = "0.1.0"\nrequires-python = ">=${majorMinor(v?.version) || '3.10'}"\ndependencies = []\n\n[tool.pytest.ini_options]\ntestpaths = ["tests"]\n` })
  if (v) files.push({ path: '.python-version', content: majorMinor(v.version) + '\n' })
  files.push({ path: '.vscode/settings.json', content: JSON.stringify({ 'python.defaultInterpreterPath': '.venv/bin/python', 'python.terminal.activateEnvironment': true }, null, 2) + '\n' })

  const setup: string[] = []
  if (o.install !== false) {
    if (o.uv) {
      setup.push(`uv venv --seed ${v ? `--python ${q(v.path)} ` : ''}.venv`)
      setup.push(`uv pip install --python ${py} -r requirements.txt`)
    } else if (v) {
      if (!v.venv) warnings.push('venv')
      setup.push(`${q(v.path)} -m venv .venv`)
      setup.push(`${py} -m pip install -r requirements.txt`)
    }
    if (setup.length && t.id === 'py-django') setup.push('.venv/bin/django-admin startproject config .')
  }
  return { files, setup, run, open, desc, warnings }
}

function node(o: ProjectOptions, t: TemplateDef, title: string): Built {
  const name = slug(o.name)
  const pm = o.pm || 'npm'
  const runScript = (s: string) => (pm === 'npm' ? `npm run ${s}` : pm === 'yarn' ? `yarn ${s}` : `${pm} run ${s}`)
  const files: NewFile[] = []
  const pkg: any = { name, version: '0.1.0', private: true, type: 'module', scripts: {}, dependencies: {}, devDependencies: {} }
  if (o.version) pkg.engines = { node: `>=${major(o.version.version)}` }
  let open = 'src/index.js'
  let desc = ''
  const html = (body: string, entry: string) => `<!doctype html>\n<html lang="es">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${title}</title>\n</head>\n<body>\n  ${body}\n  <script type="module" src="${entry}"></script>\n</body>\n</html>\n`
  if (t.id === 'node-basic') {
    desc = 'Proyecto Node.js con módulos ES, recarga automática (`node --watch`) y pruebas con `node --test`.'
    pkg.scripts = { dev: 'node --watch src/index.js', start: 'node src/index.js', test: 'node --test' }
    files.push(
      { path: 'src/index.js', content: `import { saludar } from './lib/saludo.js'\n\nconsole.log(saludar('mundo'))\n` },
      { path: 'src/lib/saludo.js', content: `export function saludar(nombre) {\n  return \`Hola, \${nombre}!\`\n}\n` },
      { path: 'test/saludo.test.js', content: `import { test } from 'node:test'\nimport assert from 'node:assert/strict'\nimport { saludar } from '../src/lib/saludo.js'\n\ntest('saluda', () => {\n  assert.equal(saludar('Ana'), 'Hola, Ana!')\n})\n` },
    )
  } else if (t.id === 'node-express') {
    desc = 'API con Express: rutas en `src/routes`, controladores en `src/controllers`, archivos estáticos en `public/`.'
    open = 'src/server.js'
    pkg.scripts = { dev: 'node --watch src/server.js', start: 'node src/server.js', test: 'node --test' }
    pkg.dependencies = { express: '^5.1.0' }
    files.push(
      { path: 'src/server.js', content: `import express from 'express'\nimport itemsRouter from './routes/items.js'\n\nconst app = express()\nconst PORT = process.env.PORT || ${t.port}\n\napp.use(express.json())\napp.use(express.static('public'))\napp.get('/api/health', (_req, res) => res.json({ ok: true }))\napp.use('/api/items', itemsRouter)\n\napp.listen(PORT, () => console.log(\`Servidor en http://localhost:\${PORT}\`))\n` },
      { path: 'src/routes/items.js', content: `import { Router } from 'express'\nimport * as items from '../controllers/itemsController.js'\n\nconst router = Router()\nrouter.get('/', items.listar)\nrouter.post('/', items.crear)\nrouter.get('/:id', items.ver)\n\nexport default router\n` },
      { path: 'src/controllers/itemsController.js', content: `const items = new Map()\n\nexport function listar(_req, res) {\n  res.json([...items.values()])\n}\n\nexport function crear(req, res) {\n  const { id, nombre } = req.body ?? {}\n  if (id == null || !nombre) return res.status(400).json({ error: 'id y nombre son obligatorios' })\n  items.set(String(id), { id, nombre })\n  res.status(201).json(items.get(String(id)))\n}\n\nexport function ver(req, res) {\n  const item = items.get(req.params.id)\n  if (!item) return res.status(404).json({ error: 'No existe' })\n  res.json(item)\n}\n` },
      { path: 'public/index.html', content: `<!doctype html>\n<html lang="es">\n<head><meta charset="utf-8"><title>${title}</title></head>\n<body>\n  <h1>${title}</h1>\n  <p>API en <a href="/api/health">/api/health</a></p>\n</body>\n</html>\n` },
      { path: '.env.example', content: `PORT=${t.port}\n` },
    )
  } else if (t.id === 'node-react') {
    desc = 'Aplicación React con Vite: componentes en `src/components`, estilos en `src/assets`.'
    open = 'src/App.jsx'
    pkg.scripts = { dev: 'vite', build: 'vite build', preview: 'vite preview' }
    pkg.dependencies = { react: '^19.1.0', 'react-dom': '^19.1.0' }
    pkg.devDependencies = { vite: '^7.0.0', '@vitejs/plugin-react': '^5.0.0' }
    files.push(
      { path: 'index.html', content: html('<div id="root"></div>', '/src/main.jsx') },
      { path: 'vite.config.js', content: `import { defineConfig } from 'vite'\nimport react from '@vitejs/plugin-react'\n\nexport default defineConfig({\n  plugins: [react()],\n  server: { port: ${t.port} },\n})\n` },
      { path: 'src/main.jsx', content: `import { StrictMode } from 'react'\nimport { createRoot } from 'react-dom/client'\nimport App from './App.jsx'\nimport './assets/style.css'\n\ncreateRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>)\n` },
      { path: 'src/App.jsx', content: `import Contador from './components/Contador.jsx'\n\nexport default function App() {\n  return (\n    <main>\n      <h1>${title}</h1>\n      <Contador />\n    </main>\n  )\n}\n` },
      { path: 'src/components/Contador.jsx', content: `import { useState } from 'react'\n\nexport default function Contador() {\n  const [n, setN] = useState(0)\n  return <button onClick={() => setN(n + 1)}>Clics: {n}</button>\n}\n` },
      { path: 'src/assets/style.css', content: 'body { font-family: system-ui, sans-serif; margin: 0; }\nmain { max-width: 720px; margin: 48px auto; padding: 0 16px; }\n' },
      { path: 'public/', content: '' },
    )
  } else {
    const quasar = t.id === 'node-quasar'
    desc = quasar
      ? 'Aplicación Quasar (Vue 3) con Vite: páginas en `src/pages`, componentes en `src/components`, router incluido.'
      : 'Aplicación Vue 3 con Vite: páginas en `src/pages`, componentes en `src/components`, router incluido.'
    open = 'src/pages/HomePage.vue'
    pkg.scripts = { dev: 'vite', build: 'vite build', preview: 'vite preview' }
    pkg.dependencies = { vue: '^3.5.0', 'vue-router': '^4.5.0', ...(quasar ? { quasar: '^2.18.0', '@quasar/extras': '^1.17.0' } : {}) }
    pkg.devDependencies = { vite: '^7.0.0', '@vitejs/plugin-vue': '^6.0.0', ...(quasar ? { '@quasar/vite-plugin': '^1.10.0', 'sass-embedded': '^1.89.0' } : {}) }
    files.push(
      { path: 'index.html', content: html('<div id="app"></div>', '/src/main.js') },
      { path: 'vite.config.js', content: quasar
        ? `import { defineConfig } from 'vite'\nimport vue from '@vitejs/plugin-vue'\nimport { quasar, transformAssetUrls } from '@quasar/vite-plugin'\n\nexport default defineConfig({\n  plugins: [vue({ template: { transformAssetUrls } }), quasar()],\n  server: { port: ${t.port} },\n})\n`
        : `import { defineConfig } from 'vite'\nimport vue from '@vitejs/plugin-vue'\n\nexport default defineConfig({\n  plugins: [vue()],\n  server: { port: ${t.port} },\n})\n` },
      { path: 'src/main.js', content: quasar
        ? `import { createApp } from 'vue'\nimport { Quasar, Notify } from 'quasar'\nimport '@quasar/extras/material-icons/material-icons.css'\nimport 'quasar/src/css/index.sass'\nimport App from './App.vue'\nimport router from './router'\n\ncreateApp(App).use(Quasar, { plugins: { Notify } }).use(router).mount('#app')\n`
        : `import { createApp } from 'vue'\nimport App from './App.vue'\nimport router from './router'\nimport './assets/style.css'\n\ncreateApp(App).use(router).mount('#app')\n` },
      { path: 'src/router/index.js', content: `import { createRouter, createWebHistory } from 'vue-router'\nimport HomePage from '../pages/HomePage.vue'\n\nexport default createRouter({\n  history: createWebHistory(),\n  routes: [{ path: '/', component: HomePage }],\n})\n` },
      { path: 'src/App.vue', content: quasar
        ? `<template>\n  <q-layout view="hHh lpR fFf">\n    <q-header elevated>\n      <q-toolbar>\n        <q-toolbar-title>${title}</q-toolbar-title>\n      </q-toolbar>\n    </q-header>\n    <q-page-container>\n      <router-view />\n    </q-page-container>\n  </q-layout>\n</template>\n`
        : `<template>\n  <header><h1>${title}</h1></header>\n  <router-view />\n</template>\n` },
      { path: 'src/pages/HomePage.vue', content: quasar
        ? `<script setup>\nimport { useQuasar } from 'quasar'\nimport ContadorBtn from '../components/ContadorBtn.vue'\n\nconst $q = useQuasar()\n</script>\n\n<template>\n  <q-page padding>\n    <q-card flat bordered>\n      <q-card-section>\n        <div class="text-h6">Bienvenido</div>\n        <p>Quasar está funcionando.</p>\n      </q-card-section>\n      <q-card-actions>\n        <ContadorBtn />\n        <q-btn flat label="Avisar" @click="$q.notify('Hola')" />\n      </q-card-actions>\n    </q-card>\n  </q-page>\n</template>\n`
        : `<script setup>\nimport ContadorBtn from '../components/ContadorBtn.vue'\n</script>\n\n<template>\n  <main>\n    <p>Vue está funcionando.</p>\n    <ContadorBtn />\n  </main>\n</template>\n` },
      { path: 'src/components/ContadorBtn.vue', content: quasar
        ? `<script setup>\nimport { ref } from 'vue'\n\nconst n = ref(0)\n</script>\n\n<template>\n  <q-btn color="primary" :label="\`Clics: \${n}\`" @click="n++" />\n</template>\n`
        : `<script setup>\nimport { ref } from 'vue'\n\nconst n = ref(0)\n</script>\n\n<template>\n  <button @click="n++">Clics: {{ n }}</button>\n</template>\n` },
      ...(quasar ? [] : [{ path: 'src/assets/style.css', content: 'body { font-family: system-ui, sans-serif; margin: 0; }\nheader, main { max-width: 720px; margin: 24px auto; padding: 0 16px; }\n' }]),
      { path: 'public/', content: '' },
    )
  }
  for (const k of ['dependencies', 'devDependencies']) if (!Object.keys(pkg[k]).length) delete pkg[k]
  files.push({ path: 'package.json', content: JSON.stringify(pkg, null, 2) + '\n' })
  if (o.version) files.push({ path: '.nvmrc', content: major(o.version.version) + '\n' })
  const setup = o.install !== false ? [pm === 'yarn' ? 'yarn' : `${pm} install`] : []
  const run: RunCmd[] = [{ label: t.id === 'node-basic' ? 'Ejecutar con recarga' : 'Servidor de desarrollo', command: runScript('dev'), port: t.port }]
  if (pkg.scripts.test) run.push({ label: 'Pruebas', command: pm === 'npm' ? 'npm test' : `${pm} test` })
  if (pkg.scripts.build) run.push({ label: 'Compilar', command: runScript('build') })
  return { files, setup, run, open, desc, warnings: [] }
}

function go(o: ProjectOptions, t: TemplateDef): Built {
  const name = slug(o.name)
  const mod = (o.module || name).trim()
  const files: NewFile[] = []
  const goVer = majorMinor(o.version?.version) || '1.22'
  files.push({ path: 'go.mod', content: `module ${mod}\n\ngo ${goVer}\n` })
  let run: RunCmd[]
  let open: string
  let desc: string
  if (t.id === 'go-api') {
    desc = 'API en Go solo con la librería estándar (rutas con método de Go 1.22+): `cmd/server` arranca, `internal/handlers` atiende.'
    open = 'internal/handlers/items.go'
    files.push(
      { path: 'cmd/server/main.go', content: `package main\n\nimport (\n\t"log"\n\t"net/http"\n\t"os"\n\n\t"${mod}/internal/handlers"\n)\n\nfunc main() {\n\tport := os.Getenv("PORT")\n\tif port == "" {\n\t\tport = "${t.port}"\n\t}\n\tmux := http.NewServeMux()\n\thandlers.Register(mux)\n\tlog.Printf("Servidor en http://localhost:%s", port)\n\tlog.Fatal(http.ListenAndServe(":"+port, mux))\n}\n` },
      { path: 'internal/handlers/items.go', content: `package handlers\n\nimport (\n\t"encoding/json"\n\t"net/http"\n\t"sync"\n)\n\ntype Item struct {\n\tID     string \`json:"id"\`\n\tNombre string \`json:"nombre"\`\n}\n\nvar (\n\tmu    sync.Mutex\n\titems = map[string]Item{}\n)\n\nfunc Register(mux *http.ServeMux) {\n\tmux.HandleFunc("GET /api/health", health)\n\tmux.HandleFunc("GET /api/items", listar)\n\tmux.HandleFunc("POST /api/items", crear)\n\tmux.HandleFunc("GET /api/items/{id}", ver)\n}\n\nfunc writeJSON(w http.ResponseWriter, code int, v any) {\n\tw.Header().Set("Content-Type", "application/json")\n\tw.WriteHeader(code)\n\t_ = json.NewEncoder(w).Encode(v)\n}\n\nfunc health(w http.ResponseWriter, _ *http.Request) {\n\twriteJSON(w, http.StatusOK, map[string]bool{"ok": true})\n}\n\nfunc listar(w http.ResponseWriter, _ *http.Request) {\n\tmu.Lock()\n\tdefer mu.Unlock()\n\tout := make([]Item, 0, len(items))\n\tfor _, it := range items {\n\t\tout = append(out, it)\n\t}\n\twriteJSON(w, http.StatusOK, out)\n}\n\nfunc crear(w http.ResponseWriter, r *http.Request) {\n\tvar it Item\n\tif err := json.NewDecoder(r.Body).Decode(&it); err != nil || it.ID == "" {\n\t\twriteJSON(w, http.StatusBadRequest, map[string]string{"error": "id y nombre son obligatorios"})\n\t\treturn\n\t}\n\tmu.Lock()\n\titems[it.ID] = it\n\tmu.Unlock()\n\twriteJSON(w, http.StatusCreated, it)\n}\n\nfunc ver(w http.ResponseWriter, r *http.Request) {\n\tmu.Lock()\n\tit, ok := items[r.PathValue("id")]\n\tmu.Unlock()\n\tif !ok {\n\t\twriteJSON(w, http.StatusNotFound, map[string]string{"error": "No existe"})\n\t\treturn\n\t}\n\twriteJSON(w, http.StatusOK, it)\n}\n` },
      { path: 'internal/handlers/items_test.go', content: `package handlers\n\nimport (\n\t"net/http"\n\t"net/http/httptest"\n\t"testing"\n)\n\nfunc TestHealth(t *testing.T) {\n\tmux := http.NewServeMux()\n\tRegister(mux)\n\trec := httptest.NewRecorder()\n\tmux.ServeHTTP(rec, httptest.NewRequest("GET", "/api/health", nil))\n\tif rec.Code != http.StatusOK {\n\t\tt.Fatalf("código %d", rec.Code)\n\t}\n}\n` },
    )
    run = [{ label: 'Servidor', command: 'go run ./cmd/server', port: t.port }, { label: 'Pruebas', command: 'go test ./...' }, { label: 'Compilar', command: `go build -o bin/server ./cmd/server` }]
  } else {
    desc = 'Programa Go con la estructura habitual: `cmd/' + name + '` (main) e `internal/` (lógica y pruebas).'
    open = `cmd/${name}/main.go`
    files.push(
      { path: `cmd/${name}/main.go`, content: `package main\n\nimport (\n\t"fmt"\n\n\t"${mod}/internal/saludo"\n)\n\nfunc main() {\n\tfmt.Println(saludo.Saludar("mundo"))\n}\n` },
      { path: 'internal/saludo/saludo.go', content: `package saludo\n\nimport "fmt"\n\n// Saludar devuelve un saludo para nombre.\nfunc Saludar(nombre string) string {\n\treturn fmt.Sprintf("Hola, %s!", nombre)\n}\n` },
      { path: 'internal/saludo/saludo_test.go', content: `package saludo\n\nimport "testing"\n\nfunc TestSaludar(t *testing.T) {\n\tif got := Saludar("Ana"); got != "Hola, Ana!" {\n\t\tt.Fatalf("obtuve %q", got)\n\t}\n}\n` },
    )
    run = [{ label: 'Ejecutar', command: `go run ./cmd/${name}` }, { label: 'Pruebas', command: 'go test ./...' }, { label: 'Compilar', command: `go build -o bin/${name} ./cmd/${name}` }]
  }
  return { files, setup: o.install !== false ? ['go mod tidy', 'go build ./...'] : [], run, open, desc, warnings: [] }
}

function rust(o: ProjectOptions, t: TemplateDef): Built {
  const name = slug(o.name).replace(/\./g, '-')
  const lib = ident(o.name)
  const files: NewFile[] = []
  let deps = ''
  let run: RunCmd[]
  let open = 'src/main.rs'
  let desc: string
  if (t.id === 'rust-lib') {
    desc = 'Librería Rust con pruebas unitarias y de integración (`tests/`).'
    open = 'src/lib.rs'
    files.push(
      { path: 'src/lib.rs', content: `//! ${o.name}\n\n/// Devuelve un saludo para \`nombre\`.\npub fn saludar(nombre: &str) -> String {\n    format!("Hola, {nombre}!")\n}\n\n#[cfg(test)]\nmod tests {\n    use super::*;\n\n    #[test]\n    fn saluda() {\n        assert_eq!(saludar("Ana"), "Hola, Ana!");\n    }\n}\n` },
      { path: 'tests/integracion.rs', content: `#[test]\nfn saluda_desde_fuera() {\n    assert!(${lib}::saludar("mundo").contains("mundo"));\n}\n` },
    )
    run = [{ label: 'Pruebas', command: 'cargo test' }, { label: 'Compilar', command: 'cargo build --release' }]
  } else if (t.id === 'rust-axum') {
    desc = 'API web con Axum y Tokio: rutas en `src/routes.rs`, arranque en `src/main.rs`.'
    open = 'src/routes.rs'
    deps = `axum = "0.8"\ntokio = { version = "1", features = ["full"] }\nserde = { version = "1", features = ["derive"] }\nserde_json = "1"\n`
    files.push(
      { path: 'src/main.rs', content: `mod routes;\n\n#[tokio::main]\nasync fn main() {\n    let port = std::env::var("PORT").unwrap_or_else(|_| "${t.port}".into());\n    let listener = tokio::net::TcpListener::bind(format!("0.0.0.0:{port}")).await.unwrap();\n    println!("Servidor en http://localhost:{port}");\n    axum::serve(listener, routes::app()).await.unwrap();\n}\n` },
      { path: 'src/routes.rs', content: `use axum::{extract::Path, http::StatusCode, routing::get, Json, Router};\nuse serde::{Deserialize, Serialize};\nuse std::sync::{Arc, Mutex};\n\n#[derive(Clone, Serialize, Deserialize)]\npub struct Item {\n    pub id: u32,\n    pub nombre: String,\n}\n\ntype Db = Arc<Mutex<Vec<Item>>>;\n\npub fn app() -> Router {\n    let db: Db = Arc::default();\n    Router::new()\n        .route("/api/health", get(|| async { Json(serde_json::json!({ "ok": true })) }))\n        .route("/api/items", get(listar).post(crear))\n        .route("/api/items/{id}", get(ver))\n        .with_state(db)\n}\n\nasync fn listar(axum::extract::State(db): axum::extract::State<Db>) -> Json<Vec<Item>> {\n    Json(db.lock().unwrap().clone())\n}\n\nasync fn crear(axum::extract::State(db): axum::extract::State<Db>, Json(item): Json<Item>) -> (StatusCode, Json<Item>) {\n    db.lock().unwrap().push(item.clone());\n    (StatusCode::CREATED, Json(item))\n}\n\nasync fn ver(axum::extract::State(db): axum::extract::State<Db>, Path(id): Path<u32>) -> Result<Json<Item>, StatusCode> {\n    db.lock().unwrap().iter().find(|i| i.id == id).cloned().map(Json).ok_or(StatusCode::NOT_FOUND)\n}\n` },
    )
    run = [{ label: 'Servidor', command: 'cargo run', port: t.port }, { label: 'Pruebas', command: 'cargo test' }]
  } else {
    desc = 'Programa Rust: `src/main.rs` usa la lógica de `src/lib.rs`, que tiene sus pruebas.'
    files.push(
      { path: 'src/main.rs', content: `fn main() {\n    println!("{}", ${lib}::saludar("mundo"));\n}\n` },
      { path: 'src/lib.rs', content: `/// Devuelve un saludo para \`nombre\`.\npub fn saludar(nombre: &str) -> String {\n    format!("Hola, {nombre}!")\n}\n\n#[cfg(test)]\nmod tests {\n    #[test]\n    fn saluda() {\n        assert_eq!(super::saludar("Ana"), "Hola, Ana!");\n    }\n}\n` },
    )
    run = [{ label: 'Ejecutar', command: 'cargo run' }, { label: 'Pruebas', command: 'cargo test' }, { label: 'Compilar', command: 'cargo build --release' }]
  }
  files.push({ path: 'Cargo.toml', content: `[package]\nname = "${name}"\nversion = "0.1.0"\nedition = "2021"\n\n[dependencies]\n${deps}` })
  const v = o.version
  if (v && v.source === 'rustup') files.push({ path: 'rust-toolchain.toml', content: `[toolchain]\nchannel = "${v.path}"\ncomponents = ["rustfmt", "clippy"]\n` })
  return { files, setup: o.install !== false ? ['cargo build'] : [], run, open, desc, warnings: [] }
}

function php(o: ProjectOptions, t: TemplateDef, title: string, hasComposer: boolean): Built {
  const v = o.version
  const phpBin = v && !v.active ? q(v.path) : 'php'
  const files: NewFile[] = []
  const autoload = `<?php\n// Carga las clases de src/ (con Composer usa vendor/autoload.php; sin Composer, este cargador simple).\nif (is_file(__DIR__ . '/../vendor/autoload.php')) {\n    require __DIR__ . '/../vendor/autoload.php';\n} else {\n    spl_autoload_register(function (string $class): void {\n        $prefix = 'App\\\\';\n        if (strncmp($class, $prefix, strlen($prefix)) !== 0) return;\n        $file = __DIR__ . '/../src/' . str_replace('\\\\', '/', substr($class, strlen($prefix))) . '.php';\n        if (is_file($file)) require $file;\n    });\n}\n$config = require __DIR__ . '/../config/config.php';\n`
  let open: string
  let desc: string
  if (t.id === 'php-api') {
    desc = 'API JSON en PHP sin framework: `public/index.php` recibe todo, `src/Router.php` reparte y `src/Controllers` responde.'
    open = 'src/Controllers/ItemController.php'
    files.push(
      { path: 'public/index.php', content: `<?php\ndeclare(strict_types=1);\n\nrequire __DIR__ . '/../bootstrap/app.php';\n\nuse App\\Router;\nuse App\\Controllers\\ItemController;\n\nheader('Content-Type: application/json; charset=utf-8');\n\n$router = new Router();\n$router->get('/api/health', fn() => ['ok' => true]);\n$router->get('/api/items', [ItemController::class, 'index']);\n$router->post('/api/items', [ItemController::class, 'store']);\n$router->get('/api/items/{id}', [ItemController::class, 'show']);\n\n$router->dispatch($_SERVER['REQUEST_METHOD'], parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/');\n` },
      { path: 'src/Router.php', content: `<?php\ndeclare(strict_types=1);\n\nnamespace App;\n\nfinal class Router\n{\n    /** @var array<string, array<string, callable|array>> */\n    private array $routes = [];\n\n    public function get(string $path, callable|array $handler): void { $this->routes['GET'][$path] = $handler; }\n    public function post(string $path, callable|array $handler): void { $this->routes['POST'][$path] = $handler; }\n\n    public function dispatch(string $method, string $uri): void\n    {\n        foreach ($this->routes[$method] ?? [] as $path => $handler) {\n            $re = '#^' . preg_replace('#\\{(\\w+)\\}#', '(?P<$1>[^/]+)', $path) . '$#';\n            if (!preg_match($re, $uri, $m)) continue;\n            $params = array_filter($m, 'is_string', ARRAY_FILTER_USE_KEY);\n            if (is_array($handler)) $handler = [new $handler[0](), $handler[1]];\n            echo json_encode($handler(...$params), JSON_UNESCAPED_UNICODE);\n            return;\n        }\n        http_response_code(404);\n        echo json_encode(['error' => 'Ruta no encontrada']);\n    }\n}\n` },
      { path: 'src/Controllers/ItemController.php', content: `<?php\ndeclare(strict_types=1);\n\nnamespace App\\Controllers;\n\nfinal class ItemController\n{\n    private string $file = __DIR__ . '/../../storage/items.json';\n\n    private function all(): array\n    {\n        return is_file($this->file) ? json_decode((string) file_get_contents($this->file), true) : [];\n    }\n\n    public function index(): array\n    {\n        return array_values($this->all());\n    }\n\n    public function store(): array\n    {\n        $data = json_decode((string) file_get_contents('php://input'), true) ?? [];\n        if (empty($data['id']) || empty($data['nombre'])) {\n            http_response_code(400);\n            return ['error' => 'id y nombre son obligatorios'];\n        }\n        $items = $this->all();\n        $items[(string) $data['id']] = ['id' => $data['id'], 'nombre' => $data['nombre']];\n        file_put_contents($this->file, json_encode($items, JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE));\n        http_response_code(201);\n        return $items[(string) $data['id']];\n    }\n\n    public function show(string $id): array\n    {\n        $items = $this->all();\n        if (!isset($items[$id])) {\n            http_response_code(404);\n            return ['error' => 'No existe'];\n        }\n        return $items[$id];\n    }\n}\n` },
      { path: 'storage/.gitkeep', content: '' },
    )
  } else {
    desc = 'Sitio PHP con MVC simple: `public/` es lo único expuesto, `src/Controllers` decide, `views/` muestra.'
    open = 'src/Controllers/HomeController.php'
    files.push(
      { path: 'public/index.php', content: `<?php\ndeclare(strict_types=1);\n\nrequire __DIR__ . '/../bootstrap/app.php';\n\nuse App\\Controllers\\HomeController;\n\n$path = parse_url($_SERVER['REQUEST_URI'], PHP_URL_PATH) ?: '/';\n$home = new HomeController($config);\n\necho match ($path) {\n    '/' => $home->index(),\n    '/acerca' => $home->about(),\n    default => (function () { http_response_code(404); return 'Página no encontrada'; })(),\n};\n` },
      { path: 'public/css/style.css', content: 'body { font-family: system-ui, sans-serif; margin: 0; }\nmain { max-width: 720px; margin: 48px auto; padding: 0 16px; }\nnav a { margin-right: 12px; }\n' },
      { path: 'public/js/app.js', content: "console.log('Listo')\n" },
      { path: 'src/View.php', content: `<?php\ndeclare(strict_types=1);\n\nnamespace App;\n\nfinal class View\n{\n    public static function render(string $view, array $data = []): string\n    {\n        extract($data);\n        ob_start();\n        require __DIR__ . '/../views/' . $view . '.php';\n        $content = (string) ob_get_clean();\n        ob_start();\n        require __DIR__ . '/../views/layout.php';\n        return (string) ob_get_clean();\n    }\n}\n` },
      { path: 'src/Controllers/HomeController.php', content: `<?php\ndeclare(strict_types=1);\n\nnamespace App\\Controllers;\n\nuse App\\View;\n\nfinal class HomeController\n{\n    public function __construct(private array $config) {}\n\n    public function index(): string\n    {\n        return View::render('home', ['titulo' => $this->config['app_name']]);\n    }\n\n    public function about(): string\n    {\n        return View::render('about', ['titulo' => 'Acerca de']);\n    }\n}\n` },
      { path: 'views/layout.php', content: `<!doctype html>\n<html lang="es">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title><?= htmlspecialchars($titulo) ?></title>\n  <link rel="stylesheet" href="/css/style.css">\n</head>\n<body>\n  <main>\n    <nav><a href="/">Inicio</a><a href="/acerca">Acerca</a></nav>\n    <?= $content ?>\n  </main>\n  <script src="/js/app.js"></script>\n</body>\n</html>\n` },
      { path: 'views/home.php', content: `<h1><?= htmlspecialchars($titulo) ?></h1>\n<p>PHP está funcionando.</p>\n` },
      { path: 'views/about.php', content: `<h1><?= htmlspecialchars($titulo) ?></h1>\n<p>Página de ejemplo.</p>\n` },
    )
  }
  files.push(
    { path: 'bootstrap/app.php', content: autoload },
    { path: 'config/config.php', content: `<?php\nreturn [\n    'app_name' => ${JSON.stringify(title)},\n    'debug' => true,\n];\n` },
    { path: 'composer.json', content: JSON.stringify({ name: `local/${slug(o.name)}`, description: title, type: 'project', require: { php: `>=${majorMinor(v?.version) || '8.1'}` }, autoload: { 'psr-4': { 'App\\': 'src/' } } }, null, 2) + '\n' },
  )
  const run: RunCmd[] = [{ label: 'Servidor de PHP', command: `${phpBin} -S 127.0.0.1:${t.port} -t public`, port: t.port }]
  return { files, setup: o.install !== false && hasComposer ? ['composer dump-autoload'] : [], run, open, desc, warnings: [] }
}

function web(o: ProjectOptions, t: TemplateDef, title: string): Built {
  void o
  return {
    desc: 'Sitio estático: `index.html`, estilos en `css/`, scripts en `js/` e imágenes en `assets/`.',
    open: 'index.html',
    files: [
      { path: 'index.html', content: `<!doctype html>\n<html lang="es">\n<head>\n  <meta charset="utf-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1">\n  <title>${title}</title>\n  <link rel="stylesheet" href="css/style.css">\n</head>\n<body>\n  <header><h1>${title}</h1></header>\n  <main>\n    <p>Edita <code>index.html</code>, <code>css/style.css</code> y <code>js/main.js</code>.</p>\n    <button id="btn">Clics: 0</button>\n  </main>\n  <script src="js/main.js"></script>\n</body>\n</html>\n` },
      { path: 'css/style.css', content: ':root { --accent: #2a9d8f; }\nbody { font-family: system-ui, sans-serif; margin: 0; }\nheader, main { max-width: 720px; margin: 24px auto; padding: 0 16px; }\nbutton { background: var(--accent); color: #fff; border: 0; padding: 8px 14px; border-radius: 6px; cursor: pointer; }\n' },
      { path: 'js/main.js', content: "let n = 0\nconst btn = document.getElementById('btn')\nbtn.addEventListener('click', () => { btn.textContent = `Clics: ${++n}` })\n" },
      { path: 'assets/', content: '' },
    ],
    setup: [],
    run: [{ label: 'Servidor local', command: `python3 -m http.server ${t.port}`, port: t.port }],
    warnings: [],
  }
}

/** Everything needed to create the project: files (README, .gitignore… included), setup steps and run commands. */
/** Databases of the project: client libraries, the db module of the template and how to check it. */
function addServices(files: NewFile[], t: TemplateDef, services: Service[], mod: string, ports?: Ports): RunCmd[] {
  const deps = serviceDeps(t.lang, services)
  const req = files.find(f => f.path === 'requirements.txt')
  if (req && deps.length) req.content += deps.join('\n') + '\n'
  const pkg = files.find(f => f.path === 'package.json')
  if (pkg && deps.length) {
    const j = JSON.parse(pkg.content)
    const ver: Record<string, string> = { pg: '^8.13.0', mysql2: '^3.11.0', redis: '^4.7.0' }
    j.dependencies = { ...(j.dependencies ?? {}), ...Object.fromEntries(deps.map(d => [d, ver[d] ?? 'latest'])) }
    pkg.content = JSON.stringify(j, null, 2) + '\n'
  }
  const p = dbPatch(t.lang, t.id, services, mod, ports)
  if (!p) return []
  applyDbPatch(files, p)
  if (!p.check) return []
  const cmd = p.check.command.startsWith('GET ') ? `curl -s http://localhost:${t.port}${p.check.command.slice(4)}` : p.check.command
  return [{ label: p.check.label, command: cmd }]
}

export function buildProject(o: ProjectOptions, toolchain?: Toolchain | null): ProjectPlan {
  const t = TEMPLATES.find(x => x.id === o.template)
  if (!t) throw new Error(`Plantilla desconocida: ${o.template}`)
  const title = o.name.trim() || 'Proyecto'
  const tools = toolchain?.tools ?? []
  if (o.container) return buildContainerProject(o, t, title)
  const b = t.lang === 'python' ? python(o, t, title)
    : t.lang === 'node' ? node(o, t, title)
      : t.lang === 'go' ? go(o, t)
        : t.lang === 'rust' ? rust(o, t)
          : t.lang === 'php' ? php(o, t, title, tools.includes('composer'))
            : web(o, t, title)
  const files = b.files
  const v = o.version
  // databases in containers next to the local code
  const services = t.lang === 'web' ? [] : (o.services ?? [])
  const compose = o.compose || 'podman compose'
  let dbRun: RunCmd[] = []
  let svc: ReturnType<typeof servicesOnly> | null = null
  if (services.length) {
    const py = t.lang === 'python' ? '.venv/bin/python ' : ''
    dbRun = addServices(files, t, services, (o.module || slug(o.name)).trim(), o.ports).map(r => ({ ...r, command: r.command.startsWith('python ') ? py + r.command.slice(7) : r.command }))
    svc = servicesOnly(services, compose, o.ports)
    files.push(...svc.files)
    const env = `# Bases de datos (compose.yaml), desde tu computadora\n${services.map(s => `${SERVICES[s].envKey}=${localUrl(s, o.ports)}`).join('\n')}\n`
    const ex = files.find(f => f.path === '.env.example')
    if (ex) ex.content += '\n' + env
    else files.push({ path: '.env.example', content: env })
  }
  // pin the version for the version manager the user has
  if (o.mise && v && v.source === 'mise' && ['python', 'node', 'go'].includes(t.lang)) {
    files.push({ path: 'mise.toml', content: `[tools]\n${t.lang === 'go' ? 'go' : t.lang} = "${t.lang === 'node' ? major(v.version) : majorMinor(v.version)}"\n` })
  }
  // a non-default node/go/php: put its folder first in PATH for the setup and the run commands
  const pathPrefix = v && !v.active && ['node', 'go'].includes(t.lang) ? `PATH=${q(binDir(v.path))}:"$PATH" ` : ''
  const run = [...b.run, ...dbRun].map(r => ({ ...r, command: r.command.startsWith('.venv/') || r.command.startsWith("'") || r.command.startsWith('curl ') ? r.command : pathPrefix + r.command }))
  if (svc) run.push(...svc.run)
  const setup: string[] = []
  if (o.git) setup.push('git init -q')
  // the databases start first: they initialize while the dependencies install
  if (svc && o.install !== false) setup.push(...svc.setup)
  if (files.some(f => f.path === 'mise.toml') && tools.includes('mise')) setup.push('mise trust -q')
  if (pathPrefix && b.setup.length) setup.push(`export PATH=${q(binDir(v!.path))}:"$PATH"`)
  setup.push(...b.setup)
  if (t.lang === 'python' && b.setup.length) setup.push('. .venv/bin/activate')
  files.push({ path: '.gitignore', content: GITIGNORE[t.lang] })
  files.push({ path: '.oweecode.json', content: JSON.stringify({ template: t.id, language: t.lang, version: v?.version ?? null, ...(services.length ? { services, compose } : {}), run }, null, 2) + '\n' })
  const lang = LANGS.find(l => l.id === t.lang)!.name + (v ? ` ${v.version}` : '')
  // the README shows the tree with itself in it
  const withReadme = [...files, { path: 'README.md', content: '' }]
  files.push({ path: 'README.md', content: readme(title, lang, b.desc, run, setup.filter(s => s !== '. .venv/bin/activate' && s !== 'mise trust -q'), fileTree(withReadme.filter(f => !f.path.startsWith('.') || f.path === '.env.example'))) })
  return { files, setup, run, open: b.open, warnings: b.warnings }
}

/** Container mode: the language template's files (with the image's version), plus Containerfile, compose.yaml… */
function buildContainerProject(o: ProjectOptions, t: TemplateDef, title: string): ProjectPlan {
  const c = o.container!
  const ver = tagVersion(c.tag)
  const pseudo: ToolVersion | null = t.lang === 'web' || !ver ? null : { version: ver, path: '', source: 'container', venv: true, active: true }
  const b = t.lang === 'python' ? python({ ...o, version: pseudo, install: false, uv: false }, t, title)
    : t.lang === 'node' ? node({ ...o, version: pseudo, install: false, pm: 'npm' }, t, title)
      : t.lang === 'go' ? go({ ...o, version: pseudo, install: false }, t)
        : t.lang === 'rust' ? rust({ ...o, version: pseudo, install: false }, t)
          : t.lang === 'php' ? php({ ...o, version: pseudo, install: false }, t, title, false)
            : web(o, t, title)
  // drop what only makes sense with a local toolchain
  const files = b.files.filter(f => !['.vscode/settings.json', '.python-version', '.nvmrc'].includes(f.path))
  const dbRun = t.lang === 'web' ? [] : addServices(files, t, c.services, (o.module || slug(o.name)).trim(), c.ports)
  const k = containerize({ name: title, slug: slug(o.name), template: t.id, lang: t.lang, git: o.git, install: o.install }, c)
  for (const f of k.files) {
    const same = files.find(x => x.path === f.path)
    if (same) same.content += '\n' + f.content   // e.g. .env.example of the template + the services'
    else files.push(f)
  }
  // the database check runs inside the container too (curl stays on this computer: the port is published)
  for (const r of dbRun) k.run.splice(Math.max(1, k.run.length - 2), 0, r.command.startsWith('curl ') ? r : { ...r, command: `${c.compose} run --rm app ${r.command}` })
  files.push({ path: '.gitignore', content: GITIGNORE[t.lang] })
  const image = imageOf(t.lang, t.id === 'py-tk' ? c.tag.replace(/-slim$/, '') : c.tag)
  files.push({ path: '.oweecode.json', content: JSON.stringify({ template: t.id, language: t.lang, runtime: 'container', compose: c.compose, image, services: c.services, run: k.run }, null, 2) + '\n' })
  const desc = `${b.desc}\n\nCorre dentro de un contenedor (\`${image}\`): no hace falta instalar ${LANGS.find(l => l.id === t.lang)!.name} en tu computadora, solo Podman (o Docker) con compose. El código está en esta carpeta y se monta en el contenedor, así que lo editas como siempre. Para otra versión cambia la imagen en \`Containerfile\` y ejecuta \`${c.compose} build\`.${c.services.length && t.lang !== 'web' ? `\n\nServicios: ${c.services.join(', ')} (las direcciones están en \`.env.example\`).` : ''}`
  const withReadme = [...files, { path: 'README.md', content: '' }]
  files.push({ path: 'README.md', content: readme(title, `${LANGS.find(l => l.id === t.lang)!.name} · ${image}`, desc, k.run, k.setup, fileTree(withReadme.filter(f => !f.path.startsWith('.') || f.path === '.env.example'))) })
  return { files, setup: k.setup, run: k.run, open: b.open, warnings: [] }
}

/** One terminal line that goes to the new folder and runs the setup, stopping at the first failure. */
export function setupCommand(dir: string, setup: string[]): string {
  return [`cd ${q(dir)}`, ...setup].join(' && ')
}

/** How to install a language that is missing, or another version of it, with what this machine has. */
export function installHints(lang: Lang, tools: string[], version = ''): string[] {
  const v = version.trim()
  const has = (x: string) => tools.includes(x)
  const out: string[] = []
  if (lang === 'python') {
    if (has('uv')) out.push(`uv python install ${v || '3.13'}`)
    if (has('mise')) out.push(`mise install python@${v || '3.13'}`)
    if (has('pyenv')) out.push(`pyenv install ${v || '3.13'}`)
    if (!v) out.push('sudo apt install python3 python3-venv python3-pip')
    if (!has('uv')) out.push('curl -LsSf https://astral.sh/uv/install.sh | sh')
  } else if (lang === 'node') {
    if (has('mise')) out.push(`mise install node@${v || 'lts'}`)
    if (has('fnm')) out.push(`fnm install ${v || '--lts'}`)
    if (has('nvm')) out.push(`. ~/.nvm/nvm.sh && nvm install ${v || '--lts'}`)
    if (!v) out.push('sudo apt install nodejs npm')
  } else if (lang === 'go') {
    if (has('mise')) out.push(`mise install go@${v || 'latest'}`)
    if (!v) out.push('sudo apt install golang-go')
  } else if (lang === 'rust') {
    if (has('rustup')) out.push(`rustup toolchain install ${v || 'stable'}`)
    else out.push("curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y")
  } else if (lang === 'php') {
    if (v) out.push(`sudo apt install php${v}-cli`)
    out.push('sudo apt install php-cli php-mbstring php-xml php-curl composer')
  }
  return out
}
