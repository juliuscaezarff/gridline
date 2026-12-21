import { existsSync, readdirSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createAuth, clientAddress } from './auth.js'
import { dashboardPage, loginPage } from './pages.js'
import { listPanels, panel } from './registry.js'
import { dataFile as leaderboardFile, hideEntry, unhideEntry } from '../leaderboard-store.js'
import { dataFile, stats as sharedStats } from '../stats.js'
import { validZone } from './zone.js'

// The admin area lives under /admin only: the cookie path, the page, the panel
// APIs and its static files. Nothing here is part of the Vite build.
const COOKIE = 'rgp_admin'
const HTML = 'text/html; charset=utf-8'
const TEXT = 'text/plain; charset=utf-8'
const JSON_TYPE = 'application/json; charset=utf-8'
const publicDir = new URL('./public/', import.meta.url)
const fontDir = new URL('../../node_modules/', import.meta.url)
// The game's Fontsource files. Vite only exposes hashed copies, so read the originals.
const fonts = {
  'fonts/anybody-italic.woff2': '@fontsource-variable/anybody/files/anybody-latin-standard-italic.woff2',
  'fonts/barlow-500.woff2': '@fontsource/barlow/files/barlow-latin-500-normal.woff2',
  'fonts/barlow-700.woff2': '@fontsource/barlow/files/barlow-latin-700-normal.woff2',
  'fonts/barlow-condensed-600.woff2':
    '@fontsource/barlow-condensed/files/barlow-condensed-latin-600-normal.woff2',
}
const types = { js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8' }
const headers = {
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; " +
    "connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
}

let sqlite
try {
  sqlite = await import('node:sqlite')
} catch {}

let loaded
function loadPanels() {
  return (loaded ??= (async () => {
    const dir = new URL('./panels/', import.meta.url)
    for (const name of readdirSync(dir)
      .filter((f) => f.endsWith('.js'))
      .sort())
      await import(new URL(name, dir))
  })())
}

// A read-only connection for panels. A missing table or file reads as null.
function reader(file) {
  let db
  function read(fn) {
    if (!file || !sqlite) return null
    try {
      db ??= new sqlite.DatabaseSync(file, { readOnly: true })
      return fn(db)
    } catch (error) {
      console.error('Admin read unavailable', error?.code ?? error?.message)
      try {
        db?.close()
      } catch {}
      db = undefined
      return null
    }
  }
  read.close = () => {
    db?.close()
    db = undefined
  }
  return read
}

function send(res, status, type, body) {
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': Buffer.byteLength(body) })
  res.end(body)
}
const json = (res, status, value) => send(res, status, JSON_TYPE, JSON.stringify(value))
function redirect(res, status, location) {
  res.writeHead(status, { Location: location, 'Content-Length': 0 })
  res.end()
}
function notAllowed(res, allow) {
  res.setHeader('Allow', allow)
  send(res, 405, TEXT, 'Method not allowed')
}
// Same rule as the counters: browsers mark cross-site requests, so refuse them.
function crossSite(req) {
  const site = req.headers['sec-fetch-site']
  return site !== undefined && site !== 'same-origin'
}
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size <= limit) chunks.push(chunk)
    })
    req.on('end', () => resolve(size > limit ? null : Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}
function cookieValues(req) {
  const values = []
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at > 0 && part.slice(0, at).trim() === COOKIE) values.push(part.slice(at + 1).trim())
  }
  return values.slice(0, 4)
}
// Railway terminates TLS at its edge and forwards the original scheme.
const secure = (req) =>
  Boolean(req.socket.encrypted) || req.headers['x-forwarded-proto']?.split(',')[0].trim() === 'https'
const cookie = (req, value, maxAge) =>
  `${COOKIE}=${value}; Path=/admin; Max-Age=${maxAge}; HttpOnly; SameSite=Strict${secure(req) ? '; Secure' : ''}`

/**
 * Build the /admin request handler. It resolves true when it answered the
 * request. The server only calls it when ADMIN_PASSWORD is set.
 */
export function createAdmin({
  password,
  now = Date.now,
  file = dataFile,
  stats = sharedStats(),
  trustProxy,
} = {}) {
  if (!password) throw Error('createAdmin needs a password')
  const auth = createAuth(password, { now })
  const read = reader(file)
  const ready = loadPanels()
  ready.catch((error) => console.error('Admin panels failed to load', error))
  const styled = (id) => existsSync(new URL(`panels/${id}.css`, publicDir))

  async function session(req) {
    for (const value of cookieValues(req)) {
      const found = await auth.check(value)
      if (found) return found
    }
    return null
  }

  async function login(req, res) {
    if (crossSite(req)) {
      req.resume()
      return send(res, 403, TEXT, 'Forbidden')
    }
    const address = clientAddress(req, trustProxy)
    // Refuse before reading or comparing anything.
    const wait = auth.limiter.blocked(address)
    if (wait) {
      req.resume()
      res.setHeader('Retry-After', String(wait))
      const minutes = Math.ceil(wait / 60)
      return send(res, 429, HTML, loginPage({ error: `Too many attempts. Try again in ${minutes} min.` }))
    }
    const body = await readBody(req, 4096)
    if (body === null) return send(res, 413, TEXT, 'Request too large')
    if (!auth.matches(new URLSearchParams(body).get('password') ?? '')) {
      auth.limiter.fail(address)
      return send(res, 401, HTML, loginPage({ error: 'Wrong password.' }))
    }
    auth.limiter.clear(address)
    const { value, maxAge } = await auth.issue()
    res.setHeader('Set-Cookie', cookie(req, value, maxAge))
    return redirect(res, 303, '/admin')
  }

  async function visibility(req, res) {
    const refuse = (status, error) => {
      req.resume()
      return json(res, status, { error })
    }
    if (!(await session(req))) return refuse(401, 'Sign in again.')
    // The dashboard sends no referrer, so its same-origin POST can have Origin: null.
    const origin = req.headers.origin
    const local = `${secure(req) ? 'https' : 'http'}://${req.headers.host}`
    const opaque = origin === 'null' && req.headers['sec-fetch-site'] === 'same-origin'
    if (crossSite(req) || (origin && origin !== local && !opaque)) return refuse(403, 'Forbidden.')
    if (!/^application\/json\s*(;|$)/i.test(req.headers['content-type'] ?? ''))
      return refuse(415, 'Expected JSON.')
    const body = await readBody(req, 1024)
    if (body === null) return refuse(413, 'Request too large.')
    let change
    try {
      change = JSON.parse(body)
    } catch {
      return refuse(400, 'Invalid JSON.')
    }
    if (
      typeof change?.id !== 'string' ||
      !/^[a-hjkmnp-z2-9]{8}$/.test(change.id) ||
      typeof change.hidden !== 'boolean' ||
      Object.keys(change).length !== 2
    )
      return refuse(400, 'Invalid visibility change.')
    // A logout or expiry during the upload must also prevent the write.
    if (!(await session(req))) return refuse(401, 'Sign in again.')
    if (!file || file !== leaderboardFile) return refuse(503, 'Leaderboard unavailable.')
    try {
      const found = change.hidden ? hideEntry(change.id) : unhideEntry(change.id)
      if (!found) return refuse(404, 'Entry not found.')
    } catch {
      return refuse(503, 'Leaderboard unavailable.')
    }
    res.writeHead(204)
    res.end()
  }

  async function asset(req, res, name) {
    let source, type
    if (Object.hasOwn(fonts, name)) {
      source = new URL(fonts[name], fontDir)
      type = 'font/woff2'
    } else if (/^(?:panels\/)?[a-z0-9-]+\.(?:js|css)$/.test(name)) {
      // Scripts are only for signed-in pages. The login page needs only CSS and fonts.
      if (name.endsWith('.js') && !(await session(req))) return send(res, 401, TEXT, 'Sign in again')
      source = new URL(name, publicDir)
      type = types[name.split('.').pop()]
    } else return send(res, 404, TEXT, 'Not found')
    let body
    try {
      body = await readFile(source)
    } catch {
      return send(res, 404, TEXT, 'Not found')
    }
    return send(res, 200, type, body)
  }

  async function route(req, res, path, url) {
    const method = req.method
    const reading = method === 'GET' || method === 'HEAD'
    if (path === '/admin/login') {
      if (method === 'POST') return login(req, res)
      req.resume()
      return reading ? redirect(res, 303, '/admin') : notAllowed(res, 'POST')
    }
    if (path === '/admin/api/leaderboard/visibility') {
      if (method === 'POST') return visibility(req, res)
      req.resume()
      return notAllowed(res, 'POST')
    }
    req.resume()
    if (path === '/admin/logout') {
      if (method !== 'POST') return notAllowed(res, 'POST')
      if (crossSite(req)) return send(res, 403, TEXT, 'Forbidden')
      for (const value of cookieValues(req)) await auth.revoke(value)
      res.setHeader('Set-Cookie', cookie(req, '', 0))
      return redirect(res, 303, '/admin')
    }
    if (!reading) return notAllowed(res, 'GET, HEAD')
    if (path === '/admin/') return redirect(res, 308, '/admin')
    if (path === '/admin') {
      if (await session(req)) {
        await ready
        return send(res, 200, HTML, dashboardPage(listPanels(), styled))
      }
      if (cookieValues(req).length) res.setHeader('Set-Cookie', cookie(req, '', 0))
      return send(res, 401, HTML, loginPage())
    }
    if (path.startsWith('/admin/static/')) return asset(req, res, path.slice('/admin/static/'.length))
    if (path.startsWith('/admin/api/')) {
      if (!(await session(req))) return json(res, 401, { error: 'Sign in again.' })
      await ready
      const id = /^\/admin\/api\/panels\/([a-z][a-z0-9-]*)$/.exec(path)?.[1]
      const found = id && panel(id)
      if (!found) return json(res, 404, { error: 'No such panel.' })
      let data
      try {
        // The page sends its IANA timezone, so panels can group days the way the viewer sees them.
        const timeZone = validZone(url.searchParams.get('tz')) ?? 'UTC'
        data = await found.data({ stats, read, file, now: now(), timeZone })
      } catch (error) {
        console.error('Admin panel failed', found.id, error)
        return json(res, 500, { error: 'This panel failed to load.' })
      }
      return json(res, 200, { id: found.id, generated: now(), data })
    }
    return send(res, 404, TEXT, 'Not found')
  }

  async function handle(req, res, url) {
    const path = url.pathname
    if (path !== '/admin' && !path.startsWith('/admin/')) return false
    for (const [name, value] of Object.entries(headers)) res.setHeader(name, value)
    try {
      await route(req, res, path, url)
    } catch (error) {
      console.error('Admin request failed', error)
      if (!res.headersSent) send(res, 500, TEXT, 'Admin error')
      else res.destroy()
    }
    return true
  }
  handle.close = () => read.close()
  return handle
}

// Without ADMIN_PASSWORD the server never sees an admin route: every /admin
// path falls through to the same 404 as any other missing page.
const password = process.env.ADMIN_PASSWORD
if (password && password.length < 12)
  console.warn('ADMIN_PASSWORD is shorter than 12 characters. Use a long random value.')
const shared = password ? createAdmin({ password }) : null

export function handleAdmin(req, res, url) {
  return shared ? shared(req, res, url) : false
}
