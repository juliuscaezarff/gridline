import { createHmac, randomBytes } from 'node:crypto'
import { readdirSync } from 'node:fs'

// Turns one Railway HTTP log row into a small record for counting. The raw
// client address and user agent go no further than this file. A visit keeps
// only a keyed hash of its address, and the key exists only in this process.

export const PROBES = 'other (probes)'
// Page loads that count as visits. /index.html is the same page as /.
const PAGES = new Map([
  ['/', '/'],
  ['/index.html', '/'],
  ['/how-to-play.html', '/how-to-play.html'],
  ['/leaderboard', '/leaderboard'],
  ['/leaderboard.html', '/leaderboard'],
])
// Routes server/index.js answers itself.
const ROUTES = new Set([
  '/health',
  '/robots.txt',
  '/sitemap.xml',
  '/api/visit',
  '/api/played',
  '/api/raced',
  '/api/here',
  '/api/leaderboard',
  '/api/leaderboard/laps',
  '/race',
  // Browsers ask for these icons on their own. They 404, but they are not probes.
  '/favicon.ico',
  '/apple-touch-icon.png',
  '/apple-touch-icon-precomposed.png',
])
// Vite's content-hashed bundles change name with every build. Group them by
// their stable stem: /assets/index-SQ2K6vdU.js reads as /assets/index.js.
const ASSET = /^\/assets\/([a-z0-9][a-z0-9.-]*?)-[A-Za-z0-9_-]{8}\.(js|css|woff2?|glb|png|jpe?g|webp|svg)$/i

function assetStem(path) {
  const match = ASSET.exec(path)
  return match && `/assets/${match[1]}.${match[2].toLowerCase()}`
}

// Every file the game serves from dist/ (or public/ before a build), except
// the hashed bundles above. Read once at startup.
function listFiles(dir, prefix = '') {
  const out = []
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const path = `${prefix}/${entry.name}`
    if (entry.isDirectory()) {
      out.push(...listFiles(new URL(`${entry.name}/`, dir), path))
    } else if (path.startsWith('/assets/')) {
      const stem = assetStem(path)
      if (stem) out.push(stem)
    } else out.push(path)
  }
  return out
}
const root = new URL('../../../', import.meta.url)
export const staticFiles = new Set([
  ...listFiles(new URL('public/', root)),
  ...listFiles(new URL('dist/', root)),
])

/** The route a request path counts under: an app route, an asset, or PROBES. */
export function routeOf(rawPath, files = staticFiles) {
  const path = String(rawPath ?? '').split(/[?#]/, 1)[0]
  if (PAGES.has(path)) return PAGES.get(path)
  if (path === '/admin' || path.startsWith('/admin/')) return '/admin'
  if (ROUTES.has(path) || files.has(path)) return path
  const asset = assetStem(path)
  if (asset && files.has(asset)) return asset
  return PROBES
}

// Crawlers, link previews, uptime monitors, scripts and scanners. App names
// such as Twitter, Telegram or LinkedIn are not here: their in-app browsers
// carry real players, and their preview fetchers already say "bot" or
// "preview".
const BOTS = new RegExp(
  [
    'bot',
    'crawl',
    'spider',
    'slurp',
    'archiver',
    'facebookexternalhit',
    'facebookcatalog',
    'meta-external',
    'embedly',
    'preview',
    'monitor',
    'uptime',
    'pingdom',
    'statuscake',
    'checkly',
    'headless',
    'lighthouse',
    'pagespeed',
    'gtmetrix',
    'curl/',
    'wget',
    'python',
    'go-http-client',
    'okhttp',
    'axios',
    'node-fetch',
    'undici',
    'java/',
    'libwww',
    'httpclient',
    'scrapy',
    'ahrefs',
    'semrush',
    'mj12',
    'bytespider',
    'claude',
    'perplexity',
    'vkshare',
    'zgrab',
    'masscan',
    'nmap',
    'nikto',
    'sqlmap',
    'censys',
    'shodan',
    'expanse',
    'nuclei',
    'httpx',
    'postman',
    'insomnia',
    'railway',
  ].join('|'),
  'i',
)
// Phones whose model names end in "bot", such as the Cubot range.
const PHONES = /cubot/i

export function isBot(userAgent) {
  const ua = String(userAgent ?? '').trim()
  // Browsers all start with Mozilla/ and name a rendering engine.
  if (!/^mozilla\/|^opera\//i.test(ua) || !/applewebkit|gecko\/|trident|presto/i.test(ua)) return true
  // "(compatible; Name/1.0; +https://…)" is how crawlers and checkers
  // introduce themselves. Old Internet Explorer is the one browser that uses it.
  if ((/compatible;/i.test(ua) && !/msie/i.test(ua)) || /\+?https?:\/\//i.test(ua)) return true
  return BOTS.test(ua.replace(PHONES, ''))
}

const region = (value) => (typeof value === 'string' && /^[a-z0-9-]{1,48}$/.test(value) ? value : 'unknown')

/**
 * A keyed hash for a client address, so a day's unique visitors can be counted
 * without keeping addresses. A fresh key on every start makes old hashes useless.
 */
export function visitorKey(secret = randomBytes(32)) {
  return (address) => createHmac('sha256', secret).update(String(address)).digest('base64url').slice(0, 16)
}

/**
 * One log row as the counters need it, or null when the row is unusable.
 * `t` is the request time in ms. `visitor` is set only for visits.
 */
export function reduce(log, key, files = staticFiles) {
  const t = Date.parse(log?.timestamp)
  const status = Number(log?.httpStatus)
  if (!Number.isFinite(t) || !Number.isInteger(status)) return null
  const route = routeOf(log.path, files)
  const method = String(log.method ?? '').toUpperCase()
  const page = method === 'GET' && PAGES.has(route) && status >= 200 && status < 400
  const bot = page && isBot(log.clientUa)
  const visit = page && !bot
  const ms = log.totalDuration
  return {
    t,
    route,
    status,
    // Preserve only the two successful report kinds, never request headers.
    report:
      log.method === 'POST' && status === 204 && (route === '/api/played' || route === '/api/raced')
        ? route
        : null,
    // Railway logs a WebSocket upgrade on /race with status 0. Its duration
    // is not a response time, so it stays out of the percentiles.
    ms: status === 0 || status === 101 || !Number.isFinite(ms) || ms < 0 ? null : ms,
    region: region(log.edgeRegion),
    bot,
    visit,
    visitor: visit && log.srcIp ? key(log.srcIp) : null,
  }
}
