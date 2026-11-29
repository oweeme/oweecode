// "Container" mode of Create project: the project runs inside an official image (Podman or Docker) with the
// language version picked from Docker Hub, so nobody has to install that version. Writes a Containerfile,
// compose.yaml (app + optional PostgreSQL / MySQL / Redis) and .devcontainer/devcontainer.json; the source
// stays on disk (mounted at /app), so OweeCode edits it as usual.
import type { Lang, NewFile, RunCmd } from './projectTemplates'

export type Service = 'postgres' | 'mysql' | 'redis'
export interface ContainerTools { engine: string; version: string; compose: string; images: string[] }
export type Ports = Partial<Record<Service, number>>
export interface ContainerOptions {
  /** "podman compose", "docker compose", "podman-compose"… */
  compose: string
  /** host ports for the databases (default: SERVICES[s].port), picked free by the window */
  ports?: Ports
  /** image tag: "3.13-slim", "24-slim", "1.27", "1.99-slim", "8.4-cli" */
  tag: string
  services: Service[]
}

/** Official image, Docker Hub filter for its tags, and a list for when Docker Hub cannot be reached. */
export const IMAGES: Record<Exclude<Lang, 'web'>, { repo: string; pattern: string; fallback: string[] }> = {
  python: { repo: 'python', pattern: '^\\d+\\.\\d+-slim$', fallback: ['3.14-slim', '3.13-slim', '3.12-slim', '3.11-slim', '3.10-slim'] },
  node: { repo: 'node', pattern: '^\\d+-slim$', fallback: ['26-slim', '24-slim', '22-slim', '20-slim'] },
  go: { repo: 'golang', pattern: '^\\d+\\.\\d+$', fallback: ['1.27', '1.26', '1.25', '1.24'] },
  rust: { repo: 'rust', pattern: '^\\d+\\.\\d+-slim$', fallback: ['1.99-slim', '1.95-slim', '1.90-slim'] },
  php: { repo: 'php', pattern: '^\\d+\\.\\d+-cli$', fallback: ['8.5-cli', '8.4-cli', '8.3-cli', '8.2-cli'] },
}
export const imageOf = (lang: Lang, tag: string) => (lang === 'web' ? 'docker.io/library/nginx:alpine' : `docker.io/library/${IMAGES[lang].repo}:${tag}`)
/** "3.13-slim" -> "3.13", "24-slim" -> "24" */
export const tagVersion = (tag: string) => tag.match(/^\d+(\.\d+)*/)?.[0] ?? ''

export const SERVICES: Record<Service, { name: string; image: string; port: string; env: Record<string, string>; volume: string; url: string; envKey: string; health: string }> = {
  postgres: {
    name: 'PostgreSQL', image: 'docker.io/library/postgres:17-alpine', port: '5433:5432',
    env: { POSTGRES_USER: 'app', POSTGRES_PASSWORD: 'app', POSTGRES_DB: 'app' }, volume: 'pgdata:/var/lib/postgresql/data',
    url: 'postgresql://app:app@postgres:5432/app', envKey: 'DATABASE_URL', health: 'pg_isready -U app -d app',
  },
  mysql: {
    name: 'MySQL', image: 'docker.io/library/mysql:8.4', port: '3307:3306',
    env: { MYSQL_ROOT_PASSWORD: 'root', MYSQL_DATABASE: 'app', MYSQL_USER: 'app', MYSQL_PASSWORD: 'app' }, volume: 'mysqldata:/var/lib/mysql',
    // 127.0.0.1 over TCP: answers only once the real server is up (not the one that initializes the data)
    url: 'mysql://app:app@mysql:3306/app', envKey: 'MYSQL_URL', health: 'mysqladmin ping -h 127.0.0.1 -uapp -papp --silent',
  },
  redis: {
    name: 'Redis', image: 'docker.io/library/redis:7-alpine', port: '6380:6379', env: {}, volume: 'redisdata:/data',
    url: 'redis://redis:6379/0', envKey: 'REDIS_URL', health: 'redis-cli ping',
  },
}

/** What runs inside the container for each template: the server (compose up), a program, tests, a build. */
interface Inner { serve?: string; run?: string; test?: string; build?: string; port?: number; setup: string[] }
function inner(template: string, name: string): Inner {
  switch (template) {
    case 'py-basic': case 'py-tk': return { run: 'python -m app.main', test: 'python -m pytest', setup: [] }
    case 'py-fastapi': return { serve: 'uvicorn app.main:app --reload --host 0.0.0.0 --port 8000', port: 8000, test: 'python -m pytest', setup: [] }
    case 'py-flask': return { serve: 'flask --app app run --debug --host 0.0.0.0 --port 5000', port: 5000, test: 'python -m pytest', setup: [] }
    case 'py-django': return { serve: 'python manage.py runserver 0.0.0.0:8000', port: 8000, test: 'python manage.py migrate', setup: ['django-admin startproject config .'] }
    case 'node-basic': return { run: 'node src/index.js', test: 'npm test', setup: ['npm install'] }
    case 'node-express': return { serve: 'npm run dev', port: 3000, test: 'npm test', setup: ['npm install'] }
    case 'node-vue': case 'node-quasar': case 'node-react':
      return { serve: 'npm run dev -- --host 0.0.0.0', port: 5173, build: 'npm run build', setup: ['npm install'] }
    case 'go-cli': return { run: `go run ./cmd/${name}`, test: 'go test ./...', setup: ['go mod tidy'] }
    case 'go-api': return { serve: 'go run ./cmd/server', port: 8080, test: 'go test ./...', setup: ['go mod tidy'] }
    case 'rust-bin': return { run: 'cargo run', test: 'cargo test', setup: ['cargo build'] }
    case 'rust-lib': return { test: 'cargo test', setup: ['cargo build'] }
    case 'rust-axum': return { serve: 'cargo run', port: 3000, test: 'cargo test', setup: ['cargo build'] }
    case 'php-basic': case 'php-api': return { serve: 'php -S 0.0.0.0:8000 -t public', port: 8000, setup: [] }
    default: return { serve: '', port: 8080, setup: [] }   // web-static: nginx serves the folder
  }
}

const yamlCmd = (cmd: string) => JSON.stringify(['sh', '-c', cmd])

function containerfile(lang: Lang, tag: string, services: Service[], cmd: string): string {
  const from = `FROM ${imageOf(lang, tag)}\n`
  const tail = `WORKDIR /app\nCOPY . .\n${cmd ? `CMD ${yamlCmd(cmd)}\n` : ''}`
  switch (lang) {
    case 'python':
      return `${from}ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_DISABLE_PIP_VERSION_CHECK=1 PIP_ROOT_USER_ACTION=ignore\nWORKDIR /app\n# dependencies live in the image: after changing requirements.txt run "compose build"\nCOPY requirements.txt ./\nRUN pip install --no-cache-dir -r requirements.txt\nCOPY . .\n${cmd ? `CMD ${yamlCmd(cmd)}\n` : ''}`
    case 'php': {
      const ext = [services.includes('mysql') ? 'pdo_mysql' : '', services.includes('postgres') ? 'pdo_pgsql' : ''].filter(Boolean)
      const apt = ['git', 'unzip', ...(services.includes('postgres') ? ['libpq-dev'] : [])]
      return `${from}RUN apt-get update && apt-get install -y --no-install-recommends ${apt.join(' ')} && rm -rf /var/lib/apt/lists/*${ext.length ? ` \\\n && docker-php-ext-install ${ext.join(' ')}` : ''}\nCOPY --from=docker.io/library/composer:2 /usr/bin/composer /usr/local/bin/composer\n${tail}`
    }
    default:
      return from + tail
  }
}

/** Host port of a service (published on 127.0.0.1) and its port inside the container. */
export const hostPort = (s: Service, ports?: Ports) => ports?.[s] ?? Number(SERVICES[s].port.split(':')[0])
const innerPort = (s: Service) => SERVICES[s].port.split(':')[1]
/** The URL of a service from this computer. */
export const hostUrl = (s: Service, ports?: Ports) => SERVICES[s].url.replace(`${s}:${innerPort(s)}`, `127.0.0.1:${hostPort(s, ports)}`)

/** Free host ports for the services: their usual one, or the next ones not taken by `used`. */
export function pickPorts(services: Service[], used: Iterable<number>): Ports {
  const taken = new Set(used)
  const out: Ports = {}
  for (const s of services) {
    let p = hostPort(s)
    while (taken.has(p)) p++
    taken.add(p)
    out[s] = p
  }
  return out
}

const svc = (name: string, lines: string[]) => `  ${name}:\n${lines.map(l => `    ${l}`).join('\n')}\n`

/** The database services of compose.yaml (with healthchecks) and their named volumes. */
function servicesYaml(services: Service[], ports?: Ports): { yaml: string; named: string[] } {
  let yaml = ''
  const named: string[] = []
  for (const s of services) {
    const d = SERVICES[s]
    yaml += svc(s, [
      `image: ${d.image}`,
      'ports:', `  - "127.0.0.1:${hostPort(s, ports)}:${innerPort(s)}"`,
      ...(Object.keys(d.env).length ? ['environment:', ...Object.entries(d.env).map(([k, v]) => `  ${k}: ${JSON.stringify(v)}`)] : []),
      'volumes:', `  - ${d.volume}`,
      'healthcheck:', `  test: ${JSON.stringify(['CMD-SHELL', d.health])}`, '  interval: 3s', '  timeout: 5s', '  retries: 40',
    ])
    named.push(d.volume.split(':')[0])
  }
  return { yaml, named }
}

/** "Local + services": the code runs on this computer, only the databases run in containers. */
export function servicesOnly(services: Service[], compose: string, ports?: Ports) {
  const sv = servicesYaml(services, ports)
  const files: NewFile[] = [{ path: 'compose.yaml', content: `# Bases de datos del proyecto (el código corre en tu computadora)\nservices:\n${sv.yaml}volumes:\n${sv.named.map(n => `  ${n}:`).join('\n')}\n` }]
  const run: RunCmd[] = [
    { label: 'Levantar las bases de datos', command: `${compose} up -d` },
    { label: 'Detener las bases de datos', command: `${compose} stop` },
  ]
  return { files, setup: [`${compose} up -d`], run }
}

/** Files, setup and run commands of the container mode, for a project already built by the language template. */
export function containerize(o: { name: string; slug: string; template: string; lang: Lang; git?: boolean; install?: boolean }, c: ContainerOptions) {
  const lang = o.lang
  const i = inner(o.template, o.slug)
  const services = lang === 'web' ? [] : c.services
  const files: NewFile[] = []
  const vols: string[] = lang === 'web' ? ['.:/usr/share/nginx/html:ro,Z'] : ['.:/app:Z']
  const named: string[] = []
  if (lang === 'go') { vols.push('gomod:/go/pkg/mod', 'gobuild:/root/.cache/go-build'); named.push('gomod', 'gobuild') }
  if (lang === 'rust') { vols.push('cargo:/usr/local/cargo/registry', 'target:/app/target'); named.push('cargo', 'target') }
  const env: Record<string, string> = {}
  for (const s of services) env[SERVICES[s].envKey] = SERVICES[s].url
  // a desktop window (Tkinter): the container draws on this computer's screen (X11 / XWayland)
  const gui = o.template === 'py-tk'
  if (gui) {
    vols.push('/tmp/.X11-unix:/tmp/.X11-unix:ro', '${XAUTHORITY:-/dev/null}:/tmp/.Xauthority:ro')
    env.DISPLAY = '${DISPLAY:-:0}'
    env.XAUTHORITY = '/tmp/.Xauthority'
  }
  // slim images have no Tk: Tkinter needs the full one
  const tag = gui ? c.tag.replace(/-slim$/, '') : c.tag

  let yaml = 'services:\n'
  const app: string[] = []
  if (lang === 'web') app.push(`image: ${imageOf('web', '')}`)
  else app.push('build:', '  context: .', '  dockerfile: Containerfile')
  if (lang !== 'web') app.push('working_dir: /app')
  app.push('volumes:', ...vols.map(v => `  - ${v}`))
  if (i.port) app.push('ports:', `  - "${i.port}:${lang === 'web' ? 80 : i.port}"`)
  if (Object.keys(env).length) app.push('environment:', ...Object.entries(env).map(([k, v]) => `  ${k}: ${JSON.stringify(v)}`))
  if (lang !== 'web') app.push(`command: ${yamlCmd(i.serve || i.run || 'sleep infinity')}`)
  // the app starts once each database answers (healthcheck), not just when its container starts
  if (services.length) app.push('depends_on:', ...services.flatMap(s => [`  ${s}:`, '    condition: service_healthy']))
  yaml += svc('app', app)
  const sv = servicesYaml(services, c.ports)
  yaml += sv.yaml
  named.push(...sv.named)
  if (named.length) yaml += `volumes:\n${named.map(n => `  ${n}:`).join('\n')}\n`
  files.push({ path: 'compose.yaml', content: yaml })
  if (lang !== 'web') files.push({ path: 'Containerfile', content: containerfile(lang, tag, services, i.serve || i.run || '') })
  files.push({ path: '.dockerignore', content: '.git\n.venv\nnode_modules\ntarget\ndist\n__pycache__\n.env\n' })
  files.push({
    path: '.devcontainer/devcontainer.json',
    content: JSON.stringify({ name: o.name, dockerComposeFile: '../compose.yaml', service: 'app', workspaceFolder: lang === 'web' ? '/usr/share/nginx/html' : '/app', shutdownAction: 'stopCompose' }, null, 2) + '\n',
  })
  if (services.length) {
    // the same URL from this computer: published port on 127.0.0.1
    const host = (s: Service) => hostUrl(s, c.ports)
    files.push({
      path: '.env.example',
      content: `# Dentro del contenedor (compose.yaml ya las define)\n${services.map(s => `${SERVICES[s].envKey}=${SERVICES[s].url}`).join('\n')}\n\n# Desde tu máquina (panel de Base de datos de OweeCode, otros clientes)\n${services.map(s => `# ${SERVICES[s].envKey}=${host(s)}`).join('\n')}\n`,
    })
  }

  const cr = (cmd: string) => `${c.compose} run --rm app ${cmd}`
  const setup: string[] = []
  if (o.git) setup.push('git init -q')
  if (o.install !== false) {
    setup.push(lang === 'web' ? `${c.compose} pull` : `${c.compose} build`)
    for (const s of i.setup) setup.push(cr(s))
  }
  const run: RunCmd[] = []
  if (i.serve !== undefined) run.push({ label: 'Servidor (contenedor)', command: `${c.compose} up`, port: i.port })
  if (i.run) run.push({ label: 'Ejecutar (contenedor)', command: cr(i.run) })
  if (i.test) run.push({ label: o.template === 'py-django' ? 'Migraciones' : 'Pruebas', command: cr(i.test) })
  if (i.build) run.push({ label: 'Compilar', command: cr(i.build) })
  run.push({ label: 'Terminal dentro del contenedor', command: lang === 'web' ? `${c.compose} exec app sh` : cr('bash') })
  run.push({ label: 'Detener', command: `${c.compose} down` })
  return { files, setup, run }
}

/** Requirements / npm packages for the services the user added, so the code can connect right away. */
export function serviceDeps(lang: Lang, services: Service[]): string[] {
  const py: Record<Service, string> = { postgres: 'psycopg[binary]', mysql: 'pymysql', redis: 'redis' }
  const js: Record<Service, string> = { postgres: 'pg', mysql: 'mysql2', redis: 'redis' }
  if (lang === 'python') return services.map(s => py[s])
  if (lang === 'node') return services.map(s => js[s])
  return []
}

/** How to get Podman and compose with what this machine has. */
export function containerHints(t: ContainerTools | null, tools: string[]): string[] {
  if (!t?.engine) return ['sudo apt install podman podman-compose']
  if (!t.compose) return t.engine === 'podman' ? [tools.includes('uv') ? 'uv tool install podman-compose' : 'sudo apt install podman-compose'] : ['sudo apt install docker-compose-plugin']
  return []
}
