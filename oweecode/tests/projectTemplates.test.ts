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
