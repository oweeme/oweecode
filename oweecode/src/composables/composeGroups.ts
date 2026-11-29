// Groups the containers of each compose project (podman compose / docker compose) so the Containers panel can
// show them as one card, like Podman Desktop does, with actions for the whole group and its published ports.
import type { ContainerInfo } from './useContainerStore'

export interface PortLink { host: string; hostPort: number; containerPort: number; service: string; web: boolean }
export interface ComposeGroup { project: string; dir: string; containers: ContainerInfo[]; running: number; ports: PortLink[] }

const DB_PORTS = new Set([3306, 5432, 6379, 27017, 11211, 9042, 1433, 1521, 5672, 9200, 2181, 9092])

/** "127.0.0.1:3307->3306/tcp, 0.0.0.0:8080->80/tcp" -> published ports (tcp only, duplicates of IPv6 dropped). */
export function parsePorts(ports: string, service = ''): PortLink[] {
  const out: PortLink[] = []
  for (const m of ports.matchAll(/(?:(\[?[0-9a-f.:]*\]?):)?(\d+)->(\d+)\/tcp/gi)) {
    const hostPort = Number(m[2]), containerPort = Number(m[3])
    if (out.some(p => p.hostPort === hostPort)) continue
    const bind = (m[1] ?? '').replace(/[[\]]/g, '')
    const host = !bind || bind === '0.0.0.0' || bind === '::' ? 'localhost' : bind
    out.push({ host, hostPort, containerPort, service, web: !DB_PORTS.has(containerPort) })
  }
  return out
}

export function groupCompose(list: ContainerInfo[]): ComposeGroup[] {
  const map = new Map<string, ComposeGroup>()
  for (const c of list) {
    if (!c.compose_project) continue
    const key = `${c.compose_project}\u0000${c.compose_dir}`
    if (!map.has(key)) map.set(key, { project: c.compose_project, dir: c.compose_dir, containers: [], running: 0, ports: [] })
    const g = map.get(key)!
    g.containers.push(c)
    if (c.running) g.running++
    for (const p of parsePorts(c.ports, c.compose_service)) if (!g.ports.some(x => x.hostPort === p.hostPort)) g.ports.push(p)
  }
  for (const g of map.values()) {
    g.containers.sort((a, b) => a.compose_service.localeCompare(b.compose_service))
    g.ports.sort((a, b) => Number(b.web) - Number(a.web) || a.hostPort - b.hostPort)
  }
  // running groups first, then by name
  return [...map.values()].sort((a, b) => Number(b.running > 0) - Number(a.running > 0) || a.project.localeCompare(b.project))
}

/** The service to open a terminal in: the app, not its database. */
export function mainService(g: ComposeGroup): string {
  const svcs = g.containers.map(c => c.compose_service)
  const db = /^(db|mysql|mariadb|postgres|postgresql|redis|mongo|mongodb|pma|phpmyadmin|mailpit|adminer)$/i
  return svcs.find(s => s === 'app') ?? svcs.find(s => !db.test(s)) ?? svcs[0] ?? 'app'
}

export const COMPOSE_FILES = ['compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml', 'podman-compose.yml', 'podman-compose.yaml']
