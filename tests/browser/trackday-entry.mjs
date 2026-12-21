// HTTP only. Run against either the development server or a production build.
import assert from 'node:assert/strict'

const base = process.env.URL || 'http://127.0.0.1:5173'
async function get(path, type) {
  const res = await fetch(new URL(path, base), { redirect: 'error', signal: AbortSignal.timeout(10000) })
  assert.match(res.headers.get('content-type'), type)
  const body = await res.text()
  // An unconfigured local server renders the board's unavailable state.
  if (path === '/leaderboard' && res.status === 503)
    assert.match(body, /Lap times are temporarily unavailable\./)
  else assert.equal(res.status, 200, path)
  if (path.startsWith('/trackday')) assert.equal(res.headers.get('referrer-policy'), 'strict-origin')
  return body
}

const page = (path) => get(path, /text\/html/)
const road = await page('/trackday')
assert.equal(await page('/trackday?room=ABCDE'), road)
assert.match(road, /<title>Gridline Track Day<\/title>/)
assert.match(road, /<meta name="robots" content="noindex"/)
assert.doesNotMatch(road, /ABCDE|canonical|og:url|\/src\/main\.js/)
const entry = road.match(/<script [^>]*src="(\/(?:src\/trackday\/main|assets\/trackday-[\w-]+)\.js)"/)?.[1]
assert.ok(entry, 'dedicated Track Day module')
await get(entry, /javascript/)

const home = await page('/')
const invite = await page('/?room=ABCDE')
assert.match(home, /<title>Multiplayer Formula Racing Game at Sepang \| Gridline<\/title>/)
assert.match(invite, /<title>Race me at Sepang — Gridline<\/title>/)
assert.doesNotMatch(invite, /ABCDE|canonical|og:url/)
const guide = await page('/how-to-play.html')
const board = await page('/leaderboard')
assert.match(guide, /<title>How to Play Gridline/)
assert.match(board, /<title>Sepang Lap Leaderboard/)
for (const html of [
  home,
  invite,
  guide,
  board,
  await get('/sitemap.xml', /xml/),
  await get('/robots.txt', /text\/plain/),
])
  assert.doesNotMatch(html, /track\s*day/i)
console.log(base, 'Track Day and invite match, entry', entry, '200. Formula cards and discovery unchanged.')
