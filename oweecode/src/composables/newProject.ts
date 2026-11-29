// State of the "Create project" window, kept outside the component so it survives closing it (e.g. to install
// a language in the terminal and come back with everything still filled in).
import { reactive } from 'vue'
import type { Lang, Toolchain } from './projectTemplates'
import type { ContainerTools, Service } from './projectContainer'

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
  /** run on this computer, or inside a container (Podman/Docker) */
  runtime: 'local' as 'local' | 'container',
  /** chosen image tag per language ("3.13-slim"…) */
  tag: {} as Partial<Record<Lang, string>>,
  services: [] as Service[],
  containerTools: null as ContainerTools | null,
  /** image tags from Docker Hub, per language */
  tags: {} as Partial<Record<Lang, string[]>>,
})

export function openNewProject() { newProject.open = true }
