import { describe, expect, it } from 'vitest'
import { buildQuasarSfc, parseQuasarSfc, quasarToHtml, htmlToQuasar, templateToCanvas, canvasToTemplate, formatTemplate } from '../src/composables/quasarConvert'
import { splitVueSfc, joinVueSfc, splitHtml, joinHtml } from '../src/composables/designFile'

describe('Quasar <-> canvas', () => {
  const real = `<div class="row q-pa-md"><q-input v-model.number="valor" outlined label="Nombre" :rules="[v => !!v || 'requerido']" @update:model-value="cambio" /><q-select v-model="ciudad" :options="ciudades" label="Ciudad" /><q-btn color="primary" :label="textoBoton" @click.prevent="guardar" /><KAvatar :tituloGrande="x" #prepend /><div class="vacio" /><q-input v-model="a"><template #prepend><q-icon name="x" /></template></q-input></div>`

  it('keeps bindings, events, slots, expressions and the case of components/props', () => {
    const { html } = templateToCanvas(real)
    const back = canvasToTemplate(html, null, null).template
    for (const frag of ['v-model.number="valor"', ':options="ciudades"', ':label="textoBoton"', '@click.prevent="guardar"', '@update:model-value="cambio"',
      "[v => !!v || 'requerido']", '<KAvatar', ':tituloGrande="x"', '#prepend', '<template #prepend>', '<q-icon name="x"']) expect(back).toContain(frag)
  })
  it('self-closed <div /> does not swallow its siblings', () => {
    const back = canvasToTemplate(templateToCanvas('<div class="a" /><p>hola</p>').html, null, null).template
    expect(back).toContain('<p>hola</p>')
    expect(back.indexOf('<p>')).toBeGreaterThan(back.indexOf('</div>'))
  })
  it('never produces attribute names the DOM would reject (that left the canvas blank)', () => {
    const html = quasarToHtml('<q-btn @click="x" label="a" /><div @mouseenter="m" #default="p">t</div>')
    expect(html).not.toContain('@click')
    expect(() => { const d = document.createElement('div'); d.innerHTML = html; d.querySelectorAll('*').forEach(e => Array.from(e.attributes).forEach(a => e.setAttribute(a.name, a.value))) }).not.toThrow()
  })
  it('new blocks get a reactive form model', () => {
    const { template, form } = htmlToQuasar('<div data-q="q-input" class="qf-input">Nombre</div><label data-q="q-checkbox" class="qf-checkbox">Acepto</label>')
    expect(template).toContain('v-model="form.nombre"')
    expect(form).toEqual({ nombre: "''", acepto: 'false' })
  })
  it('a generated page re-opens and re-saves to the same thing', () => {
    const html = '<div data-q="q-btn" class="qf-btn" data-qa-color="primary">Guardar</div>'
    const sfc = buildQuasarSfc(html, '.x{color:red}')
    expect(buildQuasarSfc(parseQuasarSfc(sfc).html, parseQuasarSfc(sfc).css)).toBe(sfc)
  })
})

describe('writing back into an existing file', () => {
  const sfc = `<template>\n  <q-page padding>\n    <q-btn label="x" />\n    <template v-if="ok"><p>a</p></template>\n  </q-page>\n</template>\n\n<script setup lang="ts">\nconst tpl = '<template>no</template>'\nfunction go() {}\n</script>\n\n<style scoped>\n.a { color: red }\n</style>\n`
  it('only replaces the root <template>, keeping script and style (even when a string contains "<template>")', () => {
    const p = splitVueSfc(sfc)!
    expect(p.inner).toContain('v-if="ok"')
    const out = joinVueSfc(p, '<q-page>nuevo</q-page>')
    expect(out).toContain('function go() {}')
    expect(out).toContain(".a { color: red }")
    expect(out).toContain("const tpl = '<template>no</template>'")
    expect(out).toContain('<q-page>nuevo</q-page>')
  })
  it('HTML: replaces body and style, keeps head', () => {
    const html = '<!doctype html><html><head><title>T</title><style>.a{color:red}</style></head><body><h1>Hi</h1></body></html>'
    expect(splitHtml(html).body).toBe('<h1>Hi</h1>')
    const out = joinHtml(html, '<h1>Nuevo</h1>', '.a{color:blue}')
    expect(out).toContain('<title>T</title>')
    expect(out).toContain('<h1>Nuevo</h1>')
    expect(out).toContain('.a{color:blue}')
  })
})

describe('<template> blocks in an existing page', () => {
  const page = `<q-page class="k-page"><div v-if="loading" class="sk" /><template v-else-if="negocio"><header class="head"><h1>{{ negocio.nombre }}</h1><q-btn :label="t('x')" @click="go" /></header><template v-if="tab === 'a'"><p>A {{ n }}</p></template></template><q-input v-model="v"><template #prepend><q-icon name="x" /></template></q-input></q-page>`
  it('reaches the canvas as plain boxes (no <template>, which the canvas would empty)', () => {
    const { html } = templateToCanvas(page)
    expect(html).not.toContain('<template')
    expect(html).toContain('data-owee-tag="template"')
    expect(html).toContain('data-q="q-btn"')   // Quasar parts inside a template are converted too
  })
  it('comes back with every branch and slot', () => {
    const c = templateToCanvas(page)
    const back = canvasToTemplate(c.html, c.wrapperOpen, c.wrapperTag).template
    for (const frag of ['<template v-else-if="negocio">', '<h1>{{ negocio.nombre }}</h1>', `<template v-if="tab === 'a'"><p>A {{ n }}</p></template>`, '<q-btn', '@click="go"', '<template #prepend><q-icon name="x"', 'v-if="loading"']) expect(back).toContain(frag)
    expect(back).not.toContain('data-owee-tag')
  })
})

describe('formatTemplate', () => {
  it('puts one element per line, indented, and keeps short ones inline', () => {
    const out = formatTemplate(`<div class="a"><h1>{{ titulo }}</h1><p v-if="x > 1">hola <b>mundo</b></p><q-btn label="ok" @click="go" /><template v-if="a"><span>1</span><span>2</span></template></div>`, 2)
    expect(out.split('\n')).toEqual([
      '  <div class="a">',
      '    <h1>{{ titulo }}</h1>',
      '    <p v-if="x > 1">hola <b>mundo</b></p>',
      '    <q-btn label="ok" @click="go" />',
      '    <template v-if="a">',
      '      <span>1</span>',
      '      <span>2</span>',
      '    </template>',
      '  </div>',
    ])
  })
  it('leaves <pre> content and comments alone', () => {
    const out = formatTemplate('<section><!-- nota --><pre>  a\n   b</pre></section>', 0, 10)
    expect(out).toContain('<!-- nota -->')
    expect(out).toContain('<pre>  a\n   b</pre>')
  })
})

describe('what GrapesJS would rebuild', () => {
  it('keeps native buttons and selects with their content, and dynamic q-btn labels', () => {
    const page = `<button v-for="x in tabs" :key="x.id" type="button" @click="go(x)"><q-icon :name="x.icon" /> {{ t(x.id) }}</button><select v-model="s"><option value="1">Uno</option></select><q-btn flat :label="t('retry')" @click="load" /><KAvatar :name="n" />`
    const c = templateToCanvas(page)
    expect(c.html).not.toMatch(/<button(?![^>]*data-q)/)   // only Quasar fakes are buttons on the canvas
    expect(c.html).toContain("{{ t('retry') }}")          // the canvas shows the bound label
    const back = canvasToTemplate(c.html, null, null).template
    for (const frag of ['<button v-for="x in tabs" :key="x.id" type="button" @click="go(x)">', '<q-icon :name="x.icon" />', '{{ t(x.id) }}', '<option value="1">Uno</option>', `<q-btn flat :label="t('retry')" @click="load" />`, '<KAvatar :name="n" />']) expect(back).toContain(frag)
    expect(back).not.toContain('label="{{')
  })
})

it('keeps comparison operators inside {{ }} as written', () => {
  const c = templateToCanvas(`<span v-if="p.n">{{ p.n > 99 ? '99+' : p.n }}</span><b>{{ a < b && c }}</b>`)
  const back = canvasToTemplate(c.html, null, null).template
  expect(back).toContain(`{{ p.n > 99 ? '99+' : p.n }}`)
  expect(back).toContain('{{ a < b && c }}')
})

