// Render both predictors from one time-stamped drive, independent of frame cost.
// No socket or wall clock. Only the reference has access to future server ticks.
import assert from 'node:assert/strict'
import test from 'node:test'
import * as predictor from '../../src/net/prediction.js'
import { DT, play, race } from '../../src/race/race.js'
import { entry } from '../../src/race/roster.js'
import { locate } from '../../src/circuit/track.js'

const up = [19, 38, 20, 74, 23, 20, 47, 21, 99, 27, 25, 24, 17]
const down = [27, 24, 52, 29, 71, 18, 30, 45, 27, 120, 27, 18]
const tickMs = DT * 1000
const wire = (packet) =>
  JSON.parse(JSON.stringify(packet, (_, v) => (typeof v === 'number' ? Math.round(v * 10000) / 10000 : v)))

function trace(cadence, jitter) {
  const frames = [],
    sends = [],
    packets = [],
    truth = []
  let lastSent = -Infinity
  for (let now = 0; now < 6000 - 1e-6; now += cadence[frames.length % cadence.length]) {
    const t = (now - 900) % 2400
    const steer = t < 0 || t >= 800 ? 0 : t < 200 || t >= 600 ? 0.22 : -0.22
    const control = { steer, gas: now < 4000 ? 0.68 : 0, brake: now >= 4500 ? 0.4 : 0 }
    const send = now - lastSent >= 33
    frames.push({ now, control, send })
    if (send) {
      lastSent = now
      const delay = jitter ? up[sends.length % up.length] : 24
      // WebSockets stay ordered, even when several inputs arrive together.
      const arrival = Math.max(sends.at(-1)?.arrival || 0, now + delay)
      sends.push({ control, arrival })
    }
  }
  const server = race([entry('driver'), { ...entry('guest', { driver: 2 }), bot: true }], 1)
  server.tick = 60
  for (const c of server.cars) Object.assign(c, { start: 'away', s: -150 + c.i * 35, v: 66, gear: 5 })
  let received = 0,
    heldFor = 0
  const inputs = {}
  for (let k = 0; k <= 360; k++) {
    const now = k * tickMs
    if (k) {
      while (sends[received]?.arrival <= now) {
        inputs.driver = sends[received++].control
        heldFor = 0
      }
      play(server, inputs)
      if (received) Object.assign(server.cars[0], { inputId: received, heldFor: ++heldFor })
    }
    truth.push(server.cars.map((c) => locate(c.s, c.d)))
    // Two skipped broadcasts in an otherwise ordered 20 Hz stream.
    if (k % 3 || (jitter && (k === 132 || k === 135))) continue
    const delay = jitter ? down[(k / 3) % down.length] : 24
    packets.push({ at: k ? Math.max(packets.at(-1).at, now + delay) : 0, snapshot: wire(server) })
  }
  assert.ok(server.cars.every((c) => !c.hits && !c.off))
  return { frames, packets, truth }
}

const p95 = (values) => values.sort((a, b) => a - b)[Math.ceil(values.length * 0.95) - 1]

function measure({ frames, packets, truth }, { controlHistory, present }, samples) {
  const history = controlHistory()
  // Observe the travel horizon and replayed steering actually used by present.
  const replay = history.replay
  history.replay = (...args) => {
    const projected = replay(...args)
    samples.push({ seconds: projected.seconds, steer: projected.pose.steer })
    return projected
  }
  const errors = [[], []],
    velocity = [[], []],
    relative = []
  let next = 0,
    packet,
    state,
    previous,
    last = 0,
    pressed,
    response,
    rackMs
  for (const { now, send, control } of frames) {
    if (send) history.record(control, now)
    while (packets[next]?.at <= now) packet = packets[next++]
    if (!packet) continue
    state ??= structuredClone(packet.snapshot)
    const dt = (now - last) * 0.001
    const local = state.cars[0]
    present(state, local, packet.snapshot, history, now, packet.at, dt, control)
    last = now
    if (control.steer) pressed ??= now
    if (pressed && local.steer > 0) response ??= now - pressed
    if (pressed && local.steer > 0.005) rackMs ??= now - pressed
    // Interpolate the two bounding authoritative ticks into the frame clock.
    const tick = now / tickMs,
      k = Math.floor(tick),
      fraction = tick - k
    const residuals = state.cars.map((c, i) => {
      const a = truth[k][i],
        b = truth[k + 1][i],
        p = locate(c.s, c.d)
      const x = p.x - (a.x + fraction * (b.x - a.x))
      const z = p.z - (a.z + fraction * (b.z - a.z))
      errors[i].push(Math.hypot(x, z))
      if (previous) velocity[i].push(Math.hypot(x - previous[i].x, z - previous[i].z) / dt)
      return { x, z }
    })
    const [a, b] = residuals
    relative.push(Math.hypot(a.x - b.x, a.z - b.z))
    previous = residuals
  }
  return {
    frames: relative.length,
    response,
    rackMs,
    maxHorizonMs: 1000 * Math.max(...samples.map((s) => s.seconds)),
    gap: p95(relative),
    cars: errors.map((v, i) => ({
      position: p95(v),
      velocity: p95(velocity[i]),
      spikes: velocity[i].filter((error) => error > 5).length,
      max: Math.max(...velocity[i]),
    })),
  }
}

// Optionally compare a second local prediction module on the same events.
// See docs/decisions/race-weekend-L8.md for extraction and units. Since the
// folder move, extract a base with:
// git show "${base}:src/net/prediction.js" | sed "s|from '\.\./|from '../src/|g" > test-results/before.mjs
const baseline = process.env.MOTION_BASE === '1' && (await import('../../test-results/before.mjs'))
const uneven = [9, 14, 27, 12, 17, 10, 42, 30, 13, 16, 64, 20, 12]
for (const hz of [60, 120, 15, 'uneven']) {
  for (const jitter of [false, true]) {
    test(`online motion at ${hz} Hz with ${jitter ? 'jitter and gaps' : 'steady delivery'}`, (t) => {
      const drive = trace(hz === 'uneven' ? uneven : [1000 / hz], jitter)
      const samples = []
      const result = measure(structuredClone(drive), predictor, samples)
      assert.equal(samples.length, drive.frames.length)
      assert.ok(result.maxHorizonMs <= 230)
      assert.equal(result.response, 0, 'steering must start on the input frame')
      assert.ok(result.rackMs <= 135)
      assert.ok(result.gap < 0.35)
      for (const car of result.cars) {
        assert.ok(car.position < 1.5)
        assert.ok(car.velocity < 3.5)
        assert.ok(car.spikes < result.frames * 0.04)
      }
      if (baseline) {
        const originalSamples = []
        const before = measure(drive, baseline, originalSamples)
        t.diagnostic(JSON.stringify({ before, after: result }))
        assert.equal(result.frames, before.frames)
        assert.ok(result.rackMs <= before.rackMs)
        for (const [i, projected] of samples.entries()) {
          assert.ok(projected.seconds <= originalSamples[i].seconds, 'no extra travel on frame ' + i)
          assert.equal(projected.steer, originalSamples[i].steer, 'control replay on frame ' + i)
        }
        for (const [i, car] of result.cars.entries()) {
          const original = before.cars[i]
          const tolerance = jitter ? 0 : 1e-6
          assert.ok(car.position < original.position + tolerance)
          assert.ok(car.velocity < original.velocity + tolerance)
          assert.ok(car.spikes < original.spikes + tolerance)
        }
      }
    })
  }
}
