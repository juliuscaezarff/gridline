import { recordPlayer } from './player-count.js'
import { recordVisit } from './retention.js'
import { countRace, recordRace } from './race-count.js'
import { recordOnlineMix, rememberDriver } from './gameplay-mix.js'
import { stats } from './stats.js'
import { createMultiplayerStats } from './multiplayer-stats.js'
import { handleAdmin } from './admin/index.js'
import { trackLive } from './live.js'
import { leaderboard } from './leaderboard.js'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { brotliCompress, constants } from 'node:zlib'
import { promisify } from 'node:util'
import { extname, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { newCode, releaseCode } from './room-codes.js'
import { createTrackdayServer } from './trackday.js'
import { gameCard, inviteCard, isInvite } from './social.js'
import { grid, entry, gridSize } from '../src/race/roster.js'
import { defaultDifficulty, validDifficulty } from '../src/race/difficulty.js'
import { startingInput } from '../src/race/start.js'
import { DT, race, play } from '../src/race/race.js'
import { defaultCircuit, getCircuit } from '../src/circuits/registry.js'
const root = resolve('dist')
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.txt': 'text/plain',
  '.xml': 'application/xml; charset=utf-8',
}
function acceptsBrotli(header = '') {
  return header.split(',').some((value) => {
    const match = /^br(?:\s*;\s*q=([\d.]+))?$/i.exec(value.trim())
    return match && Number(match[1] ?? 1) > 0
  })
}
// Only content-hashed bundles are cached for the life of this process.
const bundles = new Map()
async function asset(file, compressed, invite) {
  let body = await readFile(file)
  if (invite) body = Buffer.from(body.toString().replace(gameCard, inviteCard))
  if (!compressed) return body
  return promisify(brotliCompress)(body, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } })
}
const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost')
    const path = url.pathname === '/trackday' ? '/trackday.html' : url.pathname
    if (path === '/health') return res.end('ok')
    if (path === '/robots.txt') {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8')
      res.setHeader('Cache-Control', 'public,max-age=3600')
      return res.end('User-agent: *\nAllow: /\nSitemap: https://f1.ameeet.dev/sitemap.xml\n')
    }
    // Without ADMIN_PASSWORD every admin path gets the same 404 as a missing file,
    // in development too, where Vite would otherwise answer with the game page.
    if (path === '/admin' || path.startsWith('/admin/')) {
      if (await handleAdmin(req, res, url)) return
      throw Error('Not found')
    }
    if (path === '/api/visit') return recordVisit(req, res)
    if (path === '/api/played') return recordPlayer(req, res)
    if (path === '/api/raced') {
      recordRace(req, res)
      return live.reported(req, res)
    }
    if (path === '/api/here') return live.here(req, res)
    if (path === '/leaderboard' || path === '/leaderboard.html' || path.startsWith('/api/leaderboard'))
      return leaderboard(req, res, url, vite)
    if (path === '/trackday.html') {
      res.setHeader('Referrer-Policy', 'strict-origin')
      // Only the browser reads the invitation. Serve one static page for every room.
      if (vite) req.url = path
    }
    if (vite) return vite.middlewares(req, res)
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path))
    if (!file.startsWith(root + sep) || !Object.hasOwn(types, extname(file))) throw Error()
    const page = path === '/' || path === '/index.html'
    const bundle = path.startsWith('/assets/')
    const invite = page && isInvite(url)
    const compressible = /\.(js|css|html|svg)$/.test(file)
    const br = compressible && acceptsBrotli(req.headers['accept-encoding'])
    const key = file + (br ? ':br' : '')
    let body = bundle && bundles.get(key)
    if (!body) {
      body = await asset(file, br, invite)
      if (bundle) bundles.set(key, body)
    }
    if (compressible) res.setHeader('Vary', 'Accept-Encoding')
    if (br) res.setHeader('Content-Encoding', 'br')
    res.setHeader('Content-Length', body.length)
    res.setHeader('Content-Type', types[extname(file)])
    if (invite) res.setHeader('Referrer-Policy', 'strict-origin')
    if (page || path === '/how-to-play.html' || path === '/trackday.html')
      res.setHeader('Cache-Control', invite ? 'private,no-store' : 'no-cache')
    else res.setHeader('Cache-Control', bundle ? 'public,max-age=31536000,immutable' : 'public,max-age=3600')
    res.end(body)
  } catch {
    res.writeHead(404)
    res.end('Not found')
  }
})
// Trend tracking starts with the server, so its first day is not mistaken for a quiet one.
stats()
const vite = process.argv.includes('--dev')
  ? await (await import('vite')).createServer({ server: { middlewareMode: true, hmr: false } })
  : null
const wss = new WebSocketServer({
  noServer: true,
  maxPayload: 1024,
  clientTracking: true,
  // Full-grid snapshots repeat many keys at 20 Hz. Compress each snapshot
  // independently and leave short control, lobby and ping messages alone.
  perMessageDeflate: {
    serverNoContextTakeover: true,
    clientNoContextTakeover: true,
    zlibDeflateOptions: { level: 3, memLevel: 6 },
    threshold: 1024,
  },
})
// Choose exactly one owner before either WebSocket server handles the upgrade.
const trackday = createTrackdayServer()
server.on('upgrade', (req, socket, head) => {
  const path = req.url.split('?', 1)[0]
  const target = path === '/race' ? wss : path === '/trackday/race' ? trackday : null
  if (!target) return socket.destroy()
  target.handleUpgrade(req, socket, head, (ws) => target.emit('connection', ws, req))
})
const rooms = new Map()
const multiplayer = createMultiplayerStats()
// The admin "Live now" panel counts these on request, never per tick.
const live = trackLive({ wss, rooms })
function dropRoom(room) {
  rooms.delete(room.code)
  releaseCode(room.code)
}
function send(ws, msg) {
  if (ws.readyState === 1 && ws.bufferedAmount < 131072) ws.send(JSON.stringify(msg))
}
function lobby(room, choiceOwner) {
  const players = room.sockets.map((ws) => ws.player)
  for (const w of room.sockets)
    send(w, {
      type: 'lobby',
      code: room.code,
      you: w.player.id,
      // Only the sender may treat this broadcast as a reply to choose.
      ...(w === choiceOwner ? { choiceApplied: true } : {}),
      returnKey: w.returnKey,
      players,
      laps: room.laps,
      fill: room.fill,
      qualifying: room.qualifying,
      difficulty: room.difficulty,
      circuitId: room.circuitId,
    })
}
function broadcast(room) {
  const state = room.state
  // Elapsed simulation frames keep moving even when the fifth lamp holds.
  // Nothing in a snapshot announces how many red frames remain.
  const json = JSON.stringify(
    { type: 'race', host: room.sockets[0]?.player.id, frame: room.frame, ...state },
    (k, v) => (typeof v === 'number' ? Math.round(v * 10000) / 10000 : v),
  )
  // A busy client can catch up on the next snapshot during a race. There
  // is no next frame at the flag, so always queue that final classification.
  for (const w of room.sockets) {
    if (w.readyState === 1 && (state.done || w.bufferedAmount < 65536)) w.send(json)
  }
}
// The ticket lives on the socket, never on a player or car that is public
// to the grid. It expires with the seat and is not part of an invite URL.
function reserveSeat(room, ws) {
  const { player, returnKey } = ws
  const seat = { player, until: Date.now() + 15000 }
  room.away.set(returnKey, seat)
  setTimeout(() => {
    if (room.away.get(returnKey) !== seat) return
    room.away.delete(returnKey)
    multiplayer.expired()
    if (!room.sockets.length && !room.away.size) dropRoom(room)
  }, 15000).unref()
}
// Leaving or resuming after the flag must not rewrite who drove the finish.
// Keep bot live for the existing classification rules. Only a post-finish
// seat change needs an extra field, including a DNF on the results screen.
function setController(state, car, bot) {
  if (state.phase === 'race' && (car.finish || state.done)) car.resultBot ??= car.bot
  car.bot = bot
}
function resumeSeat(ws, room, key) {
  if (!room?.state || typeof key !== 'string' || !key) return false
  // On mobile the original connection can still look open to the server
  // when the browser has already lost it. Replace it in one operation.
  // A closing socket may already have acknowledged a deliberate departure.
  // Only an open transport or a seat reserved by leave() can be reclaimed.
  const old = room.sockets.find((w) => w.returnKey === key && w.readyState === 1)
  const held = room.away.get(key)
  if (!old && (!held || held.until <= Date.now())) return false
  const player = old?.player || held.player
  const cars = room.state.cars
  const car = cars.find((c) => c.id === player.id)
  if (!car) return false
  if (old) {
    old.room = null
    room.sockets.splice(room.sockets.indexOf(old), 1)
    old.close(4002)
  }
  room.away.delete(key)
  delete room.controls[player.id]
  ws.player = player
  ws.room = room
  ws.returnKey = key
  room.sockets.push(ws)
  // A guest taking pole must never promote them to room host.
  const position = (w) => room.seats.indexOf(w.player.id)
  room.sockets.sort((a, b) => position(a) - position(b))
  setController(room.state, car, false)
  car.manual = player.manual
  delete car.absent
  // Never turn a computer-controlled clutch into an early release.
  if (car.start !== 'away') car.start = 'grid'
  delete car.inputId
  delete car.heldFor
  multiplayer.resumed()
  broadcast(room)
  return true
}
function leave(ws, code) {
  const room = ws.room
  if (!room) return
  ws.room = null
  room.sockets = room.sockets.filter((w) => w !== ws)
  delete room.controls[ws.player.id]
  if (ws.returnKey && code !== 1000 && room.state && !room.state.done) reserveSeat(room, ws)
  if (room.state) {
    const c = room.state.cars.find((c) => c.id === ws.player.id)
    if (c) {
      multiplayer.disconnected(room.state, c)
      setController(room.state, c, true)
      c.manual = false
      // The race gets a substitute driver, but a computer cannot set
      // a qualifying time on behalf of a disconnected human.
      if (room.state.phase === 'qualifying') c.absent = true
    }
  }
  if (!room.sockets.length) {
    if (!room.state) multiplayer.closed(room)
    if (!room.away.size) dropRoom(room)
    return
  }
  if (!room.state) lobby(room)
  else broadcast(room)
}
wss.on('connection', (ws) => {
  let period = Date.now(),
    count = 0,
    alive = true
  ws.on('pong', () => (alive = true))
  ws.pulse = () => {
    if (!alive) return ws.terminate()
    alive = false
    ws.ping()
  }
  ws.on('close', (code) => leave(ws, code))
  ws.on('error', () => ws.terminate())
  const fail = (message) => send(ws, { type: 'error', message })
  if (wss.clients.size > 400) return ws.close(1013)
  live.connected()
  ws.on('message', (raw) => {
    if (Date.now() - period > 1000) {
      period = Date.now()
      count = 0
    }
    if (++count > 100) return ws.close(1008)
    let m
    try {
      m = JSON.parse(raw)
    } catch {
      return
    }
    if (!m || typeof m !== 'object') return
    let room = ws.room
    if (m.type === 'ping') return send(ws, { type: 'pong', t: m.t })
    if (!room) {
      if (m.type === 'resume') {
        const active = typeof m.code === 'string' && rooms.get(m.code)
        if (!resumeSeat(ws, active, m.returnKey)) fail('Race seat unavailable.')
        return
      }
      if (m.type === 'create') {
        if (rooms.size >= 80) return fail('All rooms are busy. Try again shortly.')
        let circuit
        try {
          circuit = getCircuit(m.circuitId ?? defaultCircuit.id)
        } catch {
          return fail('Circuit unavailable.')
        }
        const code = newCode()
        room = {
          code,
          circuitId: circuit.id,
          sockets: [],
          away: new Map(),
          laps: 1,
          fill: true,
          qualifying: false,
          difficulty: defaultDifficulty,
          controls: {},
          state: null,
        }
        rooms.set(code, room)
        multiplayer.created(room)
      } else if (m.type === 'join') {
        const reject = (reason, message) => {
          multiplayer.rejected(reason)
          return fail(message)
        }
        room = typeof m.code === 'string' && rooms.get(m.code.toUpperCase())
        // The final socket can be closing while its compressed snapshot
        // drains. Reserved seats are accessible only through resume.
        if (!room?.sockets?.some((s) => s.readyState === 1)) {
          const valid = typeof m.code === 'string' && /^[A-Z0-9]{5}$/i.test(m.code)
          return reject(valid ? 'missing' : 'other', 'Room not found. Check the code and try again.')
        }
        if (room.state) return reject('started', 'That race has started. Join after the finish.')
        if (room.sockets.length >= gridSize) return reject('full', 'The grid is full. Try another room.')
        multiplayer.joined(m.via)
      } else return
      ws.player = entry(
        randomUUID(),
        m,
        room.sockets.map((x) => x.player),
      )
      rememberDriver(ws.player, m)
      ws.room = room
      if (m.reconnect === true) ws.returnKey = randomUUID()
      room.sockets.push(ws)
      return lobby(room)
    }
    const host = room.sockets[0] === ws
    if (!room.state) {
      if (m.type === 'choose') {
        const others = room.sockets.filter((x) => x !== ws).map((x) => x.player)
        if (others.some((p) => p.driver === m.driver)) return fail('That driver is already on the grid.')
        const before = ws.player
        ws.player = entry(before.id, m, others)
        rememberDriver(ws.player, m, before)
        return lobby(room, ws)
      }
      if (!host) return
      if (m.type === 'settings') {
        if (m.circuitId !== undefined) {
          try {
            room.circuitId = getCircuit(m.circuitId).id
          } catch {
            return fail('Circuit unavailable.')
          }
        }
        if ([1, 3, 5].includes(m.laps)) room.laps = m.laps
        if (typeof m.fill === 'boolean') room.fill = m.fill
        if (typeof m.qualifying === 'boolean') room.qualifying = m.qualifying
        room.difficulty = validDifficulty(m.difficulty, room.difficulty)
        lobby(room)
      }
      if (m.type === 'start') {
        if (!room.fill && room.sockets.length < 2) return fail('Invite a friend or add computer drivers.')
        const players = room.sockets.map((s) => s.player)
        room.seats = players.map((p) => p.id)
        room.state = race(grid(players, room.fill), room.laps, {
          qualifying: room.qualifying,
          difficulty: room.difficulty,
          circuitId: room.circuitId,
        })
        room.controls = {}
        room.frame = 0
        live.started('online')
        const at = countRace('online')
        if (at !== undefined) recordOnlineMix(room, players, at)
        multiplayer.started(room, at)
        broadcast(room)
      }
    } else if (m.type === 'input' && !room.state.done) {
      // Ignore delayed flying-lap packets even after the lights appear.
      if (
        room.state.phase === 'lineup' ||
        ((room.qualifying || m.phase !== undefined) && m.phase !== room.state.phase)
      )
        return
      const limit = (v, lo = 0) => (Number.isFinite(v) ? Math.min(1, Math.max(lo, v)) : 0)
      const id = ws.player.id,
        prev = room.controls[id],
        car = room.state.cars.find((c) => c.id === id)
      if (car.finish) return
      const inputId =
        Number.isSafeInteger(m.inputId) && m.inputId > 0 && m.inputId < 2147483648 ? m.inputId : 0
      // Once a grid client numbers its controls, an older sample must
      // never release a newer clutch, even after the held input expires.
      if (car.start !== 'away') {
        if (ws.gridInputId && inputId <= ws.gridInputId) return
        ws.gridInputId = inputId
      }
      const allowShift =
        !car.inPits && car.manual && car.start === 'away' && !car.repair && !car.finish && !car.wrecked
      room.controls[id] = {
        steer: limit(m.steer, -1),
        gas: limit(m.gas),
        brake: limit(m.brake),
        shift: allowShift ? prev?.shift || (m.shift === -1 || m.shift === 1 ? m.shift : 0) : 0,
        clutch: m.clutch === true,
        cancel: m.cancel === true,
        reset:
          (!car.inPits || car.wrecked) &&
          (prev?.reset || (m.reset === true && room.state.tick > 0 && car.start === 'away')),
        inputId,
        at: room.frame,
      }
      startingInput(car, room.controls[id])
    } else if (m.type === 'again' && host && room.state.done) {
      room.state = null
      room.away.clear()
      for (const w of room.sockets) {
        w.gridInputId = 0
        if (w.returnKey) w.returnKey = randomUUID()
      }
      lobby(room)
    }
  })
})
setInterval(() => {
  for (const w of wss.clients) w.pulse()
}, 20000).unref()
let last = performance.now(),
  carry = 0
setInterval(() => {
  const now = performance.now()
  carry += Math.min(0.25, (now - last) / 1000)
  last = now
  while (carry >= DT) {
    carry -= DT
    for (const room of rooms.values()) {
      const r = room.state
      if (!r || r.done || !room.sockets.length) continue
      for (const [id, input] of Object.entries(room.controls))
        if (room.frame - input.at > 45) {
          startingInput(
            r.cars.find((c) => c.id === id),
            { cancel: true },
          )
          delete room.controls[id]
        }
      const phase = r.phase
      play(r, room.controls)
      // Finished rooms are skipped above, so this runs once per race.
      if (r.done) {
        const at = countRace('online-finish')
        multiplayer.finished(at)
      }
      if (r.phase !== phase) room.controls = {}
      for (const car of r.cars) {
        const last = room.controls[car.id]
        if (last?.inputId) {
          car.inputId = last.inputId
          car.heldFor = 1 + room.frame - last.at
        } else if (car.inputId) {
          delete car.inputId
          delete car.heldFor
        }
      }
      if (++room.frame % 3 === 0 || r.tick === 0 || r.phase !== phase || r.done) broadcast(room)
    }
  }
}, 8).unref()
// An explicit zero lets isolated room tests bind an available port atomically.
const port = process.env.PORT === '0' ? 0 : Number(process.env.PORT) || 5173
server.listen(port, port === 0 ? '127.0.0.1' : '0.0.0.0', () =>
  console.log('Gridline listening on', server.address().port),
)
