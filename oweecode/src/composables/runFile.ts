// "▶ Run file": the command that runs the open file the way its project expects, from the project's folder
// (the terminal may still be in another project): Python with the project's .venv and as a module when the
// file is inside a package (`python -m app.main`, so `from app… import` works), pytest for test files,
// `go run .` for a main package, cargo from the folder that has Cargo.toml, PHP sites with their server.

const q = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`
const dirOf = (p: string) => p.slice(0, p.lastIndexOf('/')) || '/'
const baseOf = (p: string) => p.slice(p.lastIndexOf('/') + 1)

export interface RunCtx {
  file: string
  /** the open project folder ('' when none) */
  root: string
  lang: string
  content: string
  /** does this absolute path exist? */
  has: (path: string) => Promise<boolean>
  /** the project runs in a container (.oweecode.json runtime "container"): its compose command */
  compose?: string
}

const SIMPLE: Record<string, string> = {
  javascript: 'node {file}',
  typescript: 'npx tsx {file}',
  cpp: 'g++ {file} -o /tmp/_ide_out && /tmp/_ide_out',
  sql: 'mysql < {file}',
  qml: 'qml6 {file}',
  dart: 'dart run {file}',
  java: 'java {file}',
  groovy: 'groovy {file}',
}
export const RUNNABLE = new Set([...Object.keys(SIMPLE), 'python', 'go', 'rust', 'php'])

/** Folders from the file's folder up to the project root (or up to / when the file is outside it). */
function upFrom(file: string, root: string): string[] {
  const out: string[] = []
  let d = dirOf(file)
  const inRoot = !!root && (file.startsWith(root + '/'))
  for (;;) {
    out.push(d)
    if ((inRoot && d === root) || d === '/' || !d) break
    d = dirOf(d)
  }
  return out
}

/** A step: run `cmd` in folder `cwd` (`serve`: the project's server, started with compose up in a container). */
interface Step { cwd: string; cmd: string; serve?: boolean }

export async function runCommandFor(c: RunCtx): Promise<string | null> {
  const inRoot = !!c.root && c.file.startsWith(c.root + '/')
  const container = !!(c.compose && inRoot)
  const step = await plan(c, container)
  if (!step) return null
  if (!container) return `cd ${q(step.cwd)} && ${step.cmd}`
  // inside the container the project folder is /app
  if (step.serve) return `cd ${q(c.root)} && ${c.compose} up`
  const rel = step.cwd === c.root ? '' : step.cwd.slice(c.root.length + 1)
  return `cd ${q(c.root)} && ${c.compose} run --rm ${rel ? `-w ${q('/app/' + rel)} ` : ''}app ${step.cmd}`
}

async function plan(c: RunCtx, inContainer: boolean): Promise<Step | null> {
  const { file, root, lang, content, has } = c
  const inRoot = !!root && file.startsWith(root + '/')
  const home = inRoot ? root : dirOf(file)
  const name = baseOf(file)
  // a file as the command sees it: its path here, or /app/… inside the container
  const arg = (p: string) => q(inContainer ? `/app/${p.slice(root.length + 1)}` : p)

  if (lang === 'python') {
    let py = inContainer ? 'python' : 'python3'
    if (!inContainer) {
      for (const env of ['.venv', 'venv', 'env']) {
        if (await has(`${home}/${env}/bin/python`)) { py = q(`${home}/${env}/bin/python`); break }
      }
    }
    if (/^test_.*\.py$|_test\.py$/.test(name)) return { cwd: home, cmd: `${py} -m pytest ${arg(file)}` }
    // inside a package: run it as a module from the folder above the top package
    const parts = [name.replace(/\.py$/, '')]
    let d = dirOf(file)
    while (await has(`${d}/__init__.py`)) {
      parts.unshift(baseOf(d))
      const up = dirOf(d)
      if (up === d) break
      d = up
    }
    if (parts.length > 1 && parts[parts.length - 1] !== '__init__') return { cwd: d, cmd: `${py} -m ${parts.join('.')}` }
    return { cwd: home, cmd: `${py} ${arg(file)}` }
  }

  if (lang === 'go') {
    const dir = dirOf(file)
    if (name.endsWith('_test.go')) return { cwd: dir, cmd: 'go test -v .' }
    if (/^\s*package\s+main\b/m.test(content)) return { cwd: dir, cmd: 'go run .' }
    return { cwd: dir, cmd: 'go test .' }
  }

  if (lang === 'rust') {
    let crate = ''
    for (const d of upFrom(file, root)) if (await has(`${d}/Cargo.toml`)) { crate = d; break }
    if (!crate) return { cwd: dirOf(file), cmd: `rustc ${arg(file)} -o /tmp/_ide_out && /tmp/_ide_out` }
    const rel = file.slice(crate.length + 1)
    const bin = rel.match(/^src\/bin\/([^/]+?)(?:\.rs|\/main\.rs)$/)
    if (bin) return { cwd: crate, cmd: `cargo run --bin ${bin[1]}` }
    if (rel.startsWith('tests/')) return { cwd: crate, cmd: `cargo test --test ${name.replace(/\.rs$/, '')}` }
    if (/\bfn\s+main\s*\(/.test(content) || rel === 'src/main.rs') return { cwd: crate, cmd: 'cargo run' }
    return { cwd: crate, cmd: 'cargo test' }
  }

  if (lang === 'php') {
    // a site (public/index.php): start its server instead of running a page in the console
    for (const d of upFrom(file, root)) {
      if (await has(`${d}/public/index.php`)) return { cwd: d, cmd: 'php -S 127.0.0.1:8000 -t public', serve: true }
    }
    return { cwd: dirOf(file), cmd: `php ${arg(file)}` }
  }

  const tpl = SIMPLE[lang]
  if (!tpl) return null
  return { cwd: home, cmd: tpl.replace('{file}', arg(file)) }
}
