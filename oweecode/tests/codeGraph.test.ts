import { describe, expect, it, vi } from 'vitest'

vi.mock('@tauri-apps/api/core', () => ({
  invoke: vi.fn(async (cmd: string, args: any) => {
    if (cmd === 'open_file') return ['<?php', 'class AuthController {', '  public function login() {', '    $this->check();', '  }', '}'].join('\n')
    throw new Error(`unexpected ${cmd} ${JSON.stringify(args)}`)
  }),
}))

import { explainPrompt, layoutAround, nodeId, readSnippet, symId, symLabel, symWhere, type CodeAround, type CodeHit } from '../src/composables/codeGraph'

const hit = (id: number, name: string, kind: string, file: string, line: number, parent = ''): CodeHit =>
  ({ id, name, kind, file, line, end: line + 2, lang: 'PHP', parent, sig: '', ins: 0, outs: 0 })

const around: CodeAround = {
  nodes: [
    hit(1, 'ingresar', 'function', 'app/front/src/pages/LoginPage.vue', 108),
    hit(2, 'POST login', 'route', 'app/api/routes.php', 9),
    hit(3, 'login', 'method', 'app/api/controller/AuthController.php', 3, 'AuthController'),
    hit(4, 'check', 'method', 'app/api/controller/AuthController.php', 9, 'AuthController'),
  ],
  edges: [
    { from: 2, to: 3, kind: 'route', sure: true, line: 9, level: 1 },
    { from: 3, to: 4, kind: 'call', sure: false, line: 4, level: 2 },
    { from: 1, to: 2, kind: 'http', sure: true, label: 'POST login', line: 111, level: -1 },
  ],
  callers: [], callees: [], cut: false,
}

describe('code graph view', () => {
  it('labels symbols', () => {
    expect(symLabel(around.nodes[2])).toBe('AuthController.login()')
    expect(symLabel(around.nodes[1])).toBe('POST login')
    expect(symWhere(around.nodes[0])).toBe('pages/LoginPage.vue:108')
    expect(symId(nodeId(42))).toBe(42)
  })

  it('puts callers left and callees right of the center', () => {
    const { nodes, edges } = layoutAround(around, 2)
    const x = (id: number) => nodes.find(n => n.id === nodeId(id))!.position.x
    expect(x(2)).toBe(0)
    expect(x(1)).toBeLessThan(0)
    expect(x(3)).toBeGreaterThan(0)
    expect(x(4)).toBeGreaterThan(x(3))
    expect(nodes.find(n => n.id === nodeId(2))!.class).toBe('center')
    const http = edges.find(e => e.source === nodeId(1))!
    expect(http.label).toBe('POST login')
    expect(http.animated).toBe(true)
    expect(edges.find(e => e.source === nodeId(3))!.style.strokeDasharray).toBe('5 4')   // guessed link
  })

  it('reads numbered snippets and builds the AI context', async () => {
    const s = await readSnippet('/p', { file: 'a.php', line: 3, end: 5 })
    expect(s.split('\n')[0]).toBe('3    public function login() {')
    const prompt = await explainPrompt('/p', around, 2)
    expect(prompt).toContain('Central symbol: POST login')
    expect(prompt).toContain('ingresar() [app/front/src/pages/LoginPage.vue:111] -> POST login (POST login)')
    expect(prompt).toContain('(guessed by name)')
    expect(prompt).toContain('### AuthController.login()')
  })
})
