import { randomUUID } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { cleanName } from '../src/net/name-rules.js'
import { defaultDifficulty, validDifficulty } from '../src/race/difficulty.js'
import { drivingInput } from '../src/trackday/driving.js'
import { carById } from '../src/trackday/roster.js'
import { DT, race, play, classify } from '../src/trackday/race.js'
import { newCode, releaseCode } from './room-codes.js'
import { defaultCircuit, getCircuit } from '../src/circuits/registry.js'

const gridSize = 8
const staleAfter = 750

function send(ws, json, required = true) {
  if (ws.readyState !== 1) return
  if (ws.bufferedAmount > 262144) return ws.terminate()
  if (required || ws.bufferedAmount < 65536) ws.send(json)
}

function lobby(room) {
  const { code, sockets, settings } = room
  const players = sockets.map((ws) => ws.player)
  const host = players[0].id
  for (const ws of sockets)
    send(ws, JSON.stringify({ type: 'lobby', code, you: ws.player.id, host, players, ...settings }))
}

function broadcast({ sockets, frame, state }, required = true) {
  const json = JSON.stringify({ type: 'race', host: sockets[0].player.id, frame, ...state })
  for (const ws of sockets) send(ws, json, required)
}

function step(room, now) {
  const { state, controls } = room
  if (!state || state.done) return
  for (const ws of room.sockets) {
    if (controls[ws.player.id] && now - ws.inputAt >= staleAfter) delete controls[ws.player.id]
  }
  play(state, controls)
  room.frame++
  if (state.done || state.tick === 0) broadcast(room)
  else if (room.frame % 3 === 0) broadcast(room, false)
}

function choose(id, message) {
  return { id, carId: message.carId, name: cleanName(message.name) || 'Driver' }
}

function command(ws, rooms, m) {
  const fail = (message) => send(ws, JSON.stringify({ type: 'error', message }))
  let room = ws.room
  if (!room) {
    if (m.type !== 'create' && m.type !== 'join') return fail('Create or join a room first.')
    if (!carById(m.carId)) return fail('Choose a car from the garage.')
    if (m.type === 'create') {
      const { difficulty = defaultDifficulty } = m
      if (!validDifficulty(difficulty, null)) return fail('Choose a valid difficulty.')
      let circuit
      try {
        circuit = getCircuit(m.circuitId ?? defaultCircuit.id)
      } catch {
        return fail('Circuit unavailable.')
      }
      if (rooms.size >= 80) return fail('All rooms are busy. Try again shortly.')
      room = { code: newCode(), sockets: [], settings: { laps: 1, difficulty, circuitId: circuit.id } }
      rooms.set(room.code, room)
    } else {
      const code = typeof m.code === 'string' ? m.code.trim() : ''
      if (!/^[a-z0-9]{5}$/i.test(code)) return fail('Enter a five-character room code.')
      room = rooms.get(code.toUpperCase())
      if (!room?.sockets.some((s) => s.readyState === 1)) return fail('Room not found. Check the code.')
      if (room.state) return fail('That race has started. Join when the lobby reopens.')
      if (room.sockets.length >= gridSize) return fail('The grid is full. Try another room.')
    }
    ws.player = choose(randomUUID(), m)
    ws.room = room
    room.sockets.push(ws)
    return lobby(room)
  }

  const host = room.sockets[0] === ws
  if (!room.state) {
    if (m.type === 'choose') {
      if (!carById(m.carId)) return fail('Choose a car from the garage.')
      ws.player = choose(ws.player.id, m)
      return lobby(room)
    }
    if (m.type !== 'settings' && m.type !== 'start') return
    if (!host) return fail('Only the host can set up or start the race.')
    if (m.type === 'settings') {
      if (![1, 3, 5].includes(m.laps) || !validDifficulty(m.difficulty, null))
        return fail('Choose valid laps and difficulty.')
      let circuit
      try {
        circuit = getCircuit(m.circuitId ?? room.settings.circuitId)
      } catch {
        return fail('Circuit unavailable.')
      }
      room.settings = { laps: m.laps, difficulty: m.difficulty, circuitId: circuit.id }
      return lobby(room)
    }
    room.state = race(
      room.sockets.map((s) => ({ ...s.player })),
      { ...room.settings },
    )
    room.controls = {}
    room.frame = 0
    return broadcast(room)
  }

  if (room.state.done) {
    if (m.type !== 'again') return
    if (!host) return fail('Only the host can reopen the lobby.')
    room.state = null
    room.controls = {}
    return lobby(room)
  }
  if (m.type !== 'input') return
  const id = ws.player.id
  const car = room.state.cars.find((c) => c.id === id)
  if (car.finish || car.dnf) return
  ws.inputAt = performance.now()
  const input = drivingInput(m)
  if (room.controls[id]?.reset) input.reset = true
  room.controls[id] = input
}

function leave(ws, rooms) {
  const room = ws.room
  if (!room) return
  ws.room = null
  room.sockets.splice(room.sockets.indexOf(ws), 1)
  if (!room.sockets.length) {
    rooms.delete(room.code)
    releaseCode(room.code)
    return
  }
  if (!room.state) return lobby(room)
  delete room.controls[ws.player.id]
  if (!room.state.done) {
    const car = room.state.cars.find((c) => c.id === ws.player.id)
    if (!car.finish) car.dnf = true
    classify(room.state)
  }
  broadcast(room)
}

export function createTrackdayServer() {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 })
  const rooms = new Map()
  wss.on('connection', (ws) => {
    ws.on('error', () => ws.terminate())
    if (wss.clients.size > 400) return ws.close(1013)
    ws.on('close', () => leave(ws, rooms))
    ws.on('pong', () => (ws.alive = true))
    ws.alive = true
    const connected = performance.now()
    let period = connected,
      budget = 300
    ws.on('message', (raw, binary) => {
      if (ws.readyState !== 1) return
      const now = performance.now()
      if (now - period >= 1000) {
        period = now
        budget = 300
      }
      if (--budget < 0) return ws.close(1008)
      if (binary) return
      let m
      try {
        m = JSON.parse(raw)
      } catch {
        return
      }
      if (typeof m?.type !== 'string') return
      // Leave room for high-refresh controls, but bound lobby fan-out.
      if (m.type !== 'input') budget -= 9
      command(ws, rooms, m)
    })
    ws.pulse = () => {
      if (!ws.alive || (!ws.room && performance.now() - connected >= 30000)) return ws.terminate()
      ws.alive = false
      ws.ping()
    }
  })
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) if (ws.readyState === 1) ws.pulse()
  }, 20000).unref()
  let last = performance.now(),
    carry = 0
  const clock = setInterval(() => {
    const now = performance.now()
    carry += Math.min(0.25, (now - last) / 1000)
    last = now
    while (carry >= DT) {
      carry -= DT
      for (const room of rooms.values()) step(room, now)
    }
  }, 8).unref()
  wss.on('close', () => {
    clearInterval(heartbeat)
    clearInterval(clock)
  })
  return wss
}
