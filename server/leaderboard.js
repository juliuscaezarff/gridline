// Public lap-time leaderboard: JSON routes, the server-rendered /leaderboard
// page and the owner's CLI. Browsers report their own laps, so times can be
// faked. See docs/decisions/leaderboard-L6.md.
import { createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompress, constants } from 'node:zlib'
import { promisify } from 'node:util'
import { clientAddress } from './admin/auth.js'
import { BOARDS, PERIODS, checkLap, isBoard } from './leaderboard-rules.js'
import { dataFile, openStore, sharedStore } from './leaderboard-store.js'
import { getCircuit, legacyCircuitId } from '../src/circuits/registry.js'
import {
  boardName,
  boardTable,
  escape,
  lapTime,
  periodName,
  unavailable,
  weekLabel,
} from '../src/ui/leaderboard-view.js'

export const WRITES_PER_MINUTE = 12
const MAX_BODY = 1024
const token = /^[0-9a-f]{32}$/
export const ownerOf = (secret) =>
  createHash('sha256')
    .update('redline-gp leaderboard v1\n' + secret)
    .digest()

// In memory only: a salted digest of the client address for one minute.
// Railway's edge sends the client address in X-Real-IP.
const salt = randomBytes(16)
const buckets = new Map()
setInterval(() => {
  const now = Date.now()
  for (const [key, bucket] of buckets) if (now - bucket.start >= 60000) buckets.delete(key)
}, 60000).unref()
function limited(req) {
  const address = clientAddress(req)
  const key = createHash('sha256').update(salt).update(address).digest('base64url')
  const now = Date.now()
  let bucket = buckets.get(key)
  if (!bucket || now - bucket.start >= 60000) buckets.set(key, (bucket = { start: now, count: 0 }))
  return ++bucket.count > WRITES_PER_MINUTE
}

function json(res, status, body, headers = {}) {
  const text = body === undefined ? '' : JSON.stringify(body)
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    ...(text ? { 'Content-Type': 'application/json; charset=utf-8' } : {}),
    ...headers,
  })
  res.end(text)
}

// Cross-site pages cannot read or write. Browsers send Sec-Fetch-Site, and
// the JSON body and custom header also force a CORS preflight we never answer.
function sameOrigin(req) {
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin') return false
  const origin = req.headers.origin
  if (!origin || (origin === 'null' && site === 'same-origin')) return true
  try {
    const host = new URL(origin).host
    return (
      host === req.headers.host ||
      (!!process.env.RAILWAY_ENVIRONMENT_ID && host === req.headers['x-forwarded-host'])
    )
  } catch {
    return false
  }
}

function readBody(req) {
  return new Promise((done) => {
    if (Number(req.headers['content-length']) > MAX_BODY) return done({ status: 413 })
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] || '')) return done({ status: 415 })
    const chunks = []
    let size = 0
    const timer = setTimeout(() => done({ status: 408 }), 5000)
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_BODY) {
        clearTimeout(timer)
        req.removeAllListeners('data')
        done({ status: 413 })
      } else chunks.push(chunk)
    })
    req.on('end', () => {
      clearTimeout(timer)
      if (size > MAX_BODY) return
      try {
        done({ body: JSON.parse(Buffer.concat(chunks).toString('utf8')) })
      } catch {
        done({ status: 400 })
      }
    })
    req.on('error', () => done({ status: 400 }))
  })
}

async function write(req, res) {
  req.on('error', () => {})
  const refuse = (status, error = 'request', headers = {}) => {
    // Never keep reading a refused, oversized or slow upload.
    json(res, status, { error }, { Connection: 'close', ...headers })
    res.on('finish', () => req.destroy())
  }
  if (req.method !== 'POST') return refuse(405)
  if (!sameOrigin(req)) return refuse(403)
  const secret = req.headers['x-leaderboard-token']
  if (!token.test(secret || '')) return refuse(400)
  if (limited(req)) return refuse(429, 'rate', { 'Retry-After': '60' })
  const { status, body } = await readBody(req)
  if (status) return refuse(status)
  const store = sharedStore()
  if (!store) return json(res, 503, { error: 'unavailable' })
  try {
    const lap = checkLap(body)
    if (!lap.ok) return json(res, 422, { error: lap.error })
    return json(res, 200, store.submit(ownerOf(secret), lap))
  } catch (error) {
    console.error('Leaderboard unavailable', error.code)
    return json(res, 503, { error: 'unavailable' })
  }
}

function read(req, res, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'request' })
  const board = url.searchParams.get('board')
  let circuit
  try {
    circuit = getCircuit(url.searchParams.get('circuit') ?? legacyCircuitId)
  } catch {
    return json(res, 400, { error: 'circuit' })
  }
  const period = url.searchParams.get('period') || 'all'
  if (!isBoard(board) || !PERIODS.includes(period)) return json(res, 400, { error: 'board' })
  const store = sharedStore()
  if (!store) return json(res, 503, { error: 'unavailable' })
  const secret = req.headers['x-leaderboard-token']
  const owner = token.test(secret || '') ? ownerOf(secret) : null
  try {
    const view = store.board({ board, circuitId: circuit.id, period, owner })
    return json(res, 200, { ...view, week: new Date(view.week).toISOString().slice(0, 10) })
  } catch (error) {
    console.error('Leaderboard unavailable', error.code)
    return json(res, 503, { error: 'unavailable' })
  }
}

// The page shell comes from Vite (leaderboard.html). Rows are rendered here so
// the page works without JavaScript and without loading the 3D game.
let shell
async function page(req, res, url, vite) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405)
    return res.end()
  }
  const board = isBoard(url.searchParams.get('board')) ? url.searchParams.get('board') : 'intermediate'
  let circuit
  try {
    circuit = getCircuit(url.searchParams.get('circuit') ?? legacyCircuitId)
  } catch {
    res.writeHead(400)
    return res.end()
  }
  const period = PERIODS.includes(url.searchParams.get('period')) ? url.searchParams.get('period') : 'all'
  const template = vite
    ? await vite.transformIndexHtml('/leaderboard', await readFile('leaderboard.html', 'utf8'))
    : (shell ??= await readFile(resolve('dist', 'leaderboard.html'), 'utf8').catch(() =>
        // Unbuilt checkouts (unit tests) still get the rows, without the bundled styles.
        readFile('leaderboard.html', 'utf8'),
      ))
  let view = null
  try {
    view = sharedStore()?.board({ board, circuitId: circuit.id, period }) ?? null
  } catch (error) {
    console.error('Leaderboard unavailable', error.code)
  }
  const link = (b, p) => `/leaderboard?board=${b}&amp;period=${p}&amp;circuit=${circuit.id}`
  const tab = (href, label, current) =>
    `<a href="${href}"${current ? ' aria-current="page"' : ''}>${label}</a>`
  const leader = view?.entries[0]
  const summary = !view
    ? 'Lap times are temporarily unavailable.'
    : leader
      ? `${escape(leader.nickname)} leads ${boardName(board)} in ${lapTime(leader.ms)}.`
      : `No ${boardName(board)} laps yet.`
  const html = `<nav class="lb-tabs" aria-label="Difficulty">${BOARDS.map((b) => tab(link(b, period), boardName(b), b === board)).join('')}</nav>
    <nav class="lb-tabs lb-periods" aria-label="Period">${PERIODS.map((p) => tab(link(board, p), periodName[p], p === period)).join('')}</nav>
    <section class="lb-board" id="board" data-board="${board}" data-period="${period}" data-circuit="${circuit.id}" aria-labelledby="board-title">
      <h2 id="board-title">${boardName(board)} · ${periodName[period]}</h2>
      ${
        view
          ? `<p class="lb-meta">${view.total} ranked driver${view.total === 1 ? '' : 's'}${period === 'week' ? ' · ' + weekLabel(view.week) : ''}</p>${boardTable(view)}`
          : unavailable
      }
      <div id="own" class="lb-own-note" aria-live="polite"></div>
    </section>`
  const body = Buffer.from(
    template.replace('<!-- Leaderboard -->', html).replace('<!-- Leaderboard summary -->', summary),
  )
  const br = (req.headers['accept-encoding'] || '').split(',').some((value) => {
    const match = /^br(?:\s*;\s*q=([\d.]+))?$/i.exec(value.trim())
    return match && Number(match[1] ?? 1) > 0
  })
  const out = br
    ? await promisify(brotliCompress)(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } })
    : body
  res.writeHead(view ? 200 : 503, {
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Length': out.length,
    'Cache-Control': 'no-cache',
    Vary: 'Accept-Encoding',
    ...(br && { 'Content-Encoding': 'br' }),
  })
  res.end(req.method === 'HEAD' ? undefined : out)
}

export function leaderboard(req, res, url, vite) {
  const path = url.pathname
  if (path === '/leaderboard' || path === '/leaderboard.html')
    return page(req, res, url, vite).catch((error) => {
      console.error('Leaderboard page unavailable', error.code)
      if (!res.headersSent) res.writeHead(503, { 'Cache-Control': 'no-store' })
      res.end()
    })
  if (path === '/api/leaderboard') return read(req, res, url)
  if (path === '/api/leaderboard/laps') return write(req, res)
  return json(res, 404, { error: 'request' })
}

// Owner CLI, run inside the service like the player and race counts:
//   npm run --silent leaderboard -- --list [--board hard] [--hidden]
//   npm run --silent leaderboard -- --hide <entry>
//   npm run --silent leaderboard -- --unhide <entry>
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const value = (flag) => (args.includes(flag) ? (args[args.indexOf(flag) + 1] ?? '') : undefined)
  const fail = (message) => {
    console.error(message)
    process.exit(1)
  }
  if (!dataFile) fail('Set PLAYER_DATA_DIR or mount a Railway volume to use the leaderboard')
  if (!existsSync(dataFile)) fail('The leaderboard has not started. Deploy the server with a volume first.')
  const hide = value('--hide'),
    unhide = value('--unhide')
  if (hide !== undefined || unhide !== undefined) {
    const id = hide ?? unhide
    if (!/^[a-z2-9]{8}$/.test(id)) fail('Give the 8-character entry from --list, for example --hide k3m9x2qa')
    const store = openStore(dataFile, { timeout: 2000 })
    const changed = hide !== undefined ? store.hide(id) : store.unhide(id)
    store.close()
    if (!changed) fail('No entry ' + id)
    console.log((hide !== undefined ? 'Hidden ' : 'Shown ') + id)
  } else if (args.includes('--list')) {
    const board = value('--board')
    if (board !== undefined && !isBoard(board)) fail('Choose --board ' + BOARDS.join(', '))
    let rows
    try {
      const store = openStore(dataFile, { readOnly: true })
      rows = store.list({ board, ...(args.includes('--hidden') && { hidden: true }) })
      store.close()
    } catch {
      fail('The leaderboard has not started. Deploy the server with a volume first.')
    }
    const table = [
      ['ENTRY', 'CIRCUIT', 'BOARD', 'LAP', 'NICKNAME', 'GEARBOX', 'INPUT', 'SET (UTC)', 'STATUS'],
    ].concat(
      rows.map((r) => [
        r.id,
        r.circuitId,
        r.board,
        lapTime(r.ms),
        r.nickname,
        r.gearbox,
        r.input,
        new Date(r.at).toISOString().slice(0, 16).replace('T', ' '),
        r.hidden ? 'hidden' : 'shown',
      ]),
    )
    const widths = table[0].map((_, i) => Math.max(...table.map((r) => [...r[i]].length)))
    for (const r of table)
      console.log(
        r
          .map((cell, i) => cell + ' '.repeat(widths[i] - [...cell].length))
          .join('  ')
          .trimEnd(),
      )
    console.log(`${rows.length} entr${rows.length === 1 ? 'y' : 'ies'}`)
  } else
    fail(
      'Usage: npm run --silent leaderboard -- --list [--board beginner|intermediate|hard] [--hidden]\n' +
        '       npm run --silent leaderboard -- --hide <entry>\n' +
        '       npm run --silent leaderboard -- --unhide <entry>',
    )
}
