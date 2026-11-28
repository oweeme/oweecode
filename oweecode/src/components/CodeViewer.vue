<script setup lang="ts">
// The editor's CodeMirror (same syntax colors and theme as the code tabs) for
// code shown inside other views: the Flows side panel (read only) and the
// Design view's code panel (editable, v-model).
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { EditorView, lineNumbers, highlightActiveLine, highlightActiveLineGutter, drawSelection, keymap } from '@codemirror/view'
import { EditorState, Compartment } from '@codemirror/state'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { syntaxHighlighting, defaultHighlightStyle, bracketMatching, foldGutter, indentOnInput } from '@codemirror/language'
import { search, searchKeymap, highlightSelectionMatches } from '@codemirror/search'
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete'
import { oneDark } from '@codemirror/theme-one-dark'
import { lightCmTheme } from '../composables/editorThemes'
import { useAppTheme } from '../composables/useAppTheme'
import { getLangExtension } from '../composables/editorLanguages'

const props = withDefaults(defineProps<{
  modelValue: string
  lang?: string          // OweeCode language id (detectLanguage), e.g. 'php', 'go', 'vue'
  firstLine?: number     // number shown on the first line (a slice of a bigger file)
  readonly?: boolean
  highlightLine?: number // line (in file numbers) to mark, e.g. a call site
  wrap?: boolean
}>(), { lang: '', firstLine: 1, readonly: true, highlightLine: 0, wrap: false })
const emit = defineEmits<{ 'update:modelValue': [string] }>()

const el = ref<HTMLDivElement>()
let view: EditorView | null = null
const theme = new Compartment(), lang = new Compartment(), gutter = new Compartment(), ro = new Compartment(), wrapC = new Compartment()
const { theme: appTheme } = useAppTheme()
const cmTheme = () => (appTheme.value === 'white' ? lightCmTheme() : oneDark)
const numbers = () => lineNumbers({ formatNumber: n => String(n + props.firstLine - 1) })
const readOnly = () => [EditorState.readOnly.of(props.readonly), EditorView.editable.of(!props.readonly)]

function create() {
  if (!el.value) return
  view = new EditorView({
    parent: el.value,
    state: EditorState.create({
      doc: props.modelValue,
      extensions: [
        gutter.of(numbers()),
        highlightActiveLineGutter(), highlightActiveLine(), foldGutter(), drawSelection(),
        history(), indentOnInput(), bracketMatching(), closeBrackets(), highlightSelectionMatches(), search({ top: true }),
        syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
        theme.of(cmTheme()),
        lang.of(getLangExtension(props.lang)),
        ro.of(readOnly()),
        wrapC.of(props.wrap ? EditorView.lineWrapping : []),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, indentWithTab]),
        EditorView.theme({ '&': { height: '100%', fontSize: '12px' }, '.cm-scroller': { fontFamily: 'var(--font-mono, monospace)', overflow: 'auto' } }),
        EditorView.updateListener.of(u => { if (u.docChanged) emit('update:modelValue', u.state.doc.toString()) }),
      ],
    }),
  })
  markLine()
}

function markLine() {
  if (!view || !props.highlightLine) return
  const n = props.highlightLine - props.firstLine + 1
  if (n < 1 || n > view.state.doc.lines) return
  const pos = view.state.doc.line(n).from
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) })
}

watch(() => props.modelValue, v => {
  if (view && v !== view.state.doc.toString()) view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } })
})
watch(() => props.lang, l => view?.dispatch({ effects: lang.reconfigure(getLangExtension(l)) }))
watch(() => props.firstLine, () => view?.dispatch({ effects: gutter.reconfigure(numbers()) }))
watch(() => props.readonly, () => view?.dispatch({ effects: ro.reconfigure(readOnly()) }))
watch(() => props.wrap, w => view?.dispatch({ effects: wrapC.reconfigure(w ? EditorView.lineWrapping : []) }))
watch(() => props.highlightLine, markLine)
watch(appTheme, () => view?.dispatch({ effects: theme.reconfigure(cmTheme()) }))

onMounted(create)
onBeforeUnmount(() => { view?.destroy(); view = null })
defineExpose({ focus: () => view?.focus() })
</script>

<template>
  <div ref="el" class="code-viewer" />
</template>

<style scoped>
.code-viewer { height: 100%; min-height: 0; border: 1px solid var(--border); border-radius: 4px; overflow: hidden; }
.code-viewer :deep(.cm-editor) { height: 100%; }
.code-viewer :deep(.cm-editor.cm-focused) { outline: none; }
</style>
