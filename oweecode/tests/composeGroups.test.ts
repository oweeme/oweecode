import { describe, expect, it } from 'vitest'
import { groupCompose, mainService, parsePorts } from '../src/composables/composeGroups'

const c = (name: string, project: string, service: string, ports = '', running = true, dir = `/home/u/Dev/${project}`) =>
  ({ id: name, image: 'x', name, status: running ? 'Up' : 'Exited', ports, created: '', running, compose_project: project, compose_dir: dir, compose_service: service, project_label: '' })

describe('compose groups', () => {
  it('parses published ports', () => {
    expect(parsePorts('127.0.0.1:3307->3306/tcp')).toEqual([{ host: '127.0.0.1', hostPort: 3307, containerPort: 3306, service: '', web: false }])
    expect(parsePorts('0.0.0.0:8080->80/tcp, :::8080->80/tcp, 0.0.0.0:53->53/udp').map(p => [p.host, p.hostPort, p.web])).toEqual([['localhost', 8080, true]])
    expect(parsePorts('')).toEqual([])
  })
  it('groups by project and folder, running first, web ports first', () => {
    const g = groupCompose([
      c('eseni_db_1', 'eseni', 'db', '0.0.0.0:3306->3306/tcp', false), c('eseni_web_1', 'eseni', 'web', '0.0.0.0:8080->80/tcp', false),
      c('api-mysql-1', 'api', 'mysql', '127.0.0.1:3307->3306/tcp'), c('api-app-1', 'api', 'app', '0.0.0.0:8000->8000/tcp'),
      { ...c('solo', '', ''), compose_project: '' },
    ])
    expect(g.map(x => [x.project, x.running, x.containers.length])).toEqual([['api', 2, 2], ['eseni', 0, 2]])
    expect(g[0].ports.map(p => p.hostPort)).toEqual([8000, 3307])
    expect(mainService(g[0])).toBe('app')
    expect(mainService(g[1])).toBe('web')
  })
})
