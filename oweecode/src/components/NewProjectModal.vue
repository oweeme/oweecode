<script setup lang="ts">
// "Create project": pick a language and template, the language version installed on this machine, and options
// (.venv with uv, package manager, git…). Shows the folders and commands before creating anything; the files are
// written by Rust (scaffold_project) and the setup runs in the terminal so every step is visible.
import { computed, onMounted, ref, watch } from 'vue'
import { invoke } from '@tauri-apps/api/core'
import { open as openDialog } from '@tauri-apps/plugin-dialog'
import { useEditorStore } from '../composables/useEditorStore'
import { useI18n } from '../composables/useI18n'
import { newProject as np } from '../composables/newProject'
import { containerHints, IMAGES, imageOf, pickPorts, SERVICES, type ContainerTools, type Service } from '../composables/projectContainer'
import { parsePorts } from '../composables/composeGroups'
import { buildProject, fileTree, installHints, LANGS, setupCommand, slug, TEMPLATES, type Lang, type Toolchain, type ToolVersion } from '../composables/projectTemplates'

const { t } = useI18n()
const store = useEditorStore()
const detecting = ref(false)
const creating = ref(false)
const error = ref('')
const otherVersion = ref('')

async function detect() {
  detecting.value = true
  try { np.toolchains = await invoke<Toolchain[]>('detect_toolchains') } catch (e) { error.value = String(e) } finally { detecting.value = false }
}

async function defaultParent() {
  if (np.parent) return
  const saved = localStorage.getItem('owee_np_parent')
  if (saved) { np.parent = saved; return }
  const home = await invoke<string>('get_home_dir').catch(() => '')
  const root = store.state.rootPath
  if (root && root.includes('/')) { np.parent = root.slice(0, root.lastIndexOf('/')) || home; return }
  for (const d of ['Dev', 'dev', 'Projects', 'Proyectos', 'Code', 'code']) {
    try { await invoke('list_dir', { path: `${home}/${d}` }); np.parent = `${home}/${d}`; return } catch { /* not there */ }
  }
  np.parent = home
}

onMounted(() => { defaultParent(); detect(); if (np.runtime === 'container' || np.services.length) detectContainers(); if (np.services.length) loadUsedPorts() })

// ── container mode ──
const containerBusy = ref(false)
async function detectContainers() {
  containerBusy.value = true
  try { np.containerTools = await invoke<ContainerTools>('container_tools') } catch { /* stays null */ } finally { containerBusy.value = false }
  loadTags()
}
async function loadTags() {
  const l = np.lang
  if (l === 'web' || np.tags[l]) return
  const img = IMAGES[l]
  np.tags[l] = img.fallback
  const live = await invoke<string[]>('container_image_tags', { repo: img.repo, pattern: img.pattern }).catch(() => [])
  if (live.length) np.tags[l] = live
}
function setRuntime(r: 'local' | 'container') {
  np.runtime = r
  if (r === 'container' && !np.containerTools) detectContainers()
}
watch(() => np.lang, () => { if (np.runtime === 'container') loadTags() })
const inContainer = computed(() => np.runtime === 'container')
const tagList = computed(() => (np.lang === 'web' ? [] : np.tags[np.lang] ?? IMAGES[np.lang].fallback))
const tag = computed(() => (np.lang === 'web' ? '' : np.tag[np.lang] || tagList.value[0] || ''))
const pulled = (tg: string) => !!np.containerTools?.images.includes(imageOf(np.lang, tg))
const cHints = computed(() => (np.containerTools ? containerHints(np.containerTools, tools.value.concat(np.toolchains?.find(c => c.lang === 'python')?.tools ?? [])) : []))
const containerReady = computed(() => !!np.containerTools?.compose)
function toggleService(s: Service) {
  np.services = np.services.includes(s) ? np.services.filter(x => x !== s) : [...np.services, s]
  if (np.services.length) { if (!np.containerTools) detectContainers(); loadUsedPorts() }
}
// host ports for the databases: the usual ones unless something on this computer already uses them
const usedPorts = ref<number[] | null>(null)
async function loadUsedPorts() {
  if (usedPorts.value) return
  const listening = await invoke<{ port: number }[]>('list_listening_ports').catch(() => [])
  const ctrs = await invoke<{ ports: string }[]>('container_list', { all: true }).catch(() => [])
  usedPorts.value = [...listening.map(p => p.port), ...ctrs.flatMap(c => parsePorts(c.ports).map(p => p.hostPort))]
}
const ports = computed(() => pickPorts(np.services, usedPorts.value ?? []))
// templates without a backend to put the connection code in
const noDbCode = computed(() => /^(node-(vue|quasar|react)|rust-)/.test(np.template))
const tkMissing = computed(() => !inContainer.value && np.template === 'py-tk' && !!plan.value?.warnings.includes('tk'))

const chain = computed(() => np.toolchains?.find(c => c.lang === np.lang) ?? null)
const versions = computed<ToolVersion[]>(() => chain.value?.versions ?? [])
const tools = computed(() => chain.value?.tools ?? [])
const version = computed<ToolVersion | null>(() => {
  const v = versions.value
  return v.find(x => x.path === np.version[np.lang]) ?? v.find(x => x.active) ?? v[0] ?? null
})
const templates = computed(() => TEMPLATES.filter(x => x.lang === np.lang))
const needsVersion = computed(() => np.lang !== 'web')
const pms = computed(() => ['npm', 'pnpm', 'yarn', 'bun'].filter(x => tools.value.includes(x)))
const useUv = computed(() => np.lang === 'python' && np.uv && tools.value.includes('uv'))

function pickLang(l: Lang) {
  np.lang = l
  if (!templates.value.some(x => x.id === np.template)) np.template = templates.value[0].id
}
watch(pms, list => { if (list.length && !list.includes(np.pm)) np.pm = list[0] }, { immediate: true })

const dir = computed(() => (np.parent ? `${np.parent.replace(/\/+$/, '')}/${slug(np.name || 'proyecto')}` : ''))
const plan = computed(() => {
  try {
    return buildProject({
      name: np.name || 'proyecto', dir: dir.value, template: np.template, version: needsVersion.value ? version.value : null,
      git: np.git, install: np.install, pm: np.pm, uv: useUv.value, module: np.module, mise: np.mise && tools.value.includes('mise'),
      container: inContainer.value ? { compose: np.containerTools?.compose || 'podman compose', tag: tag.value, services: np.services, ports: ports.value } : null,
      services: np.lang === 'web' ? [] : np.services, compose: np.containerTools?.compose || 'podman compose', ports: ports.value,
    }, chain.value)
  } catch (e) { return null }
})
const tree = computed(() => (plan.value ? fileTree(plan.value.files) : []))
const hints = computed(() => installHints(np.lang, tools.value))
const otherHints = computed(() => (otherVersion.value.trim() ? installHints(np.lang, tools.value, otherVersion.value) : []))
const venvBroken = computed(() => !inContainer.value && np.lang === 'python' && !useUv.value && version.value && !version.value.venv)
const missing = computed(() => !inContainer.value && needsVersion.value && !!np.toolchains && !versions.value.length)
// card text: np_py_fastapi, np_node_vue…
const tplDesc = (id: string) => t(('np_' + id.replace(/-/g, '_')) as Parameters<typeof t>[0])
const sourceLabel = (v: ToolVersion) => (v.source === 'system' ? t('npSystem') : v.source)

async function pickParent() {
  const sel = await openDialog({ directory: true, multiple: false, defaultPath: np.parent || undefined, title: t('npWhere') })
  if (typeof sel === 'string') np.parent = sel
}

function runInTerminal(cmd: string) {
  np.open = false
  window.dispatchEvent(new CustomEvent('owee-run', { detail: cmd }))
}

async function create() {
  error.value = ''
  if (!np.name.trim()) { error.value = t('npNameBad'); return }
  if (!plan.value || !dir.value) return
  creating.value = true
  try {
    const p = plan.value
    await invoke('scaffold_project', { dir: dir.value, files: p.files.map(f => ({ path: f.path, content: f.content, exec: !!f.exec })) })
    localStorage.setItem('owee_np_parent', np.parent)
    store.setRootPath(dir.value)
    await store.openFile(`${dir.value}/README.md`)
    if (p.open !== 'README.md') await store.openFile(`${dir.value}/${p.open}`)
    // compose through Podman needs its API socket (it can vanish after a reboot)
    if (p.setup.some(c => c.includes('podman compose'))) await invoke('podman_socket_ensure').catch(() => '')
    if (p.setup.length) window.dispatchEvent(new CustomEvent('owee-run', { detail: setupCommand(dir.value, p.setup) }))
    np.name = ''
    np.open = false
  } catch (e) {
    error.value = String(e)
  } finally {
    creating.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div class="np-overlay" @click.self="np.open = false" @keydown.esc="np.open = false">
      <div class="np-box" role="dialog" :aria-label="t('npTitle')">
        <div class="np-head">
          <span>{{ t('npTitle') }}</span>
          <button class="np-x" :title="t('npCancel')" @click="np.open = false">✕</button>
        </div>

        <div class="np-body">
          <!-- languages -->
          <nav class="np-langs">
            <button v-for="l in LANGS" :key="l.id" class="np-lang" :class="{ on: np.lang === l.id }" @click="pickLang(l.id)">
              <span class="np-dot" :style="{ background: l.color }" />
              <span class="np-lname">{{ l.name }}</span>
              <small v-if="l.id !== 'web' && np.toolchains" class="np-lver" :class="{ none: !np.toolchains.find(c => c.lang === l.id)?.versions.length }">
                {{ np.toolchains.find(c => c.lang === l.id)?.versions[0]?.version.split(' ')[0] ?? '—' }}
              </small>
            </button>
          </nav>

          <!-- form -->
          <div class="np-form">
            <div class="np-label">{{ t('npTemplate') }}</div>
            <div class="np-tpls">
              <button v-for="x in templates" :key="x.id" class="np-tpl" :class="{ on: np.template === x.id }" @click="np.template = x.id">
                <b>{{ x.name }}</b>
                <span>{{ tplDesc(x.id) }}</span>
              </button>
            </div>

            <label class="np-label" for="np-name">{{ t('npName') }}</label>
            <input id="np-name" v-model="np.name" class="np-input" :placeholder="t('npNamePh')" autofocus @keydown.enter="create" />

            <div class="np-label">{{ t('npWhere') }}</div>
            <div class="np-row">
              <input v-model="np.parent" class="np-input" spellcheck="false" />
              <button class="np-btn" @click="pickParent">{{ t('npPick') }}</button>
            </div>
            <div v-if="dir" class="np-note mono">{{ dir }}</div>

            <div class="np-label">{{ t('npRuntime') }}</div>
            <div class="np-seg">
              <button :class="{ on: !inContainer }" @click="setRuntime('local')">💻 {{ t('npLocal') }}</button>
              <button :class="{ on: inContainer }" @click="setRuntime('container')">📦 {{ t('npContainer') }}<small v-if="np.containerTools?.engine"> · {{ np.containerTools.engine }} {{ np.containerTools.version }}</small></button>
            </div>
            <div class="np-note">{{ inContainer ? t('npContainerNote') : t('npLocalNote') }}</div>

            <template v-if="inContainer">
              <div v-if="containerBusy && !np.containerTools" class="np-note">{{ t('npDetecting') }}</div>
              <div v-else-if="cHints.length" class="np-warn">
                {{ np.containerTools?.engine ? t('npNoCompose') : t('npNoEngine') }}
                <div v-for="h in cHints" :key="h" class="np-cmd"><code>{{ h }}</code><button class="np-btn sm" @click="runInTerminal(h)">{{ t('npInstall') }}</button></div>
                <div class="np-note">{{ t('npInstallNote') }}</div>
              </div>
              <template v-if="np.lang !== 'web'">
                <div class="np-label">
                  {{ t('npImage') }}
                  <button class="np-link" :disabled="containerBusy" @click="detectContainers">↻ {{ t('npRedetect') }}</button>
                </div>
                <div class="np-row">
                  <select class="np-input" :value="tag" @change="np.tag[np.lang] = ($event.target as HTMLSelectElement).value">
                    <option v-if="tag && !tagList.includes(tag)" :value="tag">{{ tag }}</option>
                    <option v-for="tg in tagList" :key="tg" :value="tg">{{ tg }}{{ pulled(tg) ? ' · ✓ ' + t('npPulled') : '' }}</option>
                  </select>
                  <input class="np-input tagin" :placeholder="t('npOtherTag')" spellcheck="false" @change="np.tag[np.lang] = ($event.target as HTMLInputElement).value.trim()" />
                </div>
                <div class="np-note mono">{{ imageOf(np.lang, tag) }}</div>
              </template>
              <div v-else class="np-note mono">{{ imageOf('web', '') }}</div>
            </template>

            <template v-if="needsVersion && !inContainer">
              <div class="np-label">
                {{ t('npVersion') }}
                <button class="np-link" :disabled="detecting" @click="detect">↻ {{ detecting ? t('npDetecting') : t('npRedetect') }}</button>
              </div>
              <div v-if="!np.toolchains" class="np-note">{{ t('npDetecting') }}</div>
              <select v-else-if="versions.length" class="np-input" :value="version?.path" @change="np.version[np.lang] = ($event.target as HTMLSelectElement).value">
                <option v-for="v in versions" :key="v.path" :value="v.path">
                  {{ v.version }} · {{ sourceLabel(v) }}{{ v.active ? ' · ' + t('npActive') : '' }}{{ v.source !== 'rustup' ? ' — ' + v.path : '' }}
                </option>
              </select>
              <div v-if="missing" class="np-warn">
                {{ t('npNone', { lang: LANGS.find(l => l.id === np.lang)!.name }) }}
                <div v-for="h in hints" :key="h" class="np-cmd"><code>{{ h }}</code><button class="np-btn sm" @click="runInTerminal(h)">{{ t('npInstall') }}</button></div>
                <div class="np-note">{{ t('npInstallNote') }}</div>
              </div>
              <details v-else-if="np.toolchains" class="np-other">
                <summary>{{ t('npOther') }}</summary>
                <div class="np-row"><input v-model="otherVersion" class="np-input" :placeholder="np.lang === 'rust' ? 'nightly, 1.82…' : np.lang === 'node' ? '22, 24…' : '3.13…'" /></div>
                <div v-for="h in otherHints" :key="h" class="np-cmd"><code>{{ h }}</code><button class="np-btn sm" @click="runInTerminal(h)">{{ t('npInstall') }}</button></div>
                <div class="np-note">{{ t('npInstallNote') }}</div>
              </details>
              <div v-if="venvBroken" class="np-warn">
                {{ t('npVenvMissing') }}
                <div class="np-cmd"><code>sudo apt install python3-venv</code><button class="np-btn sm" @click="runInTerminal('sudo apt install python3-venv')">{{ t('npInstall') }}</button></div>
              </div>
            </template>

            <div v-if="tkMissing" class="np-warn">
              {{ t('npTkMissing') }}
              <div class="np-cmd"><code>sudo apt install python3-tk</code><button class="np-btn sm" @click="runInTerminal('sudo apt install python3-tk')">{{ t('npInstall') }}</button></div>
              <div v-if="tools.includes('uv')" class="np-cmd"><code>uv python install {{ version?.version.split('.').slice(0, 2).join('.') }}</code><button class="np-btn sm" @click="runInTerminal(`uv python install ${version?.version.split('.').slice(0, 2).join('.')}`)">{{ t('npInstall') }}</button></div>
              <div class="np-note">{{ t('npTkOr') }}</div>
            </div>

            <!-- databases: in containers in both modes -->
            <template v-if="np.lang !== 'web'">
              <div class="np-label">{{ inContainer ? t('npServices') : t('npServicesLocal') }}</div>
              <div class="np-svcs">
                <label v-for="(sv, key) in SERVICES" :key="key"><input type="checkbox" :checked="np.services.includes(key)" @change="toggleService(key)" /> {{ sv.name }} <small>127.0.0.1:{{ ports[key] ?? sv.port.split(':')[0] }}</small></label>
              </div>
              <div v-if="np.services.length && !inContainer && cHints.length" class="np-warn">
                {{ np.containerTools?.engine ? t('npNoCompose') : t('npNoEngine') }}
                <div v-for="h in cHints" :key="h" class="np-cmd"><code>{{ h }}</code><button class="np-btn sm" @click="runInTerminal(h)">{{ t('npInstall') }}</button></div>
              </div>
              <div v-if="np.services.length" class="np-note">{{ noDbCode ? t('npNoDbCode') : t('npDbCode') }}</div>
            </template>

            <div class="np-opts">
              <label v-if="!inContainer && np.lang === 'python' && tools.includes('uv')"><input v-model="np.uv" type="checkbox" /> {{ t('npUv') }}</label>
              <label v-if="!inContainer && np.lang === 'node' && pms.length > 1" class="np-inline">{{ t('npPm') }}
                <select v-model="np.pm" class="np-input sm"><option v-for="p in pms" :key="p">{{ p }}</option></select>
              </label>
              <label v-if="np.lang === 'go'" class="np-inline">{{ t('npModule') }}
                <input v-model="np.module" class="np-input sm" :placeholder="slug(np.name || 'proyecto')" spellcheck="false" />
              </label>
              <label v-if="!inContainer && ['python', 'node', 'go'].includes(np.lang) && tools.includes('mise') && version?.source === 'mise'"><input v-model="np.mise" type="checkbox" /> {{ t('npMise') }}</label>
              <label><input v-model="np.git" type="checkbox" /> {{ t('npGit') }}</label>
              <label v-if="np.lang !== 'web'"><input v-model="np.install" type="checkbox" /> {{ t('npDeps') }}</label>
            </div>
          </div>

          <!-- preview -->
          <aside class="np-prev">
            <div class="np-label">{{ t('npFiles', { n: plan?.files.filter(f => !f.path.endsWith('/')).length ?? 0 }) }}</div>
            <pre class="np-tree">{{ slug(np.name || 'proyecto') }}/
{{ tree.map(l => '  ' + l).join('\n') }}</pre>
            <div class="np-label">{{ t('npSetup') }}</div>
            <pre v-if="plan?.setup.length" class="np-tree cmds">{{ plan.setup.join('\n') }}</pre>
            <div v-else class="np-note">{{ missing && np.install ? t('npNoVersionNote') : t('npNoSetup') }}</div>
            <div class="np-label">{{ t('npRun') }}</div>
            <div v-for="r in plan?.run ?? []" :key="r.command" class="np-run"><span>{{ r.label }}</span><code>{{ r.command }}</code></div>
          </aside>
        </div>

        <div class="np-foot">
          <span class="np-err">{{ error }}</span>
          <button class="np-btn" @click="np.open = false">{{ t('npCancel') }}</button>
          <button class="np-btn primary" :disabled="creating || !np.name.trim() || !np.parent || ((inContainer || (np.services.length > 0 && np.lang !== 'web')) && !containerReady)" @click="create">{{ creating ? t('npCreating') : t('npCreate') }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.np-overlay { position: fixed; inset: 0; background: rgba(0,0,0,.55); z-index: 400; display: flex; align-items: center; justify-content: center; }
.np-box { width: 1060px; max-width: 96vw; height: 680px; max-height: 92vh; display: flex; flex-direction: column; background: var(--bg-dark, #141416); border: 1px solid var(--border); border-radius: 10px; color: var(--fg); box-shadow: 0 16px 48px rgba(0,0,0,.6); }
.np-head { display: flex; justify-content: space-between; align-items: center; padding: 12px 16px; font-weight: 600; border-bottom: 1px solid var(--border); }
.np-x { background: none; border: none; color: var(--fg-muted); font-size: 15px; cursor: pointer; }
.np-body { flex: 1; min-height: 0; display: grid; grid-template-columns: 190px 1fr 300px; }
.np-langs { border-right: 1px solid var(--border); padding: 10px 8px; display: flex; flex-direction: column; gap: 2px; overflow: auto; }
.np-lang { display: flex; align-items: center; gap: 8px; padding: 7px 8px; border-radius: 6px; background: none; border: none; color: var(--fg); cursor: pointer; text-align: left; font-size: 12.5px; }
.np-lang:hover { background: var(--bg-hover); } .np-lang.on { background: var(--bg-hover); box-shadow: inset 2px 0 0 var(--accent); }
.np-dot { width: 9px; height: 9px; border-radius: 50%; flex: none; }
.np-lname { flex: 1; } .np-lver { color: #3fb950; font-size: 10.5px; } .np-lver.none { color: var(--fg-muted); }
.np-form { padding: 12px 16px; overflow: auto; display: flex; flex-direction: column; gap: 6px; }
/* a long form scrolls; its parts never shrink (the runtime switch used to collapse to a line) */
.np-form > * { flex-shrink: 0; }
.np-label { font-size: 10.5px; text-transform: uppercase; letter-spacing: .06em; color: var(--fg-muted); margin-top: 8px; display: flex; align-items: center; gap: 8px; }
.np-tpls { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: 6px; }
.np-tpl { text-align: left; background: var(--bg-darkest, #0e0e10); border: 1px solid var(--border); border-radius: 7px; padding: 8px 10px; color: var(--fg); cursor: pointer; display: flex; flex-direction: column; gap: 3px; }
.np-tpl b { font-size: 12.5px; } .np-tpl span { font-size: 11px; color: var(--fg-muted); line-height: 1.35; }
.np-tpl:hover { border-color: var(--fg-muted); } .np-tpl.on { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent) inset; }
.np-input { background: var(--bg-darkest, #0e0e10); border: 1px solid var(--border); color: var(--fg); border-radius: 5px; padding: 6px 8px; font-size: 12.5px; width: 100%; box-sizing: border-box; }
.np-input:focus { outline: none; border-color: var(--accent); } .np-input.sm { width: auto; padding: 3px 6px; margin-left: 6px; }
.np-row { display: flex; gap: 6px; }
.np-note { font-size: 11px; color: var(--fg-muted); } .mono, .np-tree, code { font-family: var(--font-mono, monospace); }
.np-btn { background: none; border: 1px solid var(--border); color: var(--fg); font-size: 12px; padding: 5px 12px; border-radius: 5px; cursor: pointer; white-space: nowrap; }
.np-btn:hover:not(:disabled) { background: var(--bg-hover); } .np-btn:disabled { opacity: .5; cursor: default; }
.np-btn.sm { font-size: 11px; padding: 2px 8px; } .np-btn.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-fg, #fff); font-weight: 600; }
.np-link { background: none; border: none; color: var(--accent); font-size: 10.5px; cursor: pointer; text-transform: none; letter-spacing: 0; }
.np-warn { background: #e5a50a18; border: 1px solid #e5a50a55; border-radius: 6px; padding: 8px 10px; font-size: 12px; display: flex; flex-direction: column; gap: 5px; }
.np-cmd { display: flex; align-items: center; gap: 8px; } .np-cmd code { flex: 1; background: var(--bg-darkest, #0e0e10); padding: 3px 6px; border-radius: 4px; font-size: 11px; word-break: break-all; }
.np-seg { display: flex; gap: 0; border: 1px solid var(--border); border-radius: 7px; overflow: hidden; width: fit-content; }
.np-seg button { background: none; border: none; color: var(--fg); padding: 6px 14px; font-size: 12.5px; cursor: pointer; }
.np-seg button + button { border-left: 1px solid var(--border); }
.np-seg button.on { background: var(--accent); color: var(--accent-fg, #fff); font-weight: 600; }
.np-seg small { opacity: .75; font-weight: 400; }
.np-input.tagin { width: 160px; flex: none; }
.np-svcs { display: flex; gap: 14px; flex-wrap: wrap; font-size: 12.5px; } .np-svcs label { display: flex; align-items: center; gap: 5px; cursor: pointer; } .np-svcs small { color: var(--fg-muted); font-family: var(--font-mono, monospace); }
.np-other { font-size: 12px; } .np-other summary { cursor: pointer; color: var(--fg-muted); font-size: 11.5px; margin: 2px 0 6px; } .np-other > * + * { margin-top: 5px; }
.np-opts { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; font-size: 12.5px; } .np-opts label { display: flex; align-items: center; gap: 6px; cursor: pointer; }
.np-prev { border-left: 1px solid var(--border); padding: 4px 12px 12px; overflow: auto; display: flex; flex-direction: column; gap: 4px; }
.np-tree { margin: 0; background: var(--bg-darkest, #0e0e10); border: 1px solid var(--border); border-radius: 6px; padding: 8px; font-size: 11.5px; line-height: 1.45; white-space: pre; overflow: auto; max-height: 300px; }
.np-tree.cmds { white-space: pre-wrap; word-break: break-all; color: #3fb950; max-height: 140px; }
.np-run { font-size: 11px; display: flex; flex-direction: column; gap: 2px; margin-bottom: 4px; } .np-run span { color: var(--fg-muted); } .np-run code { word-break: break-all; }
.np-foot { display: flex; align-items: center; gap: 8px; padding: 10px 16px; border-top: 1px solid var(--border); }
.np-err { flex: 1; color: #f85149; font-size: 12px; }
</style>
