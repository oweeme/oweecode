// Helpers that make the Design canvas show a Vue page closer to how it really looks, without changing what is
// saved: which branch of a v-if / v-else-if / v-else chain is visible, and the real text of `{{ t('key') }}`.

// ── vue-i18n messages ───────────────────────────────────────────────────────
/**
 * Reads the messages of a vue-i18n locale file (`export default { a: { b: 'x' } }`, `module.exports = {…}` or JSON)
 * without running it, into `a.b -> x`. Values that are not plain strings (functions, variables) are skipped.
 */
export function parseMessages(src: string): Map<string, string> {
  const out = new Map<string, string>()
  let i = src.search(/export\s+default\s*\{|module\.exports\s*=\s*\{|^\s*\{/m)
  if (i < 0) return out
  i = src.indexOf('{', i)
  const n = src.length
  const ws = () => {
    for (;;) {
      while (i < n && /\s/.test(src[i])) i++
      if (src.startsWith('//', i)) { const e = src.indexOf('\n', i); i = e < 0 ? n : e + 1; continue }
      if (src.startsWith('/*', i)) { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue }
      return
    }
  }
  const str = (): string | null => {
    const q = src[i]
    if (q !== '"' && q !== "'" && q !== '`') return null
    let s = ''; i++
    while (i < n && src[i] !== q) {
      if (src[i] === '\\' && i + 1 < n) { const c = src[i + 1]; s += c === 'n' ? '\n' : c === 't' ? '\t' : c; i += 2; continue }
      if (q === '`' && src.startsWith('${', i)) return skipRest(q)
      s += src[i++]
    }
    i++
    return s
  }
  // a template literal with ${…}: not a plain message
  const skipRest = (q: string): null => { while (i < n && src[i] !== q) i++; i++; return null }
  const skipValue = () => {
    let depth = 0
    while (i < n) {
      const c = src[i]
      if (c === '"' || c === "'" || c === '`') { str(); continue }
      if (c === '(' || c === '[' || c === '{') depth++
      else if (c === ')' || c === ']' || c === '}') { if (depth === 0) return; depth-- }
      else if (c === ',' && depth === 0) return
      i++
    }
  }
  const obj = (prefix: string) => {
    i++   // {
    for (;;) {
      ws()
      if (i >= n || src[i] === '}') { i++; return }
      if (src[i] === ',') { i++; continue }
      if (src.startsWith('...', i)) { i += 3; skipValue(); continue }
      let key: string | null = str()
      if (key === null) { const m = /^[\w$-]+/.exec(src.slice(i, i + 200)); if (!m) { skipValue(); continue } key = m[0]; i += key.length }
      ws()
      if (src[i] !== ':') { skipValue(); continue }   // methods / shorthand: not messages
      i++; ws()
      const full = prefix ? `${prefix}.${key}` : key
      if (src[i] === '{') obj(full)
      else {
        const v = str()
        if (v !== null) { ws(); if (src[i] === ',' || src[i] === '}') out.set(full, v); else skipValue() }
        else skipValue()
      }
    }
  }
  obj('')
  return out
}

const T_CALL = /\{\{\s*\$?t\(\s*(['"`])([\w.:-]+)\1\s*(?:,(?:[^{}()]|\{[^{}]*\}|\([^()]*\))*)?\)\s*\}\}/g

/** `{{ t('a.b') }}` -> its message (placeholders like {n} stay); null when nothing changes. */
export function translateText(text: string, messages: Map<string, string>): string | null {
  if (!text.includes('{{')) return null
  let changed = false
  const out = text.replace(T_CALL, (m, _q, key: string) => {
    const v = messages.get(key)
    if (v === undefined) return m
    changed = true
    // vue-i18n plural forms "uno | varios": show the first
    return v.split(' | ')[0]
  })
  return changed ? out : null
}

/** Folders where a project usually keeps its vue-i18n messages, from the file's folder up to the project root. */
export function i18nCandidates(filePath: string, root: string): string[] {
  const dirs: string[] = []
  let d = filePath.slice(0, filePath.lastIndexOf('/'))
  while (d.length >= root.length && d) {
    for (const sub of ['src/i18n', 'i18n', 'src/locales', 'locales', 'src/lang', 'lang']) dirs.push(`${d}/${sub}`)
    if (d === root) break
    d = d.slice(0, d.lastIndexOf('/'))
  }
  return [...new Set(dirs)]
}

/** Picks the message file for `locale` among the entries of an i18n folder. */
export function pickLocaleFile(entries: { name: string; is_dir: boolean }[], locale: string): { name: string; dir: boolean } | null {
  const base = locale.toLowerCase()
  const score = (n: string) => { const x = n.toLowerCase().replace(/\.(json|js|ts|mjs)$/, ''); return x === base ? 3 : x.startsWith(base + '-') || x.startsWith(base + '_') ? 2 : x.startsWith('es') ? 1 : 0 }
  const cands = entries
    .filter(e => e.is_dir || /\.(json|js|ts|mjs)$/.test(e.name))
    .filter(e => !/^(index|types?|messages)\./.test(e.name))
    .map(e => ({ e, s: score(e.name) }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s)
  const best = cands[0]?.e ?? entries.find(e => e.is_dir && /^[a-z]{2}([-_][A-Za-z]{2})?$/.test(e.name))
  return best ? { name: best.name, dir: best.is_dir } : null
}

// ── v-if chains ─────────────────────────────────────────────────────────────
export interface Chain { head: any; items: any[]; labels: string[] }

const condLabel = (a: Record<string, any>) => {
  const raw = 'v-if' in a ? `v-if ${a['v-if']}` : 'v-else-if' in a ? `v-else-if ${a['v-else-if']}` : 'v-else'
  return raw.length > 34 ? raw.slice(0, 33) + '…' : raw
}

/** Every v-if / v-else-if / v-else chain among the components (GrapesJS models) under `root`. */
export function findChains(root: any): Chain[] {
  const out: Chain[] = []
  const walk = (c: any) => {
    const kids: any[] = c.components?.().models ?? []
    for (let i = 0; i < kids.length; i++) {
      const a = kids[i].getAttributes?.() ?? {}
      if ('v-if' in a) {
        const items = [kids[i]]
        let j = i + 1
        while (j < kids.length) {
          const k = kids[j]
          if (k.get?.('type') === 'textnode' && !String(k.get('content') ?? '').trim()) { j++; continue }
          const b = k.getAttributes?.() ?? {}
          if ('v-else-if' in b || 'v-else' in b) { items.push(k); j++ } else break
        }
        if (items.length > 1) out.push({ head: items[0], items, labels: items.map(x => condLabel(x.getAttributes())) })
      }
      walk(kids[i])
    }
  }
  walk(root)
  return out
}

// ── Project components (<KEmpty>, <HiloChat>) ──────────────────────────────
const HTML_TAGS = new Set('a abbr address article aside audio b blockquote body br button canvas caption code col colgroup dd del details dfn dialog div dl dt em fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr i iframe img input ins kbd label legend li main mark menu meter nav ol optgroup option output p picture pre progress q s samp section select slot small source span strong sub summary sup table tbody td template textarea tfoot th thead time tr u ul var video wbr svg path g circle rect line polyline polygon use defs symbol'.split(' '))

/** The Vue component name of a canvas element, or '' for HTML and for Quasar parts the canvas already draws. */
export function componentName(el: Element): string {
  if (el.hasAttribute('data-q') || el.hasAttribute('data-owee-tag')) return ''
  const cased = el.getAttribute('data-owee-case')
  if (cased) return cased
  const tag = el.tagName.toLowerCase()
  if (HTML_TAGS.has(tag) || !tag.includes('-')) return ''
  return tag
}

/** A short label for the box that stands for a component: its name and first props. */
export function componentLabel(el: Element, name: string): string {
  // `@elegir` travels on the canvas as data-owee-enc-_40_elegir (see quasarConvert)
  const real = (n: string) => n.startsWith('data-owee-enc-') ? n.slice(14).replace(/_([0-9a-f]+)_/g, (_m, h) => String.fromCharCode(parseInt(h, 16))) : n
  const props = Array.from(el.attributes)
    .map(a => ({ name: real(a.name), value: a.value }))
    .filter(a => !/^(data-|class$|style$|id$|key$|:key$|ref$|draggable$|contenteditable$)/.test(a.name))
    .slice(0, 3)
    .map(a => (a.value ? `${a.name}="${a.value.length > 22 ? a.value.slice(0, 21) + '…' : a.value}"` : a.name))
  return `<${name}${props.length ? ' ' + props.join(' ') : ''}>`
}

/** Where `import Name from '…vue'` in a SFC points (relative, `src/…`, `@/…`, `~/…`), or ''. */
export function componentImport(sfc: string, filePath: string, name: string): string {
  const kebab = (s: string) => s.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase()
  const re = /import\s+([\w$]+)\s+from\s+['"]([^'"]+\.vue)['"]/g
  let spec = ''
  for (let m = re.exec(sfc); m; m = re.exec(sfc)) if (m[1] === name || kebab(m[1]) === kebab(name)) { spec = m[2]; break }
  if (!spec) return ''
  const dir = filePath.slice(0, filePath.lastIndexOf('/'))
  let base: string
  if (spec.startsWith('.')) base = `${dir}/${spec}`
  else {
    const alias = spec.match(/^(?:src|@|~)\/(.*)$/)
    const srcAt = filePath.lastIndexOf('/src/')
    if (!alias || srcAt < 0) return ''
    base = `${filePath.slice(0, srcAt)}/src/${alias[1]}`
  }
  const parts: string[] = []
  for (const p of base.split('/')) { if (p === '..') parts.pop(); else if (p !== '.') parts.push(p) }
  return parts.join('/')
}

// ── Event handlers of an element (@click="cargarLista") ────────────────────
/** The functions an element's events call: `@click="guardar"`, `@click="irA('x')"`, `v-on:submit.prevent="enviar()"`. */
export function eventHandlers(attrs: Record<string, any>): { event: string; fn: string }[] {
  const out: { event: string; fn: string }[] = []
  const real = (n: string) => {
    n = n.replace(/^data-qa-/, '')   // Quasar parts keep the file's attributes as data-qa-…
    return n.startsWith('data-owee-enc-') ? n.slice(14).replace(/_([0-9a-f]+)_/g, (_m, h) => String.fromCharCode(parseInt(h, 16))) : n
  }
  for (const [k, v] of Object.entries(attrs)) {
    const name = real(k)
    const m = name.match(/^(?:@|v-on:)([\w-]+)/)
    if (!m || typeof v !== 'string') continue
    const f = v.trim().match(/^(?:async\s+)?(?:await\s+)?([A-Za-z_$][\w$]*)\s*(\(|$)/)
    if (f && !['true', 'false', 'null', 'undefined'].includes(f[1])) out.push({ event: m[1], fn: f[1] })
  }
  return out.filter((h, i) => out.findIndex(x => x.fn === h.fn) === i)
}
