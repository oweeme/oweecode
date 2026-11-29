import { describe, expect, it } from 'vitest'
import { runCommandFor } from '../src/composables/runFile'

const fs = (paths: string[]) => async (p: string) => paths.includes(p)
const R = '/home/u/Dev/mipython'

describe('runCommandFor', () => {
  it('python: module inside a package, with the project .venv', async () => {
    const has = fs([`${R}/.venv/bin/python`, `${R}/app/__init__.py`, `${R}/app/services/__init__.py`])
    expect(await runCommandFor({ file: `${R}/app/main.py`, root: R, lang: 'python', content: '', has }))
      .toBe(`cd '${R}' && '${R}/.venv/bin/python' -m app.main`)
    expect(await runCommandFor({ file: `${R}/app/services/saludo.py`, root: R, lang: 'python', content: '', has }))
      .toBe(`cd '${R}' && '${R}/.venv/bin/python' -m app.services.saludo`)
    expect(await runCommandFor({ file: `${R}/tests/test_saludo.py`, root: R, lang: 'python', content: '', has }))
      .toBe(`cd '${R}' && '${R}/.venv/bin/python' -m pytest '${R}/tests/test_saludo.py'`)
  })
  it('python: a plain script without .venv', async () => {
    expect(await runCommandFor({ file: '/p/tool.py', root: '/p', lang: 'python', content: '', has: fs([]) })).toBe(`cd '/p' && python3 '/p/tool.py'`)
  })
  it('go: main package, tests, library', async () => {
    const has = fs([])
    expect(await runCommandFor({ file: '/g/cmd/api/main.go', root: '/g', lang: 'go', content: 'package main\n', has })).toBe(`cd '/g/cmd/api' && go run .`)
    expect(await runCommandFor({ file: '/g/internal/x/x_test.go', root: '/g', lang: 'go', content: 'package x', has })).toBe(`cd '/g/internal/x' && go test -v .`)
    expect(await runCommandFor({ file: '/g/internal/x/x.go', root: '/g', lang: 'go', content: 'package x', has })).toBe(`cd '/g/internal/x' && go test .`)
  })
  it('rust: from the crate folder', async () => {
    const has = fs(['/w/crates/core/Cargo.toml', '/w/Cargo.toml'])
    expect(await runCommandFor({ file: '/w/crates/core/src/main.rs', root: '/w', lang: 'rust', content: 'fn main() {}', has })).toBe(`cd '/w/crates/core' && cargo run`)
    expect(await runCommandFor({ file: '/w/crates/core/src/lib.rs', root: '/w', lang: 'rust', content: 'pub fn a() {}', has })).toBe(`cd '/w/crates/core' && cargo test`)
    expect(await runCommandFor({ file: '/w/crates/core/src/bin/tool.rs', root: '/w', lang: 'rust', content: 'fn main() {}', has })).toBe(`cd '/w/crates/core' && cargo run --bin tool`)
    expect(await runCommandFor({ file: '/w/crates/core/tests/integracion.rs', root: '/w', lang: 'rust', content: '', has })).toBe(`cd '/w/crates/core' && cargo test --test integracion`)
  })
  it('php: a site starts its server, a script runs', async () => {
    const has = fs(['/s/public/index.php'])
    expect(await runCommandFor({ file: '/s/src/Controllers/HomeController.php', root: '/s', lang: 'php', content: '', has })).toBe(`cd '/s' && php -S 127.0.0.1:8000 -t public`)
    expect(await runCommandFor({ file: '/t/cli.php', root: '/t', lang: 'php', content: '', has: fs([]) })).toBe(`cd '/t' && php '/t/cli.php'`)
  })
  it('others run from the project folder; unknown languages do not', async () => {
    expect(await runCommandFor({ file: '/n/src/index.js', root: '/n', lang: 'javascript', content: '', has: fs([]) })).toBe(`cd '/n' && node '/n/src/index.js'`)
    expect(await runCommandFor({ file: '/n/a.md', root: '/n', lang: 'markdown', content: '', has: fs([]) })).toBeNull()
  })
  it('container projects run inside the app service', async () => {
    const C = '/home/u/Dev/api'
    const has = fs([`${C}/app/__init__.py`, `${C}/.venv/bin/python`, '/r/Cargo.toml', '/s/public/index.php'])
    const compose = 'podman compose'
    expect(await runCommandFor({ file: `${C}/app/main.py`, root: C, lang: 'python', content: '', has, compose })).toBe(`cd '${C}' && podman compose run --rm app python -m app.main`)
    expect(await runCommandFor({ file: `${C}/tests/test_api.py`, root: C, lang: 'python', content: '', has, compose })).toBe(`cd '${C}' && podman compose run --rm app python -m pytest '/app/tests/test_api.py'`)
    expect(await runCommandFor({ file: '/g/cmd/server/main.go', root: '/g', lang: 'go', content: 'package main', has, compose })).toBe(`cd '/g' && podman compose run --rm -w '/app/cmd/server' app go run .`)
    expect(await runCommandFor({ file: '/r/src/main.rs', root: '/r', lang: 'rust', content: 'fn main(){}', has, compose })).toBe(`cd '/r' && podman compose run --rm app cargo run`)
    expect(await runCommandFor({ file: '/s/src/X.php', root: '/s', lang: 'php', content: '', has, compose })).toBe(`cd '/s' && podman compose up`)
    // a file outside the project runs on this computer
    expect(await runCommandFor({ file: '/tmp/x.py', root: C, lang: 'python', content: '', has, compose })).toBe(`cd '/tmp' && python3 '/tmp/x.py'`)
  })
})
