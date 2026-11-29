// State of the "Create project" window, kept outside the component so it survives closing it (e.g. to install
// a language in the terminal and come back with everything still filled in).
import { reactive } from 'vue'
import type { Lang, Toolchain } from './projectTemplates'

export const newProject = reactive({
  open: false,
  lang: 'python' as Lang,
  template: 'py-basic',
  name: '',
  parent: '',
  /** chosen version per language: its path */
  version: {} as Partial<Record<Lang, string>>,
  pm: 'npm',
  uv: true,
  mise: true,
  git: true,
  install: true,
  module: '',
  toolchains: null as Toolchain[] | null,
})

export function openNewProject() { newProject.open = true }
