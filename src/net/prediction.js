// Only presentation is predicted. The server owns the start sequence, contact,
// lap validity, service and classification. Retain the user's real input times
// so that a turn or paddle press in flight is not lost at the next snapshot.
import { DT, rolling } from '../race/race.js'
import { ROLL_SECONDS } from '../race/qualifying.js'
import { defaultCircuit, getCircuit } from '../circuits/registry.js'
import { simulationFor } from '../sim/sim.js'

const circuitFor = (state) => getCircuit(state?.circuitId ?? defaultCircuit.id)

const wrapAngle = (x) => Math.atan2(Math.sin(x), Math.cos(x))
const moving = (c) => c.start === 'away' && !c.absent && !c.repair && !c.inPits && !c.finish && !c.wrecked
const cap = 0.23

// The last human disconnecting stops the room, but its final packet may
// already have been displayed a few frames ahead. On return, restore the
// seat without rewinding the roll, repeating a digit or flashing GO again.
export function raceView(snapshot, previous) {
  const view = structuredClone(snapshot)
  if (view.phase === 'qualifying' && previous?.phase === view.phase) {
    view.tick = Math.max(view.tick, previous.tick)
    if (rolling(view)) {
      for (const car of view.cars) car.s = Math.max(car.s, previous.cars[car.i].s)
    }
  }
  return view
}

export function controlHistory() {
  const samples = []
  let sequence = 0,
    anchor,
    displayed
  function record(control, now) {
    const inputId = ++sequence
    const { steer = 0, gas = 0, brake = 0, shift = 0 } = control
    samples.push({ inputId, control: { steer, gas, brake }, shift, at: now * 0.001 })
    if (samples.length > 36) samples.shift()
    return inputId
  }
  function replay(authority, now, snapshotAge, tick, packetAt, snapshot) {
    const { step } = simulationFor(circuitFor(snapshot))
    const time = now * 0.001
    // IDs are consecutive and the queue only evicts from the front.
    const at = authority.inputId - samples[0]?.inputId
    if (
      !Number.isSafeInteger(authority.inputId) ||
      !samples[at] ||
      !moving(authority) ||
      authority.impact > 0.15
    ) {
      anchor = null
      return { pose: authority, seconds: snapshotAge }
    }
    // heldFor counts server steps already driven using the acknowledged
    // input. Simulate the remaining part of that press, then newer inputs.
    const from = samples[at].at + (authority.heldFor || 0) * DT
    const duration = Math.max(0, Math.min(cap, time - from))
    let seconds = duration
    if (tick >= 0) {
      // A delayed input cannot change the elapsed time between server ticks.
      // Advance the prior estimate at 60 Hz, bounded by packet receipt.
      // Only shorten travel if the latest acknowledgement would add time.
      if (anchor?.car !== authority) {
        let start = from
        if (anchor && tick >= anchor.tick && packetAt - anchor.at <= cap * 1000)
          start = Math.max(from, Math.min(packetAt * 0.001, anchor.start + (tick - anchor.tick) * DT))
        anchor = { car: authority, start, tick, at: packetAt }
      }
      seconds = Math.max(0, Math.min(duration, time - anchor.start))
    }
    const start = time - duration
    let t = start,
      i = at
    const pose = { ...authority }
    while (time - t > 1e-6) {
      let shift = 0
      while (i + 1 < samples.length && samples[i + 1].at <= t + 1e-6) {
        i++
        if (time - samples[i].at <= cap + 1e-6) shift ||= samples[i].shift
      }
      const dt = Math.min(DT, (samples[i + 1]?.at ?? time) - t, time - t)
      const control = samples[i].control
      step(pose, shift ? { ...control, shift } : control, dt, snapshot, t - start)
      // A predicted contact may disagree with a nearby car or a late
      // steering packet. Hold this pose for confirmation without rewinding
      // the other cars, which still use the bounded travel time.
      if (pose.hits !== authority.hits || pose.damage !== authority.damage)
        return { pose: authority, seconds }
      t += dt
    }
    // Interpolate travel after replay so steering changes and paddles still
    // take effect at their original input times on the full control timeline.
    if (seconds < duration) {
      const portion = seconds / duration
      pose.s = authority.s + (pose.s - authority.s) * portion
      pose.d = authority.d + (pose.d - authority.d) * portion
      pose.hdg = wrapAngle(authority.hdg + wrapAngle(pose.hdg - authority.hdg) * portion)
    }
    return { pose, seconds }
  }
  return {
    record,
    replay,
    stalled(packet, now, packetAt) {
      // Once the motion budget expires, hold the view. Do not keep driving
      // from the same old packet as fresh controls replace its history.
      if (displayed === packet && now - packetAt >= cap * 1000) return true
      displayed = packet
      return false
    },
    clear() {
      // Acknowledgements from a previous binding must never match fresh
      // inputs after a grid shuffle or reconnect. Keep sequence monotonic.
      samples.length = 0
      anchor = displayed = null
    },
  }
}

function opponent(a, seconds, sample) {
  const p = sample(a.s),
    direction = a.hdg + a.slip
  const distance = a.v * seconds
  const s = a.s + (distance * Math.cos(direction)) / Math.max(0.55, 1 - a.d * p.k)
  const hdg = wrapAngle(a.hdg + p.angle + a.yaw * seconds - sample(s).angle)
  return {
    s,
    d: a.d + distance * Math.sin(direction),
    hdg,
    v: a.v,
    steer: a.steer,
    yaw: a.yaw,
    slip: a.slip,
    hits: a.hits,
  }
}

export function present(state, local, snapshot, history, now, packetAt, dt, input) {
  const circuit = circuitFor(snapshot)
  const { sample } = circuit.track
  const { PIT_LEFT } = circuit.pitlane
  const { step, pitDrive } = simulationFor(circuit)
  const age = Math.max(0, Math.min(0.18, (now - packetAt) * 0.001))
  if (rolling(snapshot)) {
    // The straight is deterministic. Follow it between broadcasts without
    // applying held controls, rewinding on jitter or predicting the crossing.
    if (!rolling(state) || history.stalled(snapshot, now, packetAt)) return
    const tick = Math.min(ROLL_SECONDS / DT - 1, snapshot.tick + age / DT)
    state.tick = Math.max(state.tick, Math.floor(tick))
    for (const car of state.cars) {
      const a = snapshot.cars[car.i]
      const s = Math.max(car.s, a.s + (tick - snapshot.tick) * DT * a.v)
      Object.assign(car, a, { s })
      if (!a.absent) delete car.absent
    }
    return
  }
  if (rolling(state)) {
    // Start at the confirmed pose. Pre-line samples have no driving time
    // to replay. Clearing history preserves the sequence and held controls.
    history.clear()
    state.tick = snapshot.tick
    for (const car of state.cars) {
      const a = snapshot.cars[car.i]
      Object.assign(car, a)
      if (!a.absent) delete car.absent
    }
    return
  }
  // A client must never predict the secret final hold or lights-out.
  const tick = snapshot.tick < 0 ? snapshot.tick : snapshot.tick + Math.floor(age / DT)
  // Packet bunching just after the crossing must not flash GO again or
  // put a second back on the qualifying clock.
  state.tick = snapshot.phase === 'qualifying' ? Math.max(state.tick, tick) : tick
  if (history.stalled(snapshot, now, packetAt)) return
  const alpha = 1 - Math.exp(-dt * 22)
  // Jump starters can move through many snapshots with the same -1 clock.
  // Bound motion by elapsed steps, never advance the signal from them.
  const { pose, seconds } = history.replay(
    snapshot.cars[local.i],
    now,
    age,
    snapshot.frame ?? snapshot.tick,
    packetAt,
    snapshot,
  )
  for (const c of state.cars) {
    const a = snapshot.cars[c.i]
    if (a === c) continue
    // Continue the shared path between snapshots for every pit car. Never
    // replay pedals in the lane, start work, count down service or hand back
    // control until the server confirms the transition.
    if (a.inPits && !a.pitService && !a.pitWaiting && !a.repair && !a.wrecked && !a.finish && !a.absent) {
      const pose = { ...a }
      const cars = snapshot.phase === 'qualifying' ? [] : snapshot.cars
      for (let t = age; t > 1e-6 && pose.inPits && !pose.pitService; t -= DT)
        pitDrive(pose, cars, Math.min(t, DT))
      // The last road packet may already have carried the displayed car
      // across the line. Keep that bounded lead until authority catches up,
      // including the very first packet confirming the visit.
      const lead = c.s - pose.s
      const keep =
        (c.inPits || (moving(c) && c.d >= PIT_LEFT)) &&
        a.hits === c.hits &&
        lead > 0 &&
        lead < Math.max(5, a.v * cap)
      const motion = keep ? c : pose
      const { s, d, hdg, steer, yaw, v } = motion
      Object.assign(c, a, { s, d, hdg, steer, yaw, v })
      if (!a.absent) delete c.absent
      continue
    }
    const mine = c === local
    if (
      !moving(a) ||
      !moving(c) ||
      a.hits !== c.hits ||
      a.impact > (mine ? 0.15 : 0.05) ||
      a.ghost > c.ghost + 0.1 ||
      (a.damage !== c.damage && a.damage.some((v, i) => v !== c.damage[i]))
    ) {
      Object.assign(c, a)
      if (c.absent && !a.absent) delete c.absent
      continue
    }
    const target = mine ? pose : opponent(a, seconds, sample)
    if (Math.abs(target.s - c.s) >= 13) {
      Object.assign(c, a)
      continue
    }
    // Follow inertia between packets, then ease out small discrepancies.
    // Correct large discrepancies, new damage and resets immediately.
    const last = mine ? { ...c } : opponent(c, dt, sample)
    if (mine) {
      let t = Math.min(0.1, dt)
      while (t > 1e-6) {
        const h = Math.min(t, DT)
        step(last, input, h, snapshot, Math.max(0, seconds - t))
        t -= h
      }
    }
    const gain =
      Math.abs(last.s - target.s) > 4 || Math.abs(last.d - target.d) > 2 || last.hits !== a.hits ? 1 : alpha
    Object.assign(c, a)
    for (const key of ['s', 'd', 'v', 'steer', 'yaw', 'slip'])
      c[key] = last[key] + (target[key] - last[key]) * gain
    c.hdg = wrapAngle(last.hdg + wrapAngle(target.hdg - last.hdg) * gain)
    if (mine) {
      if (target.autoBrake !== undefined) c.autoBrake = target.autoBrake
      for (const key of [
        'gear',
        'rev',
        'shiftTime',
        'limiter',
        'throttle',
        'brake',
        'ax',
        'ay',
        'wheelSlip',
        'spin',
        'lockup',
        'skid',
        'kerb',
        'rough',
        'surface',
      ])
        c[key] = target[key]
    }
  }
}
