import { describe, expect, it } from 'vitest'
import { buildProject, fileTree, ident, installHints, setupCommand, slug, TEMPLATES, type ToolVersion } from '../src/composables/projectTemplates'

const ver = (version: string, path: string, source = 'system', active = true, venv = true): ToolVersion => ({ version, path, source, active, venv })

describe('names', () => {
  it('makes safe folder and package names', () => {
    expect(slug('Mi Tienda Ñandú 2')).toBe('mi-tienda-nandu-2')
    expect(slug('  ../x  ')).toBe('x')
    expect(slug('***')).toBe('proyecto')
    expect(ident('mi-tienda')).toBe('mi_tienda')
    expect(ident('3d app')).toBe('p_3d_app')
  })
})

describe('buildProject', () => {
  it('every template has a README, .gitignore, its run commands and only relative paths', () => {
    for (const t of TEMPLATES) {
      const p = buildProject({ name: 'Demo App', dir: '/tmp/demo-app', template: t.id, git: true })
      const paths = p.files.map(f => f.path)
      expect(paths, t.id).toContain('README.md')
      expect(paths, t.id).toContain('.gitignore')
      expect(paths, t.id).toContain('.oweecode.json')
      expect(new Set(paths).size, t.id).toBe(paths.length)
      expect(paths.every(x => !x.startsWith('/') && !x.split('/').includes('..')), t.id).toBe(true)
      expect(p.run.length, t.id).toBeGreaterThan(0)
      expect(p.setup[0], t.id).toBe('git init -q')
      if (p.open !== 'requirements.txt') expect(paths, t.id).toContain(p.open)
    }
  })

  it('python: .venv with the chosen interpreter, or with uv', () => {
    const p = buildProject({ name: 'api', dir: '/d', template: 'py-fastapi', version: ver('3.12.3', '/usr/bin/python3.12') })
    expect(p.setup).toEqual(["'/usr/bin/python3.12' -m venv .venv", '.venv/bin/python -m pip install -r requirements.txt', '. .venv/bin/activate'])
    expect(p.files.find(f => f.path === '.python-version')?.content).toBe('3.12\n')
    expect(p.files.find(f => f.path === 'requirements.txt')?.content).toContain('fastapi')
    expect(p.run[0].command).toBe('.venv/bin/uvicorn app.main:app --reload --port 8000')
    const u = buildProject({ name: 'api', dir: '/d', template: 'py-basic', version: ver('3.13.1', '/home/u/.local/share/uv/python/cpython-3.13.1/bin/python3', 'uv', false), uv: true })
    expect(u.setup[0]).toBe("uv venv --seed --python '/home/u/.local/share/uv/python/cpython-3.13.1/bin/python3' .venv")
    const d = buildProject({ name: 'web', dir: '/d', template: 'py-django', version: ver('3.12.3', '/usr/bin/python3') })
    expect(d.setup).toContain('.venv/bin/django-admin startproject config .')
    const nv = buildProject({ name: 'x', dir: '/d', template: 'py-basic', version: ver('3.12.3', '/usr/bin/python3', 'system', true, false) })
    expect(nv.warnings).toContain('venv')
  })

  it('node: package manager, engines, and a non-default version first in PATH', () => {
    const p = buildProject({ name: 'Front', dir: '/d', template: 'node-vue', pm: 'pnpm', version: ver('22.11.0', '/home/u/.nvm/versions/node/v22.11.0/bin/node', 'nvm', false) })
    const pkg = JSON.parse(p.files.find(f => f.path === 'package.json')!.content)
    expect(pkg.name).toBe('front')
    expect(pkg.engines.node).toBe('>=22')
    expect(pkg.dependencies.vue).toBeTruthy()
    expect(p.files.find(f => f.path === '.nvmrc')?.content).toBe('22\n')
    expect(p.setup).toEqual([`export PATH='/home/u/.nvm/versions/node/v22.11.0/bin':"$PATH"`, 'pnpm install'])
    expect(p.run[0].command).toBe(`PATH='/home/u/.nvm/versions/node/v22.11.0/bin':"$PATH" pnpm run dev`)
    const q = buildProject({ name: 'q', dir: '/d', template: 'node-quasar' })
    expect(q.files.find(f => f.path === 'vite.config.js')?.content).toContain('@quasar/vite-plugin')
  })

  it('pins a mise version with mise.toml', () => {
    const p = buildProject({ name: 'g', dir: '/d', template: 'go-api', mise: true, version: ver('1.27.3', '/h/.local/share/mise/installs/go/1.27.3/bin/go', 'mise') }, { lang: 'go', versions: [], tools: ['mise'] })
    expect(p.files.find(f => f.path === 'mise.toml')?.content).toBe('[tools]\ngo = "1.27"\n')
    expect(p.files.find(f => f.path === 'go.mod')?.content).toBe('module g\n\ngo 1.27\n')
    expect(p.setup).toEqual(['mise trust -q', 'go mod tidy', 'go build ./...'])
  })

  it('rust: rust-toolchain.toml for the rustup channel', () => {
    const p = buildProject({ name: 'Mi CLI', dir: '/d', template: 'rust-bin', version: ver('nightly', 'nightly', 'rustup', false) })
    expect(p.files.find(f => f.path === 'rust-toolchain.toml')?.content).toContain('channel = "nightly"')
    expect(p.files.find(f => f.path === 'Cargo.toml')?.content).toContain('name = "mi-cli"')
    expect(p.files.find(f => f.path === 'src/main.rs')?.content).toContain('mi_cli::saludar')
  })

  it('php: works without composer and runs with the chosen php', () => {
    const p = buildProject({ name: 'Sitio', dir: '/d', template: 'php-basic', version: ver('8.1.2', '/usr/bin/php8.1', 'system', false) })
    expect(p.setup).toEqual([])
    expect(p.run[0].command).toBe("'/usr/bin/php8.1' -S 127.0.0.1:8000 -t public")
    expect(p.files.find(f => f.path === 'bootstrap/app.php')?.content).toContain('spl_autoload_register')
    const c = buildProject({ name: 'Sitio', dir: '/d', template: 'php-api' }, { lang: 'php', versions: [], tools: ['composer'] })
    expect(c.setup).toEqual(['composer dump-autoload'])
  })

  it('no install: only files', () => {
    expect(buildProject({ name: 'x', dir: '/d', template: 'node-express', install: false }).setup).toEqual([])
  })
})

describe('helpers', () => {
  it('draws the tree folders first', () => {
    expect(fileTree([{ path: 'README.md', content: '' }, { path: 'src/b.js', content: '' }, { path: 'src/a/x.js', content: '' }, { path: 'assets/', content: '' }]))
      .toEqual(['assets/', 'src/', '  a/', '    x.js', '  b.js', 'README.md'])
  })
  it('chains the setup in the new folder', () => {
    expect(setupCommand("/home/u/Mis Proyectos/it's", ['git init -q', 'npm install'])).toBe(`cd '/home/u/Mis Proyectos/it'\\''s' && git init -q && npm install`)
  })
  it('suggests installs with the tools at hand', () => {
    expect(installHints('python', ['uv'], '3.13')).toEqual(['uv python install 3.13'])
    expect(installHints('rust', [])[0]).toContain('rustup.rs')
    expect(installHints('node', ['mise'])).toContain('mise install node@lts')
  })
})

// OWEE_SCAFFOLD_OUT=/some/dir npx vitest run tests/projectTemplates.test.ts -> writes every template there to build them for real
describe.runIf(!!process.env.OWEE_SCAFFOLD_OUT)('write templates', () => {
  it('writes', async () => {
    const fs = await import('node:fs')
    const out = process.env.OWEE_SCAFFOLD_OUT!
    for (const t of TEMPLATES) {
      const dir = `${out}/${t.id}`
      const p = buildProject({ name: `demo ${t.id}`, dir, template: t.id, version: t.lang === 'python' ? ver('3.12.3', '/usr/bin/python3') : null }, { lang: t.lang, versions: [], tools: [] })
      for (const f of p.files) {
        const full = `${dir}/${f.path}`
        fs.mkdirSync(f.path.endsWith('/') ? full : full.slice(0, full.lastIndexOf('/')), { recursive: true })
        if (!f.path.endsWith('/')) fs.writeFileSync(full, f.content)
      }
      fs.writeFileSync(`${dir}/.setup`, p.setup.join('\n'))
    }
  })
})

describe('container mode', () => {
  const c = (tag: string, services: any[] = []) => ({ compose: 'podman compose', tag, services })
  it('python + postgres: Containerfile with the image, compose with the service, run through compose', () => {
    const p = buildProject({ name: 'Api Ventas', dir: '/d', template: 'py-fastapi', git: true, container: c('3.13-slim', ['postgres']) })
    const f = (path: string) => p.files.find(x => x.path === path)?.content ?? ''
    expect(f('Containerfile')).toContain('FROM docker.io/library/python:3.13-slim')
    expect(f('Containerfile')).toContain('pip install --no-cache-dir -r requirements.txt')
    expect(f('compose.yaml')).toContain('- .:/app:Z')
    expect(f('compose.yaml')).toContain('"8000:8000"')
    expect(f('compose.yaml')).toContain('DATABASE_URL: "postgresql://app:app@postgres:5432/app"')
    expect(f('compose.yaml')).toContain('image: docker.io/library/postgres:17-alpine')
    expect(f('compose.yaml')).toContain('uvicorn app.main:app --reload --host 0.0.0.0 --port 8000')
    expect(f('requirements.txt')).toContain('psycopg[binary]')
    expect(f('.env.example')).toContain('# DATABASE_URL=postgresql://app:app@127.0.0.1:5433/app')
    expect(f('pyproject.toml')).toContain('requires-python = ">=3.13"')
    expect(JSON.parse(f('.devcontainer/devcontainer.json')).service).toBe('app')
    expect(JSON.parse(f('.oweecode.json')).runtime).toBe('container')
    expect(p.files.some(x => x.path === '.python-version' || x.path === '.vscode/settings.json')).toBe(false)
    expect(new Set(p.files.map(x => x.path)).size).toBe(p.files.length)
    expect(p.setup).toEqual(['git init -q', 'podman compose build'])
    expect(p.run[0]).toEqual({ label: 'Servidor (contenedor)', command: 'podman compose up', port: 8000 })
    expect(p.run.map(r => r.command)).toContain('podman compose run --rm app python -m pytest')
  })
  it('node, go, rust and php set up inside the container', () => {
    expect(buildProject({ name: 'w', dir: '/d', template: 'node-vue', container: c('24-slim') }).setup).toEqual(['podman compose build', 'podman compose run --rm app npm install'])
    const g = buildProject({ name: 'g', dir: '/d', template: 'go-api', container: c('1.27') })
    expect(g.files.find(f => f.path === 'go.mod')?.content).toContain('go 1.27')
    expect(g.files.find(f => f.path === 'compose.yaml')?.content).toContain('gomod:/go/pkg/mod')
    const r = buildProject({ name: 'r', dir: '/d', template: 'rust-bin', container: c('1.99-slim') })
    expect(r.files.some(f => f.path === 'rust-toolchain.toml')).toBe(false)
    expect(r.run[0].command).toBe('podman compose run --rm app cargo run')
    const ph = buildProject({ name: 's', dir: '/d', template: 'php-basic', container: c('8.4-cli', ['mysql']) })
    expect(ph.files.find(f => f.path === 'Containerfile')?.content).toContain('docker-php-ext-install pdo_mysql')
    const w = buildProject({ name: 'web', dir: '/d', template: 'web-static', container: c('', ['redis']) })
    expect(w.files.some(f => f.path === 'Containerfile')).toBe(false)
    expect(w.files.find(f => f.path === 'compose.yaml')?.content).not.toContain('redis')
  })
})

// OWEE_SCAFFOLD_CONTAINER=/dir: container projects to bring up for real
describe.runIf(!!process.env.OWEE_SCAFFOLD_CONTAINER)('write container templates', () => {
  it('writes', async () => {
    const fs = await import('node:fs')
    const out = process.env.OWEE_SCAFFOLD_CONTAINER!
    const cases: [string, string, any[]][] = [['py-fastapi', '3.13-slim', ['postgres', 'mysql', 'redis']], ['py-basic', '3.11-slim', []], ['node-vue', '24-slim', []], ['go-api', '1.27', ['mysql', 'postgres', 'redis']], ['rust-bin', '1.99-slim', []], ['php-api', '8.4-cli', ['mysql']], ['php-basic', '8.4-cli', ['mysql', 'postgres']], ['web-static', '', []], ['py-django', '3.12-slim', []], ['py-tk', '3.13-slim', []], ['node-express', '24-slim', ['postgres', 'redis']]]
    for (const [id, tag, services] of cases) {
      const dir = `${out}/${id}`
      const local = process.env.OWEE_SCAFFOLD_LOCAL === '1'
      const { pickPorts } = await import('../src/composables/projectContainer')
      const ports = pickPorts(services, (process.env.OWEE_USED_PORTS ?? '').split(',').filter(Boolean).map(Number))
      const p = local
        ? buildProject({ name: `c ${id}`, dir, template: id, services, ports, compose: 'podman compose', version: id.startsWith('py') ? ver('3.12.3', '/usr/bin/python3') : null })
        : buildProject({ name: `c ${id}`, dir, template: id, container: { compose: 'podman compose', tag, services, ports } })
      for (const f of p.files) {
        const full = `${dir}/${f.path}`
        fs.mkdirSync(full.slice(0, full.lastIndexOf('/')), { recursive: true })
        if (!f.path.endsWith('/')) fs.writeFileSync(full, f.content); else fs.mkdirSync(full, { recursive: true })
      }
      fs.writeFileSync(`${dir}/.setup`, p.setup.join('\n'))
    }
  })
})

describe('databases', () => {
  const all = ['postgres', 'mysql', 'redis'] as any[]
  it('every template accepts every database combination, in both modes', () => {
    for (const t of TEMPLATES) {
      for (const services of [['postgres'], ['mysql'], ['redis'], all] as any[][]) {
        const a = buildProject({ name: 'x', dir: '/d', template: t.id, services, compose: 'podman compose' })
        const b = buildProject({ name: 'x', dir: '/d', template: t.id, container: { compose: 'podman compose', tag: '1', services } })
        expect(new Set(a.files.map(f => f.path)).size, t.id).toBe(a.files.length)
        expect(new Set(b.files.map(f => f.path)).size, t.id).toBe(b.files.length)
      }
    }
  })
  it('local + services: compose with only the databases, started first, URLs on 127.0.0.1', () => {
    const p = buildProject({ name: 'api', dir: '/d', template: 'py-fastapi', git: true, services: ['mysql', 'redis'], compose: 'podman compose', version: ver('3.12.3', '/usr/bin/python3') })
    const f = (path: string) => p.files.find(x => x.path === path)?.content ?? ''
    expect(f('compose.yaml')).not.toContain('app:')
    expect(f('compose.yaml')).toContain('image: docker.io/library/mysql:8.4')
    expect(p.setup.slice(0, 2)).toEqual(['git init -q', 'podman compose up -d'])
    expect(f('app/db.py')).toContain('MYSQL_URL = os.getenv("MYSQL_URL", "mysql://app:app@127.0.0.1:3307/app")')
    expect(f('app/main.py')).toContain('@app.get("/api/db")')
    expect(f('requirements.txt')).toContain('pymysql')
    expect(f('.env.example')).toContain('REDIS_URL=redis://127.0.0.1:6380/0')
    expect(p.run.map(r => r.command)).toContain('curl -s http://localhost:8000/api/db')
    expect(p.run.map(r => r.command)).toContain('podman compose stop')
  })
  it('go + mysql in a container: driver module, /api/db and a dbcheck command', () => {
    const p = buildProject({ name: 'tienda', dir: '/d', template: 'go-api', container: { compose: 'podman compose', tag: '1.27', services: ['mysql'] } })
    const f = (path: string) => p.files.find(x => x.path === path)?.content ?? ''
    expect(f('internal/db/db.go')).toContain('_ "github.com/go-sql-driver/mysql"')
    expect(f('internal/handlers/items.go')).toContain('mux.HandleFunc("GET /api/db", dbCheck)')
    expect(f('cmd/dbcheck/main.go')).toContain('"tienda/internal/db"')
    expect(p.run.map(r => r.command)).toContain('curl -s http://localhost:8080/api/db')
    const cli = buildProject({ name: 'c', dir: '/d', template: 'go-cli', services: ['redis'] })
    expect(cli.run.map(r => r.command)).toContain('go run ./cmd/dbcheck')
    expect(cli.files.find(x => x.path === 'internal/db/db.go')?.content).not.toContain('net/url')
  })
  it('php: Database class wired to a route', () => {
    const p = buildProject({ name: 's', dir: '/d', template: 'php-basic', container: { compose: 'podman compose', tag: '8.4-cli', services: ['mysql', 'postgres'] } })
    expect(p.files.find(x => x.path === 'public/index.php')?.content).toContain("'/db' =>")
    expect(p.files.find(x => x.path === 'Containerfile')?.content).toContain('pdo_mysql pdo_pgsql')
  })
})

describe('free ports', () => {
  it('skips ports already taken and uses them everywhere', async () => {
    const { pickPorts } = await import('../src/composables/projectContainer')
    const ports = pickPorts(['mysql', 'postgres', 'redis'], [3307, 3308, 6380])
    expect(ports).toEqual({ mysql: 3309, postgres: 5433, redis: 6381 })
    const p = buildProject({ name: 'a', dir: '/d', template: 'py-basic', services: ['mysql'], ports })
    expect(p.files.find(f => f.path === 'compose.yaml')?.content).toContain('"127.0.0.1:3309:3306"')
    expect(p.files.find(f => f.path === 'app/db.py')?.content).toContain('127.0.0.1:3309/app')
    const c = buildProject({ name: 'a', dir: '/d', template: 'go-api', container: { compose: 'podman compose', tag: '1.27', services: ['mysql'], ports } })
    expect(c.files.find(f => f.path === 'compose.yaml')?.content).toContain('MYSQL_URL: "mysql://app:app@mysql:3306/app"')
    expect(c.files.find(f => f.path === '.env.example')?.content).toContain('127.0.0.1:3309')
  })
})

describe('tkinter', () => {
  it('local: warns when that Python has no Tk', () => {
    const p = buildProject({ name: 'Mi App', dir: '/d', template: 'py-tk', version: { ...ver('3.12.3', '/usr/bin/python3'), tk: false } })
    expect(p.warnings).toContain('tk')
    expect(p.run[0].command).toBe('.venv/bin/python -m app.main')
  })
  it('container: full image and the screen shared', () => {
    const p = buildProject({ name: 'Mi App', dir: '/d', template: 'py-tk', container: { compose: 'podman compose', tag: '3.13-slim', services: [] } })
    const f = (path: string) => p.files.find(x => x.path === path)?.content ?? ''
    expect(f('Containerfile')).toContain('FROM docker.io/library/python:3.13\n')
    expect(f('compose.yaml')).toContain('/tmp/.X11-unix:/tmp/.X11-unix:ro')
    expect(f('compose.yaml')).toContain('DISPLAY: "${DISPLAY:-:0}"')
    expect(p.run[0].command).toBe('podman compose run --rm app python -m app.main')
  })
})
