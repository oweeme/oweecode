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

export async function runCommandFor(c: RunCtx): Promise<string | null> {
  const { file, root, lang, content, has } = c
  const inRoot = !!root && file.startsWith(root + '/')
  const home = inRoot ? root : dirOf(file)
  const name = baseOf(file)

  if (lang === 'python') {
    let py = 'python3'
    for (const env of ['.venv', 'venv', 'env']) {
      if (await has(`${home}/${env}/bin/python`)) { py = q(`${home}/${env}/bin/python`); break }
    }
    if (/^test_.*\.py$|_test\.py$/.test(name)) return `cd ${q(home)} && ${py} -m pytest ${q(file)}`
    // inside a package: run it as a module from the folder above the top package
    const parts = [name.replace(/\.py$/, '')]
    let d = dirOf(file)
    while (await has(`${d}/__init__.py`)) {
      parts.unshift(baseOf(d))
      const up = dirOf(d)
      if (up === d) break
      d = up
    }
    if (parts.length > 1 && parts[parts.length - 1] !== '__init__') return `cd ${q(d)} && ${py} -m ${parts.join('.')}`
    return `cd ${q(home)} && ${py} ${q(file)}`
  }

  if (lang === 'go') {
    const dir = dirOf(file)
    if (name.endsWith('_test.go')) return `cd ${q(dir)} && go test -v .`
    if (/^\s*package\s+main\b/m.test(content)) return `cd ${q(dir)} && go run .`
    return `cd ${q(dir)} && go test .`
  }

  if (lang === 'rust') {
    let crate = ''
    for (const d of upFrom(file, root)) if (await has(`${d}/Cargo.toml`)) { crate = d; break }
    if (!crate) return `cd ${q(dirOf(file))} && rustc ${q(file)} -o /tmp/_ide_out && /tmp/_ide_out`
    const rel = file.slice(crate.length + 1)
    const bin = rel.match(/^src\/bin\/([^/]+?)(?:\.rs|\/main\.rs)$/)
    if (bin) return `cd ${q(crate)} && cargo run --bin ${bin[1]}`
    if (rel.startsWith('tests/')) return `cd ${q(crate)} && cargo test --test ${name.replace(/\.rs$/, '')}`
    if (/\bfn\s+main\s*\(/.test(content) || rel === 'src/main.rs') return `cd ${q(crate)} && cargo run`
    return `cd ${q(crate)} && cargo test`
  }

  if (lang === 'php') {
    // a site (public/index.php): start its server instead of running a page in the console
    for (const d of upFrom(file, root)) {
      if (await has(`${d}/public/index.php`)) return `cd ${q(d)} && php -S 127.0.0.1:8000 -t public`
    }
    return `cd ${q(dirOf(file))} && php ${q(file)}`
  }

  const tpl = SIMPLE[lang]
  if (!tpl) return null
  return `cd ${q(home)} && ${tpl.replace('{file}', q(file))}`
}
