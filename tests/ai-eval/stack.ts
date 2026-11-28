import { execFileSync, spawn, type ChildProcess } from 'node:child_process'
import { createWriteStream, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

// The backend this harness owns: a fresh database before every scenario means dropping the eval database and
// restarting the app, which migrates, seeds the demo users and runs the legacy import on start
// (src/RtCareFlow.App/Data/DataModule.cs → InitializeDatabaseAsync).

export const config = {
  apiPort: Number(process.env.EVAL_API_PORT ?? 5170),
  webPort: Number(process.env.EVAL_WEB_PORT ?? 5220),
  database: process.env.EVAL_DB ?? 'RtCareFlow_eval',
  dbContainer: process.env.EVAL_DB_CONTAINER ?? 'rtcareflow-db-1',
  saPassword: process.env.EVAL_SA_PASSWORD ?? 'RtCareFlow!2026',
}

const repo = path.resolve(import.meta.dirname, '../..')
const apiUrl = `http://localhost:${config.apiPort}`

// Only a database meant for this harness may be dropped: RtCareFlow_eval, RtCareFlow_eval2, RtCareFlow_eval_lane_b…
if (!/_eval[A-Za-z0-9_]*$/.test(config.database))
  throw new Error(`EVAL_DB must end with "_eval" plus an optional suffix, e.g. RtCareFlow_eval2 (got ${config.database})`)

let backend: ChildProcess | null = null
let logFile = ''

function sql(query: string) {
  execFileSync(
    'docker',
    ['exec', config.dbContainer, '/opt/mssql-tools18/bin/sqlcmd', '-S', 'localhost', '-U', 'sa', '-P', config.saPassword, '-C', '-b', '-Q', query],
    { stdio: 'pipe' },
  )
}

export function dropDatabase() {
  const db = config.database
  sql(`IF DB_ID('${db}') IS NOT NULL BEGIN ALTER DATABASE [${db}] SET SINGLE_USER WITH ROLLBACK IMMEDIATE; DROP DATABASE [${db}]; END`)
}

async function healthy() {
  try {
    return (await fetch(`${apiUrl}/health`)).ok
  } catch {
    return false
  }
}

export async function startBackend(log: string) {
  if (!process.env.Ai__ApiKey) throw new Error('Ai__ApiKey is not set (run through run.sh with AI_KEY_FILE)')
  if (await healthy()) throw new Error(`Something already answers on ${apiUrl}; stop it first (the harness owns this port)`)
  logFile = log
  const out = createWriteStream(log)
  backend = spawn('dotnet', ['run', '--no-build', '--project', 'src/RtCareFlow.App', '--no-launch-profile'], {
    cwd: repo,
    detached: true, // own process group, so stopBackend() also ends the app process `dotnet run` starts
    env: {
      ...process.env,
      ConnectionStrings__Default: `Server=localhost,1433;Database=${config.database};User Id=sa;Password=${config.saPassword};TrustServerCertificate=True;Encrypt=False`,
      ASPNETCORE_URLS: apiUrl,
    },
  })
  backend.stdout?.pipe(out)
  backend.stderr?.pipe(out)
  const started = Date.now()
  while (Date.now() - started < 180_000) {
    if (await healthy()) return Date.now() - started
    if (backend.exitCode !== null) throw new Error(`Backend exited with ${backend.exitCode}, see ${log}`)
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error(`Backend not healthy after 180 s, see ${log}`)
}

export async function stopBackend() {
  const b = backend
  backend = null
  if (!b?.pid) return
  try {
    process.kill(-b.pid, 'SIGTERM')
  } catch {
    /* already gone */
  }
  for (let i = 0; i < 40 && (await healthy()); i++) await new Promise((r) => setTimeout(r, 250))
  if (await healthy())
    try {
      process.kill(-b.pid, 'SIGKILL')
    } catch {
      /* already gone */
    }
  scrubLog()
}

/** The provider key must never land in a saved file, even if some library logged it. */
function scrubLog() {
  const key = process.env.Ai__ApiKey
  if (!logFile || !key) return
  const text = readFileSync(logFile, 'utf8')
  if (text.includes(key)) writeFileSync(logFile, text.replaceAll(key, '***'))
}

/** Fresh state: stop the backend, drop the eval database, start again (migrate + seed + legacy import). */
export async function freshBackend(log: string) {
  await stopBackend()
  dropDatabase()
  return startBackend(log)
}
