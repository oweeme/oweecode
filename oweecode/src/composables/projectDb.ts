// Database example of a new project: when the user adds PostgreSQL / MySQL / Redis, each template gets a small
// "db" module that connects with the URL from the environment (compose sets it inside the container; on this
// computer the defaults point to the published ports on 127.0.0.1) and a way to check it: GET /api/db in the
// APIs, `python -m app.db` / `node src/db.js` / `go run ./cmd/dbcheck` elsewhere.
import type { Lang, NewFile } from './projectTemplates'
import { hostUrl, SERVICES, type Ports, type Service } from './projectContainer'

/** URL of a service as seen from this computer (published port on 127.0.0.1). */
export const localUrl = (s: Service, ports?: Ports) => hostUrl(s, ports)

export interface DbPatch {
  files: NewFile[]
  /** changes to the template's own files: [path, find, replace-with] */
  edits: [string, string, string][]
  /** how to check the connection */
  check?: { label: string; command: string }
  note?: string
}

function python(services: Service[], template: string, ports?: Ports): DbPatch {
  const has = (s: Service) => services.includes(s)
  const lines: string[] = [
    '"""Conexión a las bases de datos del proyecto.',
    '',
    'Las direcciones salen de variables de entorno (en el contenedor las pone compose.yaml);',
    'en tu computadora se usan los puertos publicados en 127.0.0.1 (ver .env.example).',
    '"""',
    'import os',
    '',
  ]
  for (const s of services) lines.push(`${SERVICES[s].envKey} = os.getenv("${SERVICES[s].envKey}", "${localUrl(s, ports)}")`)
  lines.push('', '', 'def check() -> dict:', '    """Se conecta a cada base de datos y devuelve su versión (o el error)."""', '    out: dict = {}')
  if (has('postgres')) lines.push(
    '    try:', '        import psycopg', '', '        with psycopg.connect(DATABASE_URL, connect_timeout=5) as conn:',
    '            out["postgres"] = conn.execute("select version()").fetchone()[0]', '    except Exception as e:  # noqa: BLE001', '        out["postgres"] = f"error: {e}"')
  if (has('mysql')) lines.push(
    '    try:', '        from urllib.parse import urlparse', '', '        import pymysql', '', '        u = urlparse(MYSQL_URL)',
    '        conn = pymysql.connect(host=u.hostname, port=u.port or 3306, user=u.username, password=u.password, database=u.path.lstrip("/"), connect_timeout=5)',
    '        with conn, conn.cursor() as cur:', '            cur.execute("select version()")', '            out["mysql"] = cur.fetchone()[0]',
    '    except Exception as e:  # noqa: BLE001', '        out["mysql"] = f"error: {e}"')
  if (has('redis')) lines.push(
    '    try:', '        import redis', '', '        out["redis"] = "PONG" if redis.Redis.from_url(REDIS_URL, socket_timeout=5).ping() else "sin respuesta"',
    '    except Exception as e:  # noqa: BLE001', '        out["redis"] = f"error: {e}"')
  lines.push('    return out', '', '', 'if __name__ == "__main__":', '    for name, value in check().items():', '        print(f"{name}: {value}")', '')
  const files: NewFile[] = [{ path: 'app/db.py', content: lines.join('\n') }]
  if (template === 'py-django') files.push({ path: 'app/__init__.py', content: '' })
  const edits: [string, string, string][] = []
  if (template === 'py-fastapi') edits.push(['app/main.py', 'from app.routers import items\n', 'from app import db\nfrom app.routers import items\n'],
    ['app/main.py', '@app.get("/health")', '@app.get("/api/db")\ndef db_check() -> dict:\n    return db.check()\n\n\n@app.get("/health")'])
  if (template === 'py-flask') edits.push(['app/routes.py', 'bp = Blueprint("main", __name__)\n', 'from app import db\n\nbp = Blueprint("main", __name__)\n\n\n@bp.get("/api/db")\ndef db_check():\n    return jsonify(db.check())\n'])
  const api = template === 'py-fastapi' || template === 'py-flask'
  return { files, edits, check: api ? { label: 'Probar la base de datos', command: 'GET /api/db' } : { label: 'Probar la base de datos', command: 'python -m app.db' } }
}

function node(services: Service[], template: string, ports?: Ports): DbPatch | null {
  if (!['node-basic', 'node-express'].includes(template)) return null
  const has = (s: Service) => services.includes(s)
  const env = (s: Service) => `process.env.${SERVICES[s].envKey} ?? '${localUrl(s, ports)}'`
  const body: string[] = [
    '// Conexión a las bases de datos del proyecto. Las direcciones salen de variables de entorno',
    '// (en el contenedor las pone compose.yaml); en tu computadora se usan los puertos de 127.0.0.1.',
    '',
    '/** Se conecta a cada base de datos y devuelve su versión (o el error). */',
    'export async function check() {',
    '  const out = {}',
  ]
  if (has('postgres')) body.push(
    '  try {', "    const { default: pg } = await import('pg')", `    const client = new pg.Client({ connectionString: ${env('postgres')} })`,
    '    await client.connect()', "    out.postgres = (await client.query('select version()')).rows[0].version", '    await client.end()',
    '  } catch (e) { out.postgres = `error: ${e.message}` }')
  if (has('mysql')) body.push(
    '  try {', "    const mysql = await import('mysql2/promise')", `    const conn = await mysql.createConnection(${env('mysql')})`,
    "    const [rows] = await conn.query('select version() as v')", '    out.mysql = rows[0].v', '    await conn.end()',
    '  } catch (e) { out.mysql = `error: ${e.message}` }')
  if (has('redis')) body.push(
    '  try {', "    const { createClient } = await import('redis')", `    const client = createClient({ url: ${env('redis')} })`,
    '    await client.connect()', '    out.redis = await client.ping()', '    await client.quit()',
    '  } catch (e) { out.redis = `error: ${e.message}` }')
  body.push('  return out', '}', '', '// node src/db.js', "if (import.meta.url === `file://${process.argv[1]}`) console.log(await check())", '')
  const edits: [string, string, string][] = []
  if (template === 'node-express') edits.push(
    ['src/server.js', "import itemsRouter from './routes/items.js'\n", "import itemsRouter from './routes/items.js'\nimport { check as dbCheck } from './db.js'\n"],
    ['src/server.js', "app.use('/api/items', itemsRouter)\n", "app.use('/api/items', itemsRouter)\napp.get('/api/db', async (_req, res) => res.json(await dbCheck()))\n"])
  return { files: [{ path: 'src/db.js', content: body.join('\n') }], edits, check: template === 'node-express' ? { label: 'Probar la base de datos', command: 'GET /api/db' } : { label: 'Probar la base de datos', command: 'node src/db.js' } }
}

function go(services: Service[], template: string, mod: string, ports?: Ports): DbPatch {
  const has = (s: Service) => services.includes(s)
  const imports = ['"context"', '"database/sql"', '"net/url"', '"os"', '"time"']
  if (has('mysql')) imports.push('"fmt"', '_ "github.com/go-sql-driver/mysql"')
  if (has('postgres')) imports.push('_ "github.com/jackc/pgx/v5/stdlib"')
  if (has('redis')) imports.push('"github.com/redis/go-redis/v9"')
  const env = (s: Service) => `getenv("${SERVICES[s].envKey}", "${localUrl(s, ports)}")`
  const b: string[] = [
    '// Package db se conecta a las bases de datos del proyecto. Las direcciones salen de variables de',
    '// entorno (en el contenedor las pone compose.yaml); en tu computadora, los puertos de 127.0.0.1.',
    'package db', '', 'import (', ...imports.map(i => `\t${i}`), ')', '',
    'func getenv(k, def string) string {', '\tif v := os.Getenv(k); v != "" {', '\t\treturn v', '\t}', '\treturn def', '}', '',
    'func version(driver, dsn string) string {', '\tdb, err := sql.Open(driver, dsn)', '\tif err != nil {', '\t\treturn "error: " + err.Error()', '\t}',
    '\tdefer db.Close()', '\tctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)', '\tdefer cancel()',
    '\tvar v string', '\tif err := db.QueryRowContext(ctx, "select version()").Scan(&v); err != nil {', '\t\treturn "error: " + err.Error()', '\t}', '\treturn v', '}', '',
  ]
  if (has('mysql')) b.push(
    '// mysqlDSN convierte mysql://usuario:clave@host:puerto/base al formato del driver.',
    'func mysqlDSN(raw string) string {', '\tu, err := url.Parse(raw)', '\tif err != nil {', '\t\treturn raw', '\t}', '\tpass, _ := u.User.Password()',
    '\treturn fmt.Sprintf("%s:%s@tcp(%s)/%s", u.User.Username(), pass, u.Host, u.Path[1:])', '}', '')
  b.push('// Check se conecta a cada base de datos y devuelve su versión (o el error).', 'func Check() map[string]string {', '\tout := map[string]string{}')
  if (has('postgres')) b.push(`\tout["postgres"] = version("pgx", ${env('postgres')})`)
  if (has('mysql')) b.push(`\tout["mysql"] = version("mysql", mysqlDSN(${env('mysql')}))`)
  if (has('redis')) b.push(
    `\tif opt, err := redis.ParseURL(${env('redis')}); err != nil {`, '\t\tout["redis"] = "error: " + err.Error()', '\t} else {',
    '\t\tctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)', '\t\tdefer cancel()',
    '\t\tif pong, err := redis.NewClient(opt).Ping(ctx).Result(); err != nil {', '\t\t\tout["redis"] = "error: " + err.Error()', '\t\t} else {', '\t\t\tout["redis"] = pong', '\t\t}', '\t}')
  b.push('\treturn out', '}', '')
  let src = b.join('\n')
  if (!has('mysql') && !src.includes('url.')) src = src.replace('\t"net/url"\n', '')
  const files: NewFile[] = [
    { path: 'internal/db/db.go', content: src },
    { path: 'cmd/dbcheck/main.go', content: `// Prueba la conexión a las bases de datos: go run ./cmd/dbcheck\npackage main\n\nimport (\n\t"fmt"\n\n\t"${mod}/internal/db"\n)\n\nfunc main() {\n\tfor name, v := range db.Check() {\n\t\tfmt.Printf("%s: %s\\n", name, v)\n\t}\n}\n` },
  ]
  const edits: [string, string, string][] = []
  if (template === 'go-api') {
    files.push({ path: 'internal/handlers/db.go', content: `package handlers\n\nimport (\n\t"net/http"\n\n\t"${mod}/internal/db"\n)\n\nfunc dbCheck(w http.ResponseWriter, _ *http.Request) {\n\twriteJSON(w, http.StatusOK, db.Check())\n}\n` })
    edits.push(['internal/handlers/items.go', '\tmux.HandleFunc("GET /api/health", health)\n', '\tmux.HandleFunc("GET /api/health", health)\n\tmux.HandleFunc("GET /api/db", dbCheck)\n'])
  }
  return { files, edits, check: template === 'go-api' ? { label: 'Probar la base de datos', command: 'GET /api/db' } : { label: 'Probar la base de datos', command: 'go run ./cmd/dbcheck' } }
}

function php(services: Service[], template: string, ports?: Ports): DbPatch {
  const sql = services.filter(s => s !== 'redis')
  const b: string[] = [
    '<?php', 'declare(strict_types=1);', '', 'namespace App;', '',
    '/**', ' * Conexión a las bases de datos del proyecto con PDO. Las direcciones salen de variables de entorno',
    ' * (en el contenedor las pone compose.yaml); en tu computadora, los puertos de 127.0.0.1.', ' */',
    'final class Database', '{',
    '    /** PDO a partir de mysql://usuario:clave@host:puerto/base o postgresql://… */',
    '    public static function connect(string $url): \\PDO', '    {', '        $u = parse_url($url);',
    "        $driver = str_starts_with($url, 'mysql') ? 'mysql' : 'pgsql';",
    "        $dsn = sprintf('%s:host=%s;port=%d;dbname=%s', $driver, $u['host'], $u['port'] ?? ($driver === 'mysql' ? 3306 : 5432), ltrim($u['path'] ?? '', '/'));",
    "        return new \\PDO($dsn, $u['user'] ?? '', $u['pass'] ?? '', [\\PDO::ATTR_ERRMODE => \\PDO::ERRMODE_EXCEPTION, \\PDO::ATTR_TIMEOUT => 5]);",
    '    }', '', '    /** Se conecta a cada base de datos y devuelve su versión (o el error). */', '    public function check(): array', '    {', '        $out = [];',
  ]
  for (const s of sql) b.push(
    '        try {', `            $url = getenv('${SERVICES[s].envKey}') ?: '${localUrl(s, ports)}';`,
    `            $out['${s}'] = (string) self::connect($url)->query('select version()')->fetchColumn();`,
    '        } catch (\\Throwable $e) {', `            $out['${s}'] = 'error: ' . $e->getMessage();`, '        }')
  b.push('        return $out;', '    }', '}', '')
  const edits: [string, string, string][] = []
  if (template === 'php-api') edits.push(['public/index.php', "$router->get('/api/health', fn() => ['ok' => true]);\n", "$router->get('/api/health', fn() => ['ok' => true]);\n$router->get('/api/db', [App\\Database::class, 'check']);\n"])
  else edits.push(['public/index.php', "    '/acerca' => $home->about(),\n", "    '/acerca' => $home->about(),\n    '/db' => (function () { header('Content-Type: application/json'); return json_encode((new App\\Database())->check(), JSON_UNESCAPED_UNICODE); })(),\n"])
  return {
    files: sql.length ? [{ path: 'src/Database.php', content: b.join('\n') }] : [],
    edits: sql.length ? edits : [],
    check: sql.length ? { label: 'Probar la base de datos', command: template === 'php-api' ? 'GET /api/db' : 'GET /db' } : undefined,
    note: services.includes('redis') ? 'Redis desde PHP necesita la extensión phpredis (pecl install redis).' : undefined,
  }
}

/** The db module, the template changes and how to check it; null when the template has no backend to put it in. */
export function dbPatch(lang: Lang, template: string, services: Service[], mod: string, ports?: Ports): DbPatch | null {
  if (!services.length) return null
  if (lang === 'python') return python(services, template, ports)
  if (lang === 'node') return node(services, template, ports)
  if (lang === 'go') return go(services, template, mod, ports)
  if (lang === 'php') return php(services, template, ports)
  return null
}

/** Applies a patch to the project's files (the template's own edits must match: they are part of OweeCode). */
export function applyDbPatch(files: NewFile[], p: DbPatch): NewFile[] {
  for (const [path, find, repl] of p.edits) {
    const f = files.find(x => x.path === path)
    if (!f || !f.content.includes(find)) throw new Error(`db: no encontré dónde agregar en ${path}`)
    f.content = f.content.replace(find, repl)
  }
  for (const nf of p.files) if (!files.some(x => x.path === nf.path)) files.push(nf)
  return files
}
