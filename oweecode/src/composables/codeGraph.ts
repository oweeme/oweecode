// "Functions & calls" view of the Flows tab: talks to the Rust code graph
// (src-tauri/src/codegraph.rs), lays out the call chain around one symbol and
// prepares the code an AI needs to explain how that chain works.
import { invoke } from '@tauri-apps/api/core'

export interface CodeHit {
  id: number; name: string; kind: string; file: string; line: number; end: number
  lang: string; parent: string; sig: string; ins: number; outs: number
}
export interface CodeLink { call: number; id: number; line: number; kind: string; sure: boolean; label?: string }
export interface CodeEdge { from: number; to: number; kind: string; sure: boolean; label?: string; line: number; level: number }
export interface CodeAround { nodes: CodeHit[]; edges: CodeEdge[]; callers: CodeLink[]; callees: CodeLink[]; cut: boolean }
export interface CodeSummary {
  framework: string; files: number; symbols: number; calls: number; routes: number; endpoints: number
  truncated: boolean; ms: number; langs: [string, number][]
}
export interface CodeEntry { routes: CodeHit[]; endpoints: CodeHit[]; hubs: CodeHit[] }

export const scanCode = (root: string) => invoke<CodeSummary>('scan_code_graph', { root })
export const searchCode = (root: string, query: string, limit = 40) => invoke<CodeHit[]>('code_graph_search', { root, query, limit })
export const codeEntry = (root: string) => invoke<CodeEntry>('code_graph_entry', { root })
export const codeAround = (root: string, id: number, depthIn: number, depthOut: number, onlySure = false, maxNodes = 160) =>
  invoke<CodeAround>('code_graph_around', { root, id, depthIn, depthOut, onlySure, maxNodes })

export const nodeId = (id: number) => `c${id}`
export const symId = (nid: string) => Number(nid.slice(1))
const CALLABLE = new Set(['function', 'method', 'handler'])

export function shortFile(file: string): string {
  const p = file.split('/')
  return p.length > 2 ? p.slice(-2).join('/') : file
}
export function symLabel(h: Pick<CodeHit, 'name' | 'kind' | 'parent'>): string {
  const base = h.kind === 'method' && h.parent ? `${h.parent}.${h.name}` : h.name
  return CALLABLE.has(h.kind) && /^[\w$]+$/.test(h.name) ? `${base}()` : base
}
export function symWhere(h: Pick<CodeHit, 'file' | 'line' | 'kind'>): string {
  if (!h.file) return ''
  return `${shortFile(h.file)}:${h.line}`
}

const EDGE_COLOR: Record<string, string> = { http: '#a855f7', invoke: '#a855f7', route: '#e5a50a', include: '#64748b', new: '#8b5cf6', call: '#94a3b8' }

/** Callers in columns on the left, callees on the right, the symbol in the middle. */
export function layoutAround(a: CodeAround, centerId: number) {
  const level = new Map<number, number>([[centerId, 0]])
  for (const e of a.edges) {
    if (e.level > 0 && !level.has(e.to)) level.set(e.to, e.level)
    if (e.level < 0 && !level.has(e.from)) level.set(e.from, e.level)
  }
  const cols = new Map<number, CodeHit[]>()
  for (const n of a.nodes) {
    const l = level.get(n.id) ?? 0
    if (!cols.has(l)) cols.set(l, [])
    cols.get(l)!.push(n)
  }
  const nodes: any[] = []
  for (const [l, list] of cols) {
    list.forEach((n, i) => {
      nodes.push({
        id: nodeId(n.id), type: 'block',
        position: { x: l * 330, y: (i - (list.length - 1) / 2) * 82 },
        class: n.id === centerId ? 'center' : '',
        data: { kind: n.kind, label: symLabel(n), desc: [n.lang, symWhere(n)].filter(Boolean).join(' · '), file: n.file, lines: n.end - n.line + 1, lang: n.lang, hit: n },
      })
    })
  }
  const edges = a.edges.map((e, i) => {
    const color = EDGE_COLOR[e.kind] ?? EDGE_COLOR.call
    return {
      id: `ce${i}`, source: nodeId(e.from), target: nodeId(e.to),
      label: e.kind === 'http' || e.kind === 'invoke' ? e.label : e.kind === 'include' ? 'include' : undefined,
      animated: e.kind === 'http' || e.kind === 'invoke',
      style: { stroke: color, strokeWidth: e.kind === 'call' ? 1.4 : 2, strokeDasharray: e.sure ? undefined : '5 4', opacity: e.sure ? 1 : 0.75 },
      labelStyle: { fill: color, fontSize: '10px' },
      labelBgStyle: { fill: '#141416' },
      markerEnd: 'arrowclosed',
    }
  })
  return { nodes, edges }
}

// ── Code snippets (side panel and AI) ───────────────────────────────────────
const fileCache = new Map<string, string>()
export function clearCodeCache() { fileCache.clear() }

/** The lines of a symbol (at least `min` lines, at most `max`), for the side panel's code view. */
export async function readRange(root: string, h: Pick<CodeHit, 'file' | 'line' | 'end'>, max = 80, min = 1): Promise<{ text: string; from: number; more: boolean }> {
  if (!h.file) return { text: '', from: 1, more: false }
  const path = `${root}/${h.file}`
  let text = fileCache.get(path)
  if (text === undefined) {
    text = await invoke<string>('open_file', { path })
    fileCache.set(path, text)
  }
  const lines = text.split('\n')
  const from = Math.max(1, h.line)
  const to = Math.min(lines.length, Math.max(from + min - 1, h.end), from + max - 1)
  return { text: lines.slice(from - 1, to).join('\n'), from, more: Math.max(from, h.end) > to }
}

/** Same lines with their numbers, for the AI context. */
export async function readSnippet(root: string, h: Pick<CodeHit, 'file' | 'line' | 'end'>, max = 80): Promise<string> {
  const r = await readRange(root, h, max)
  if (!r.text) return ''
  const w = String(r.from + r.text.split('\n').length).length
  const out = r.text.split('\n').map((l, i) => `${String(r.from + i).padStart(w)}  ${l}`)
  if (r.more) out.push(`${' '.repeat(w)}  …`)
  return out.join('\n')
}

const LANG_NAMES: Record<string, string> = { es: 'español', en: 'English', de: 'Deutsch', fr: 'français', ko: '한국어', zh: '中文', ja: '日本語', ru: 'русский' }

export function explainSystem(locale: string): string {
  return `You are a senior developer explaining a real codebase to a colleague. You receive the call chain around one function: the callers (who triggers it), the function itself and what it calls, including requests from the frontend to backend routes and controllers. Explain, in ${LANG_NAMES[locale] ?? 'English'}, step by step how this flow works: where it starts (screen, button, route), what data travels at each step, what each function validates, queries, changes or returns, and how the answer comes back. Cite file:line for each step. Then list in a few bullets any risk you see (missing validation, errors not handled, security). Do not invent code that is not shown; if something is missing say so. Keep it concise, plain text with short lists, no tables.`
}

/** The code of the chain, center first, then its direct callers and callees, then the rest. */
export async function explainPrompt(root: string, a: CodeAround, centerId: number, maxSyms = 14, maxChars = 32000): Promise<string> {
  const byId = new Map(a.nodes.map(n => [n.id, n]))
  const level = new Map<number, number>([[centerId, 0]])
  for (const e of a.edges) {
    if (e.level > 0 && !level.has(e.to)) level.set(e.to, e.level)
    if (e.level < 0 && !level.has(e.from)) level.set(e.from, e.level)
  }
  const order = [...a.nodes].sort((x, y) => Math.abs(level.get(x.id) ?? 9) - Math.abs(level.get(y.id) ?? 9) || (level.get(x.id) ?? 0) - (level.get(y.id) ?? 0))
  const center = byId.get(centerId)
  const parts: string[] = []
  parts.push(`Central symbol: ${center ? `${symLabel(center)} (${center.kind}) at ${center.file}:${center.line}` : centerId}`)
  parts.push('\nLinks (caller -> callee):')
  for (const e of a.edges.slice(0, 120)) {
    const f = byId.get(e.from), t = byId.get(e.to)
    if (!f || !t) continue
    parts.push(`- ${symLabel(f)} [${f.file}:${e.line}] -> ${symLabel(t)}${e.label ? ` (${e.label})` : ''}${e.sure ? '' : ' (guessed by name)'}`)
  }
  let used = parts.join('\n').length
  let count = 0
  for (const n of order) {
    if (count >= maxSyms || used > maxChars) break
    if (!n.file || n.kind === 'endpoint') continue
    let code = ''
    try { code = await readSnippet(root, n, n.id === centerId ? 120 : 60) } catch { continue }
    const block = `\n\n### ${symLabel(n)} — ${n.kind}, level ${level.get(n.id) ?? '?'} — ${n.file}:${n.line}\n\`\`\`${n.lang.toLowerCase()}\n${code}\n\`\`\``
    if (used + block.length > maxChars && count > 0) break
    parts.push(block); used += block.length; count++
  }
  return parts.join('\n')
}
