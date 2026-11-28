import { describe, expect, it } from 'vitest'
import { eventHandlers, componentImport, componentLabel, componentName, findChains, i18nCandidates, parseMessages, pickLocaleFile, translateText } from '../src/composables/designCanvas'

describe('parseMessages', () => {
  it('reads a vue-i18n locale file without running it', () => {
    const m = parseMessages(`// maestro
import extra from './extra'
export default {
  shell: {
    admin: { panel: 'Tablero', title: "Administración" },
    install: 'Instalar «Kumedo»', // comentario
    'with-dash': \`Hola\`,
    language: { es: 'Español', 'en-US': 'English' },
  },
  /* bloque */
  reka: { pick: 'Elige una conversación', count: 'una | {n} conversaciones', dyn: \`x \${y}\`, fn: (ctx) => 'no', list: ['a', 'b'] },
  ...extra,
  common: { retry: 'Reintentar', esc: 'It\\'s' },
}
`)
    expect(m.get('shell.admin.panel')).toBe('Tablero')
    expect(m.get('shell.admin.title')).toBe('Administración')
    expect(m.get('shell.install')).toBe('Instalar «Kumedo»')
    expect(m.get('shell.with-dash')).toBe('Hola')
    expect(m.get('shell.language.en-US')).toBe('English')
    expect(m.get('reka.pick')).toBe('Elige una conversación')
    expect(m.get('common.retry')).toBe('Reintentar')
    expect(m.get('common.esc')).toBe("It's")
    expect(m.has('reka.dyn')).toBe(false)
    expect(m.has('reka.fn')).toBe(false)
    expect(m.has('reka.list')).toBe(false)
  })
  it('reads JSON too', () => {
    expect(parseMessages('{ "a": { "b": "c" } }').get('a.b')).toBe('c')
  })
})

describe('translateText', () => {
  const m = new Map([['reka.pick', 'Elige una conversación'], ['n.count', 'una | {n} conversaciones']])
  it('replaces only whole {{ t() }} calls it knows', () => {
    expect(translateText("{{ t('reka.pick') }}", m)).toBe('Elige una conversación')
    expect(translateText("Hola {{ $t(\"reka.pick\") }}!", m)).toBe('Hola Elige una conversación!')
    expect(translateText("{{ t('n.count', { n: 3 }) }}", m)).toBe('una')
    expect(translateText("{{ t('no.existe') }}", m)).toBeNull()
    expect(translateText('{{ t(`red.${x}`) }}', m)).toBeNull()
    expect(translateText('sin llaves', m)).toBeNull()
  })
})

describe('locale files', () => {
  it('looks from the file up to the project root', () => {
    const c = i18nCandidates('/p/apps/web/src/modules/red/pages/X.vue', '/p')
    expect(c).toContain('/p/apps/web/src/i18n')
    expect(c).toContain('/p/src/i18n')
    expect(c.some(x => x.startsWith('/q'))).toBe(false)
  })
  it('picks the locale folder or file', () => {
    expect(pickLocaleFile([{ name: 'en-US', is_dir: true }, { name: 'es', is_dir: true }, { name: 'index.ts', is_dir: false }], 'es')).toEqual({ name: 'es', dir: true })
    expect(pickLocaleFile([{ name: 'en.json', is_dir: false }, { name: 'es-BO.json', is_dir: false }], 'es')).toEqual({ name: 'es-BO.json', dir: false })
    expect(pickLocaleFile([{ name: 'en-US', is_dir: true }], 'de')).toEqual({ name: 'en-US', dir: true })
  })
})

describe('findChains', () => {
  const comp = (attrs: Record<string, string>, kids: any[] = [], type = 'default', content = '') => ({
    getAttributes: () => attrs, get: (k: string) => (k === 'type' ? type : k === 'content' ? content : undefined),
    components: () => ({ models: kids }),
  })
  it('groups v-if with the v-else-if / v-else that follow it', () => {
    const a = comp({ 'v-if': 'cargando' }), sp = comp({}, [], 'textnode', '  '), b = comp({ 'v-else-if': 'error' }), c = comp({ 'v-else': '' })
    const lone = comp({ 'v-if': 'x' }), other = comp({ class: 'y' })
    const inner1 = comp({ 'v-if': 'tab === 1' }), inner2 = comp({ 'v-else': '' })
    const root = comp({}, [a, sp, b, c, lone, other, comp({}, [inner1, inner2])])
    const chains = findChains(root)
    expect(chains).toHaveLength(2)
    expect(chains[0].items).toEqual([a, b, c])
    expect(chains[0].labels).toEqual(['v-if cargando', 'v-else-if error', 'v-else'])
    expect(chains[1].items).toEqual([inner1, inner2])
  })
})

describe('project components', () => {
  it('tells components from HTML and Quasar parts', () => {
    const d = new DOMParser().parseFromString('<div data-owee-case="ConversacionLista" :items="lista" data-owee-enc-_40_elegir="abrir"></div><router-view></router-view><div data-q="q-btn"></div><section></section>', 'text/html')
    const [a, b, c, e] = Array.from(d.body.children)
    expect(componentName(a)).toBe('ConversacionLista')
    expect(componentName(b)).toBe('router-view')
    expect(componentName(c)).toBe('')
    expect(componentName(e)).toBe('')
    expect(componentLabel(a, 'ConversacionLista')).toBe('<ConversacionLista :items="lista" @elegir="abrir">')
  })
  it('finds the file of an imported component', () => {
    const sfc = `import HiloChat from '../components/HiloChat.vue'\nimport KEmpty from 'src/app/ui/KEmpty.vue'\nimport X from '@/x/Y.vue'`
    const f = '/p/apps/web/src/modules/reka/pages/RekaHomePage.vue'
    expect(componentImport(sfc, f, 'HiloChat')).toBe('/p/apps/web/src/modules/reka/components/HiloChat.vue')
    expect(componentImport(sfc, f, 'KEmpty')).toBe('/p/apps/web/src/app/ui/KEmpty.vue')
    expect(componentImport(sfc, f, 'hilo-chat')).toBe('/p/apps/web/src/modules/reka/components/HiloChat.vue')
    expect(componentImport(sfc, f, 'X')).toBe('/p/apps/web/src/x/Y.vue')
    expect(componentImport(sfc, f, 'Nada')).toBe('')
  })
})

describe('eventHandlers', () => {
  it('finds the functions an element calls', () => {
    expect(eventHandlers({ 'data-owee-enc-_40_click': 'cargarLista', class: 'x' })).toEqual([{ event: 'click', fn: 'cargarLista' }])
    expect(eventHandlers({ 'data-qa-data-owee-enc-_40_click': "irA('vender')" })).toEqual([{ event: 'click', fn: 'irA' }])
    expect(eventHandlers({ 'v-on:submit.prevent': 'enviar()', '@update:model-value': 'v => x = v', '@close': 'abierto = false' })).toEqual([{ event: 'submit', fn: 'enviar' }])
    expect(eventHandlers({ '@saved': 'coincRef?.cargar()' })).toEqual([])
  })
})

